"""Small builders for chess positions in tests."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position, find_kings, from_fen, piece, square, square_name
from app.engine.chess.movegen import legal_moves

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
