"""The chess bot's own brain (spec F3 §6): the opening book, then the minimax search, plus the
choice around a move (a chaos card). Stockfish, which plays the
clean positions, is the service's job (it is I/O); this module stays pure: ``plan`` leaves a
clean position out of the book to Stockfish, ``decide`` plays everything with our own search.

The bot reads only its seat's ``view``. In the Fog it searches its own pieces plus the other
side's as it last saw them (``memory``), the same picture a human keeps in mind.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any

from app.engine.bots.chess_cards import Table, card_to_play, offer_to_take, table_from_view
from app.engine.bots.chess_eval import LOCK_COST
from app.engine.bots.chess_search import MATE, Searcher, Seen
from app.engine.chess.analysis import Line
from app.engine.chess.board import (
    BK,
    BLACK,
    BQ,
    WHITE,
    WK,
    WQ,
    Position,
    find_kings,
    piece,
    square,
    square_name,
    to_fen,
)
from app.engine.chess.movegen import Move, legal_moves, move_from_uci, pseudo_moves
from app.engine.chess.openings import book_moves
from app.engine.core.rng import Rng

Payload = dict[str, Any]


@dataclass(frozen=True, slots=True)
class Level:
    budget: int  # positions the search may visit for one move
    wobble: int  # chance in 100 of playing one of the near-best moves instead of the best
    margin: int = 150  # how far below the best a "near-best" move may be, in centipawns
    # How much of the chaos the level understands (spec F3 §6.2):
    sees_ice: bool = True  # the Ice's slide, its knock-outs and the pieces it holds
    plans_ahead: bool = True  # what is announced, and when each card ends


# Budgets measured on the development machine (about 9,000 positions a second): the strong
# level fits in about 2 s. The calibration script (scripts/calibrate_chess.py) tunes them against
# Stockfish's levels. The beginner sees neither the slide nor what is announced; the casual and
# the club levels see what is live only; the strong level sees it all.
LEVELS = {
    "beginner": Level(budget=600, wobble=35, sees_ice=False, plans_ahead=False),
    "casual": Level(budget=2_000, wobble=15, plans_ahead=False),  # only in the solo run
    "club": Level(budget=5_000, wobble=0, plans_ahead=False),
    "strong": Level(budget=16_000, wobble=0),
}
# A move with a card behind it may be one of over a thousand pairs: every level sees them all once.
CARRY_BUDGET = 6_000
DEFAULT_LEVEL = "club"
START_BOARD = "rnbqkbnrpppppppp" + "." * 32 + "PPPPPPPPRNBQKBNR"
_RIGHTS = {"K": WK, "Q": WQ, "k": BK, "q": BQ}


def position_from_view(view: dict[str, Any]) -> Position:
    """The position as this seat knows it: in the Fog, the other side's half as it last saw it
    (``memory``); the rest of the board is in sight."""
    me = view["you"]
    color = WHITE if me["color"] == "white" else BLACK
    memory: str | None = me.get("memory")
    hidden_half = range(0, 32) if color == WHITE else range(32, 64)
    their_king = "k" if color == WHITE else "K"
    king_seen = their_king in view["board"]
    board: list[int] = []
    for i, ch in enumerate(view["board"]):
        if ch == "." and memory and memory[i] != "." and i in hidden_half:
            remembered = WHITE if memory[i].isupper() else BLACK
            if remembered != color and not (memory[i] == their_king and king_seen):
                ch = memory[i]
        board.append(0 if ch == "." else piece(WHITE if ch.isupper() else BLACK, ch.lower()))
    cells = tuple(board)
    terrain = view["terrain"]
    ranks, promotions = terrain["promotion_ranks"], view["promotions"]
    return Position(
        board=cells,
        turn=color,
        castling=sum(_RIGHTS[c] for c in view["castling"]),
        ep=square(view["ep"]) if view["ep"] else -1,
        halfmove=view["halfmove"] or 0,  # None in the Fog
        fullmove=view["fullmove"],
        kings=find_kings(cells),
        ice=frozenset(square(s) for s in terrain["ice"]),
        lava=frozenset(square(s) for s in terrain["lava"]),
        locked=frozenset(square(s) for s in terrain["locked"]),
        walls=frozenset(square(s) for s in terrain["walls"]),
        promo_rows=(8 - ranks["white"], 8 - ranks["black"]),
        shielded=frozenset(square(s) for s in terrain["shielded"]),
        promotions=(promotions["white"], promotions["black"]),
    )


def _board(text: str) -> tuple[int, ...]:
    return tuple(
        0 if ch == "." else piece(WHITE if ch.isupper() else BLACK, ch.lower()) for ch in text
    )


def _seen(view: dict[str, Any]) -> Seen:
    """The positions the game already had, as this seat saw them (moves hidden by the Fog left out),
    with the side to move after each one."""
    seen = {(_board(START_BOARD), WHITE)}
    for entry in view["history"]:
        if entry.get("board"):
            seen.add((_board(entry["board"]), BLACK if entry["color"] == "white" else WHITE))
    return frozenset(seen)


def _roots(view: dict[str, Any], pos: Position) -> list[Move]:
    """The server's legal moves, as moves of our picture of the position."""
    ours = {(m.frm, m.to, m.promotion): m for m in pseudo_moves(pos)}
    out: list[Move] = []
    for m in view["you"]["moves"]:
        key = (square(m["from"]), square(m["to"]), m["promotion"] or "")
        out.append(
            ours.get(key) or move_from_uci(pos, m["from"] + m["to"] + (m["promotion"] or ""))
        )
    return out


def _payload(move: Move) -> Payload:
    return {
        "kind": "move",
        "from": square_name(move.frm),
        "to": square_name(move.to),
        "promotion": move.promotion or None,
    }


def _book(view: dict[str, Any], pos: Position, rng: Rng) -> Move | None:
    if not view["in_book"]:
        return None
    allowed = {m["from"] + m["to"] + (m["promotion"] or "") for m in view["you"]["moves"]}
    options = [text for text in book_moves(pos) if text in allowed]
    if not options:
        return None
    return move_from_uci(pos, options[rng.randbelow(len(options))])


@dataclass(frozen=True, slots=True)
class AskStockfish:
    """A clean position out of the book: the service asks Stockfish for the move (spec F3 §6.1)."""

    fen: str
    level: str


def is_clean(view: dict[str, Any]) -> bool:
    """What any chess engine understands: no card on the table, live or announced, no second move
    to make, only the six classical pieces, and nobody in the Fog."""
    return (
        not view["cards"]
        and not view["fog"]["seats"]
        and view["second_move"] is None
        and all(ch in ".pnbrqkPNBRQK" for ch in view["board"])
    )


def engine_payload(view: dict[str, Any], uci: str | None) -> Payload | None:
    """Stockfish's answer as a move payload, if it is one of the moves the server allows."""
    if not uci or len(uci) not in (4, 5):
        return None
    for m in view["you"]["moves"]:
        if (m["from"], m["to"], m["promotion"] or "") == (uci[:2], uci[2:4], uci[4:]):
            return {"kind": "move", "from": m["from"], "to": m["to"], "promotion": m["promotion"]}
    return None


def choose_move(view: dict[str, Any], level: str, rng: Rng) -> Move | None:
    """The book move if there is one, otherwise the search's (a beginner sometimes slips)."""
    pos = position_from_view(view)
    book = _book(view, pos, rng)
    if book is not None:
        return book
    return _search(view, pos, level, rng)


def understood(view: dict[str, Any], pos: Position, level: Level) -> Table:
    """The board and what the cards on it will do, as a level grasps them. The moves it may choose
    still come from the server, so a move picked on a partial view is always legal."""
    if not level.sees_ice:
        pos = replace(pos, ice=frozenset())
    return table_from_view(view, pos, level.plans_ahead)


def _search(view: dict[str, Any], pos: Position, level: str, rng: Rng) -> Move | None:
    """The move, or None to leave a second one out."""
    spec = LEVELS.get(level, LEVELS[DEFAULT_LEVEL])
    table = understood(view, pos, spec)
    seen_pos = table.pos
    searcher = Searcher(
        max(spec.budget, CARRY_BUDGET) if table.carries else spec.budget,
        table.coming,
        carries=table.carries,
        exact=spec.wobble > 0,
        seen=_seen(view),
        lock_cost=LOCK_COST if spec.sees_ice else 0.0,
    )
    roots = _roots(view, seen_pos)
    move, score, ranked = searcher.best(seen_pos, roots)
    if "end_turn" in view["you"]["legal"] and searcher.passing(seen_pos) >= score:
        return None
    if spec.wobble and rng.randbelow(100) < spec.wobble:
        near = [m for m, s in ranked[:4] if s >= score - spec.margin]
        move = near[rng.randbelow(len(near))]
    return move


def decide(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | None:
    """What the bot sends with its own brain only, as a client would (or None when nothing is
    pending for it): the book, then the search."""
    out = _decide(view, level, rng, ask=False)
    return None if isinstance(out, AskStockfish) else out


def plan(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | AskStockfish | None:
    """Like ``decide``, but a clean position out of the book is left to Stockfish. If Stockfish
    fails, ``decide`` on the same view and stream makes the same choices up to the search."""
    return _decide(view, level, rng, ask=True)


def _decide(
    view: dict[str, Any], level: str | None, rng: Rng, *, ask: bool
) -> Payload | AskStockfish | None:
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    legal: list[str] = me["legal"]
    name = level if level in LEVELS else DEFAULT_LEVEL
    if not {"move", "play_card", "choose"} & {*legal}:
        return None
    pos = position_from_view(view)
    table = understood(view, pos, LEVELS[name])
    if "choose" in legal:
        return offer_to_take(view, table, name)
    if "play_card" in legal:
        card = card_to_play(view, table, name)
        if card is not None:
            return card
    book = _book(view, pos, rng)
    if book is not None:
        return _payload(book)
    if ask and is_clean(view):
        return AskStockfish(to_fen(pos), name)
    move = _search(view, pos, name, rng)
    return {"kind": "end_turn"} if move is None else _payload(move)


def review_lines(pos: Position, budget: int) -> list[Line]:
    """The two best lines of a position by our own search, for the end-of-match review of the
    positions Stockfish does not know (spec F3 §6.5). Exact scores, as the review compares them."""
    moves = legal_moves(pos)
    if not moves:
        return []
    _, _, ranked = Searcher(budget, exact=True).best(pos, moves)
    return [_line(move, score) for move, score in ranked[:2]]


def _line(move: Move, score: int) -> Line:
    uci = square_name(move.frm) + square_name(move.to) + move.promotion
    if abs(score) >= MATE - 100:  # a mate found ``MATE - score`` plies away
        moves = (MATE - abs(score) + 1) // 2
        return Line(uci, mate=moves if score > 0 else -moves)
    return Line(uci, cp=score)
