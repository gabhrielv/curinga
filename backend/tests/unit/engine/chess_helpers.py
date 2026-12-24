"""Small builders for chess positions in tests."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from app.engine.chess.board import Position, find_kings, from_fen, piece, square, square_name
from app.engine.chess.movegen import legal_moves
from app.engine.chess.rules11 import ChessRules11
from app.engine.chess.state import Action, ChessConfig, ChessState
from app.engine.core.rng import Rng
from app.engine.core.types import Transition
from app.engine.events.modes import EventsMode

KINGS_ONLY = "k7/8/8/8/8/8/8/7K w - - 0 1"


def position(fen: str, *, ice: str = "", lava: str = "", **pieces: tuple[int, str]) -> Position:
    """A FEN plus optional terrain ("a4 a5") and extra pieces by square, e.g. ``d4=(WHITE, "c")``."""
    pos = from_fen(fen)
    board = list(pos.board)
    for name, (color, kind) in pieces.items():
        board[square(name)] = piece(color, kind, 90 + square(name))
    cells = tuple(board)
    return replace(
        pos,
        board=cells,
        kings=find_kings(cells),
        ice=frozenset(square(s) for s in ice.split()),
        lava=frozenset(square(s) for s in lava.split()),
    )


def targets(pos: Position, frm: str) -> dict[str, str]:
    """Legal moves of the piece on ``frm``: played square (+ promotion) -> landing square."""
    out: dict[str, str] = {}
    for m in legal_moves(pos):
        if m.frm == square(frm):
            out[square_name(m.to) + m.promotion] = square_name(m.lands)
    return out


def squares(names: str) -> tuple[int, ...]:
    """Squares by name, in order: ``squares("e4 d5")``."""
    return tuple(square(name) for name in names.split())


# ------------------------------------------------------------- rules version 11: the ten cards
def match11(
    rules: ChessRules11,
    fen: str = "",
    *,
    white: Sequence[str] = (),
    black: Sequence[str] = (),
    seed: bytes = bytes(16),
    **config: Any,
) -> ChessState:
    """A match with chaos on, seat 0 playing white, from ``fen`` and with these hands."""
    settings: dict[str, Any] = {"white": 0, "events_mode": EventsMode.RANDOM, **config}
    state = rules.setup(ChessConfig(**settings), seed)
    pos = from_fen(fen) if fen else state.pos
    return settle(rules, replace(state, pos=pos, hands=(tuple(white), tuple(black))))


def settle(rules: ChessRules11, state: ChessState) -> ChessState:
    """A state edited by hand, as if the turn had just begun in it."""
    return rules._mark_turn(replace(state, seen=(rules._key(state),)))


def move11(rules: ChessRules11, state: ChessState, moves: str) -> ChessState:
    """Moves in UCI, played by whoever is to move."""
    for text in moves.split():
        seat = rules.seat_to_move(state)
        action = Action("move", seat, square(text[:2]), square(text[2:4]), text[4:])
        state = rules.apply(state, action).state
    return state


def card11(rules: ChessRules11, state: ChessState, card_id: str, names: str = "") -> ChessState:
    """The side to move plays a card of its hand, on the squares named."""
    seat = rules.seat_to_move(state)
    index = state.hands[seat].index(card_id)
    action = Action("play_card", seat, index=index, squares=squares(names))
    return rules.apply(state, action).state


def mirrored(fen: str) -> str:
    """The same position with the colours changed over, top to bottom."""
    board, turn, rights, ep, half, full = fen.split()
    rows = "/".join(row.swapcase() for row in reversed(board.split("/")))
    passed = ep if ep == "-" else ep[0] + str(9 - int(ep[1]))
    return " ".join([rows, "b" if turn == "w" else "w", rights.swapcase(), passed, half, full])


def random_step(rules: ChessRules11, state: ChessState, rng: Rng) -> Transition[ChessState]:
    """Anything the side to move may do, at random: cards and captures more often, so that much
    happens in a short match."""
    seat = rules.seat_to_move(state)
    offers = rules.turns.offers(state)
    if offers:
        return rules.apply(state, Action("choose", seat, index=rng.randbelow(len(offers))))
    if state.pos.second and rng.randbelow(4) == 0:
        return rules.apply(state, Action("end_turn", seat))
    ready = rules.playable_indices(state, seat)
    if ready and (rules.saving(state) or rng.randbelow(3) == 0):
        index = ready[rng.randbelow(len(ready))]
        need = rules.turns.needs(state, seat)[index]
        if need.sets is not None:
            picked = need.sets[rng.randbelow(len(need.sets))]
        else:
            left = list(need.options)
            picked = tuple(left.pop(rng.randbelow(len(left))) for _ in range(need.count))
        return rules.apply(state, Action("play_card", seat, index=index, squares=picked))
    moves = legal_moves(state.pos)
    captures = [m for m in moves if state.pos.board[m.to]]
    if captures and rng.randbelow(2):
        moves = captures
    move = moves[rng.randbelow(len(moves))]
    return rules.apply(state, Action("move", seat, move.frm, move.to, move.promotion))
