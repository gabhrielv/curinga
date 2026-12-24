"""Small builders for chess positions in tests."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from app.engine.chess.board import Position, find_kings, from_fen, piece, square, square_name
from app.engine.chess.movegen import legal_moves
from app.engine.chess.rules11 import ChessRules11
from app.engine.chess.state import Action, ChessConfig, ChessState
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
