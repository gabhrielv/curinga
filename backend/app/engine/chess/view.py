"""What each seat sees of a chess match (spec F3 §4.7, wave 1 spec §12.5). Like the turn, it
names no card: a card shows by its effect, the ground it covers and the pieces it marks."""

from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING, Any

from app.engine import house
from app.engine.chess.board import (
    BK,
    BQ,
    KINDS,
    VALUES,
    WHITE,
    WK,
    WQ,
    color_of,
    kind_of,
    square_name,
)
from app.engine.chess.cards import Need
from app.engine.chess.cards.base import square_of
from app.engine.chess.movegen import CAPTURE, in_check
from app.engine.chess.openings import family, in_book
from app.engine.chess.sight import HALF, hidden_from, masked, unseen, veil_of
from app.engine.chess.state import CardPlay, ChessState, Effect, Phase, Ply, Veil
from app.engine.chess.turns import HAND_EVERY
from app.engine.core.types import SeatId, View
from app.engine.events.modes import EventsMode

if TYPE_CHECKING:
    from app.engine.chess.rules import ChessRules

COLOR_NAMES = ("white", "black")
_RIGHTS = (WK | WQ, BK | BQ)  # each colour's castling rights


def castling_text(rights: int) -> str:
    letters = ((WK, "K"), (WQ, "Q"), (BK, "k"), (BQ, "q"))
    return "".join(letter for bit, letter in letters if rights & bit)


def board_text(board: Sequence[int]) -> str:
    """64 characters, a8 first: '.' for an empty square, a kind letter (upper case for white)."""
    out = []
    for p in board:
        if not p:
            out.append(".")
        else:
            kind = kind_of(p)
            out.append(kind.upper() if color_of(p) == WHITE else kind)
    return "".join(out)


def view(rules: ChessRules, state: ChessState, seat: SeatId | None) -> View:
    """In the Fog a seat loses the other side's half: that side's pieces there, its moves that
    start or end there and its material never leave the server until the Fog lifts, and no other
    field tells what they did."""
    pos, veil, hidden = state.pos, veil_of(state, seat), hidden_from(state, seat)
    playing = state.phase is Phase.PLAYING
    mover = rules.seat_to_move(state)
    last = state.history[-1] if state.history else None
    if last is not None and _ply_hidden(last, len(state.history) - 1, veil, hidden):
        last = None
    rights = pos.castling if hidden is None else pos.castling & ~_RIGHTS[hidden]
    opening = None if veil else state.opening
    config = state.config
    dealt = config.duel is None or config.duel.foe_deals
    shown: View = {
        "game": rules.game_id,
        "phase": state.phase.value,
        "colors": [COLOR_NAMES[c] for c in state.colors],
        "to_act": mover if playing else None,
        "second_move": mover if playing and pos.second else None,
        "board": board_text(masked(pos.board, hidden)),
        # The public rest of the position (what a FEN carries), for bots and engines.
        "castling": castling_text(rights),
        "ep": square_name(pos.ep) if pos.ep >= 0 and not veil else None,
        "halfmove": None if veil else pos.halfmove,
        "fullmove": pos.fullmove,
        "check": square_name(pos.kings[pos.turn]) if pos.turn != hidden and in_check(pos) else None,
        "last_move": None if last is None else [square_name(last.frm), square_name(last.lands)],
        "history": [_render_ply(ply, i, veil, hidden) for i, ply in enumerate(state.history)],
        "clock": {"ms": list(state.clocks), "increment_ms": config.increment_ms}
        if config.clock_ms
        else None,
        "captured": _captured(state, veil, hidden),
        "material": None if veil else _material(state),
        "opening": None
        if opening is None
        else {"eco": opening[0], "name": opening[1], "family": family(opening[1])},
        "in_book": not veil and in_book(pos),
        "terrain": _terrain(state, hidden),
        # what each side's pawns may become
        "promotions": dict(zip(COLOR_NAMES, pos.promotions, strict=True)),
        "cards": [_render_effect(rules, state, effect, hidden) for effect in state.effects],
        "plays": [_render_play(play, veil, hidden) for play in state.plays],
        "burning": [
            square_name(sq)
            for sq in sorted(pos.lava)
            if pos.board[sq] and not unseen(pos.board, sq, hidden)
        ],
        "fog": {"seats": [v.seat for v in state.veils], "since": veil.since if veil else None},
        "hand": {
            "next_deal": None
            if config.events_mode is EventsMode.OFF or not dealt
            else (pos.fullmove // HAND_EVERY + 1) * HAND_EVERY
        },
        "draw_offer": state.draw_offer,
        "result": None
        if state.result is None
        else {"winners": list(state.result.winners), "reason": state.result.reason},
        "seats": [
            {
                "seat": s,
                "color": COLOR_NAMES[state.colors[s]],
                "chaos_hand_size": len(state.hands[s]),
                "chaos_hand": None,
            }
            for s in (0, 1)
        ],
        "you": None if seat not in (0, 1) else _render_you(rules, state, seat, veil),
    }
    if config.boss_card is not None:
        wait = max(0, state.boss_at - pos.fullmove)
        shown["boss_card"] = {"card": config.boss_card.card_id, "in_moves": wait}
    if seat is not None and state.house is not None and rules.owes(state, seat):
        shown["you"]["house"] = house.render(
            state.house,
            state.hands[seat],
            rules.playable_now(state, seat),
            mine=rules.may_ask(state, seat),
        )
    return shown


def _render_you(
    rules: ChessRules, state: ChessState, seat: SeatId, veil: Veil | None
) -> dict[str, Any]:
    color = state.colors[seat]
    playing, mine = state.phase is Phase.PLAYING, rules.seat_to_move(state) == seat
    hand = range(len(state.hands[seat]))
    blocked = [rules.blocked(state, seat, i) if playing else "over" for i in hand]
    needs = rules.turns.needs(state, seat) if playing and mine else ()
    return {
        "seat": seat,
        "color": COLOR_NAMES[color],
        "legal": list(rules.legal_actions(state, seat)),
        "moves": [
            {
                "from": square_name(m.frm),
                "to": square_name(m.to),
                "lands": square_name(m.lands),
                "capture": bool(m.flags & CAPTURE) and veil is None,
                "promotion": m.promotion or None,
            }
            for m in rules.legal_moves(state, seat)
        ],
        "promotions": state.pos.promotions[color],
        # The position this seat saw before the Fog: what a human keeps in mind (for bots).
        "memory": board_text(veil.board) if veil else None,
        "takeback": rules.can_take_back(state, seat),
        "chaos_hand": list(state.hands[seat]),
        "playable_cards": [i for i in hand if blocked[i] is None],
        "blocked": blocked,
        # what each card asks for, while it can be played
        "needs": [_render_need(needs[i]) if blocked[i] is None else None for i in hand],
        "saving": mine and rules.saving(state),
        "offers": [
            {
                "square": square_name(offer.square),
                "from": kind_of(state.pos.board[offer.square]),
                "to": offer.to,
                "turns": offer.turns or None,
            }
            for offer in (rules.turns.offers(state) if playing and mine else ())
        ],
    }


def _render_need(need: Need) -> dict[str, Any]:
    return {
        "count": need.count,
        "options": _names(need.options),
        "sets": None if need.sets is None else [_names(s) for s in need.sets],
        "suggest": _names(need.suggest),
    }


def _names(squares: tuple[int, ...]) -> list[str]:
    return [square_name(sq) for sq in squares]


# --------------------------------------------------------------------------------- the cards
def _render_effect(
    rules: ChessRules, state: ChessState, effect: Effect, hidden: int | None
) -> dict[str, Any]:
    board = state.pos.board
    pieces = []
    backs = effect.data or (None,) * len(effect.uids)
    for uid, back in zip(effect.uids, backs, strict=False):
        sq = square_of(state.pos, uid)
        if sq >= 0 and not unseen(board, sq, hidden):
            pieces.append(
                {"square": square_name(sq), "back": None if back is None else KINDS[back]}
            )
    return {
        "id": effect.card_id,
        "owner": effect.owner,
        "upgraded": effect.upgraded,
        "live": effect.at <= state.turns,
        "turns": rules.turns.turns_left(state, effect) or None,
        # the ground it covers; the squares of pieces go in ``pieces``, where they are now
        "squares": [] if effect.uids else _names(effect.squares),
        "pieces": pieces,
        "marks": len(effect.uids),  # more than ``pieces`` when one is gone, or out of sight
    }


def _render_play(play: CardPlay, veil: Veil | None, hidden: int | None) -> dict[str, Any]:
    squares = play.squares
    if veil is not None and hidden is not None and play.pieces and play.ply >= veil.since:
        squares = tuple(sq for sq in squares if sq not in HALF[hidden])
    return {
        "id": play.card_id,
        "seat": play.seat,
        "ply": play.ply,
        "upgraded": play.upgraded,
        "squares": _names(squares),
    }


def _terrain(state: ChessState, hidden: int | None) -> dict[str, Any]:
    pos = state.pos
    return {
        "lava": _names(tuple(sorted(pos.lava))),
        "ice": _names(tuple(sorted(pos.ice))),
        "walls": _names(tuple(sorted(pos.walls))),
        # the pieces the Ice holds
        "locked": _names(
            tuple(sq for sq in sorted(pos.locked) if not unseen(pos.board, sq, hidden))
        ),
        # the pieces nobody can take (Escudo)
        "shielded": _names(
            tuple(sq for sq in sorted(pos.shielded) if not unseen(pos.board, sq, hidden))
        ),
        # the rank each side's pawns promote on (Coroação brings them in)
        "promotion_ranks": {
            "white": 8 - max(pos.promo_rows[0], pos.early[0]),
            "black": 8 - min(pos.promo_rows[1], pos.early[1]),
        },
    }


# -------------------------------------------------------------------------- the moves so far
def _ply_hidden(ply: Ply, index: int, veil: Veil | None, hidden: int | None) -> bool:
    """A move of the hidden side made in the Fog that starts or ends on its half."""
    return (
        veil is not None
        and hidden is not None
        and index >= veil.since
        and ply.color == hidden
        and any(sq in HALF[hidden] for sq in (ply.frm, ply.to, ply.lands))
    )


def _render_ply(ply: Ply, index: int, veil: Veil | None, hidden: int | None) -> dict[str, Any]:
    if _ply_hidden(ply, index, veil, hidden):
        return {"color": COLOR_NAMES[ply.color], "hidden": True}
    in_fog = veil is not None and index >= veil.since
    # My own moves in the Fog: whom they check or fork would show the hidden pieces.
    mine_in_fog = in_fog and ply.color != hidden
    return {
        "color": COLOR_NAMES[ply.color],
        "hidden": False,
        "piece": ply.piece,
        "from": square_name(ply.frm),
        "to": square_name(ply.to),
        "lands": square_name(ply.lands),
        "capture": ply.capture or None,
        "knocked": ply.knocked or None,
        "promotion": ply.promotion or None,
        "castle": ply.castle or None,
        "hint": ply.hint,
        "check": ply.check and not mine_in_fog,
        "mate": ply.mate,
        "fork": [] if mine_in_fog else _names(ply.fork),
        "board": board_text(masked(ply.board, hidden if in_fog else None)),
    }


def _captured(
    state: ChessState, veil: Veil | None, hidden: int | None
) -> list[list[dict[str, Any]]]:
    """What each seat took (the Ice's knock-outs too), the Lava's victims included (marked)."""
    out: list[list[dict[str, Any]]] = [[], []]
    for i, ply in enumerate(state.history):
        if _ply_hidden(ply, i, veil, hidden):
            continue
        for taken in (ply.capture, ply.knocked):
            if taken:
                out[state.colors.index(ply.color)].append({"piece": taken, "burned": False})
    for i, (color, kind) in enumerate(state.burned):
        if veil is not None and color == hidden and i >= veil.burned:
            continue  # what burned behind the Fog shows when it lifts
        out[state.colors.index(1 - color)].append({"piece": kind, "burned": True})
    return out


def _material(state: ChessState) -> list[int]:
    material = [0, 0]
    for p in state.pos.board:
        if p:
            material[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
    return material
