"""Static evaluation for the chess search (spec F3 §6.2): material by movement atoms, piece-square
tables, and what the chaos changes. Scores are centipawns from the side to move's point of view."""

from __future__ import annotations

from app.engine.chess.board import (
    BISHOP,
    BLACK,
    KIND_ATOMS,
    KING,
    KNIGHT,
    PAWN,
    ROOK,
    SHAPE,
    WHITE,
    Position,
    atoms_of,
    color_of,
)

# Material by atoms: the Chancellor and the Archbishop sit between the rook and the queen, the
# Amazon above it.
ATOM_VALUE = {
    PAWN: 100,
    KNIGHT: 320,
    BISHOP: 330,
    ROOK: 500,
    BISHOP | ROOK: 900,
    ROOK | KNIGHT: 850,
    BISHOP | KNIGHT: 800,
    BISHOP | ROOK | KNIGHT: 1220,
    KING: 0,
}
LOCK_COST = 0.1  # a piece the Ice holds can neither escape nor help
ENDGAME_MATERIAL = 2600  # pieces (not pawns) on the board below which kings walk to the centre
MOP_UP_MARGIN = 300  # in an endgame this far ahead, the stronger side herds the other king

# Piece-square tables (Michniewski's simplified evaluation), a8 first, from white's side.
_PAWN = (
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
)  # fmt: skip
_KNIGHT = (
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
)  # fmt: skip
_BISHOP = (
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
)  # fmt: skip
_ROOK = (
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
)  # fmt: skip
_QUEEN = (
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
)  # fmt: skip
_KING_MIDDLE = (
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
)  # fmt: skip
_KING_END = (
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50,
)  # fmt: skip


def _table(atoms: int) -> tuple[int, ...]:
    if atoms & PAWN:
        return _PAWN
    if atoms & KING:
        return _KING_MIDDLE
    if atoms & BISHOP and atoms & ROOK:
        return _QUEEN  # the Amazon too
    if atoms & KNIGHT and atoms & (ROOK | BISHOP):
        return _KNIGHT  # the Chancellor and the Archbishop want the centre like a knight
    if atoms & ROOK:
        return _ROOK
    if atoms & BISHOP:
        return _BISHOP
    return _KNIGHT


def value(p: int) -> int:
    return VALUES[p & SHAPE]


def _weights(shape: int) -> tuple[int, int, tuple[int, ...]]:
    """What a piece of this shape adds to a position: its material as white counts it, the same
    if it is a piece (neither pawn nor king) whoever has it, and its worth on each square. The
    king's place depends on the rest of the board."""
    if not shape & 1 or shape >> 2 >= len(KIND_ATOMS):
        return 0, 0, (0,) * 64
    atoms, sign = atoms_of(shape), -1 if color_of(shape) == BLACK else 1
    worth, table = ATOM_VALUE.get(atoms, 900), _table(atoms)
    if atoms & KING:
        return 0, 0, (0,) * 64
    placed = tuple(sign * (worth + table[sq ^ 56 if sign < 0 else sq]) for sq in range(64))
    return sign * worth, 0 if atoms & PAWN else worth, placed


VALUES = tuple(
    ATOM_VALUE.get(atoms_of(shape), 900) if shape >> 2 < len(KIND_ATOMS) else 900
    for shape in range(SHAPE + 1)
)
_WEIGHTS = tuple(_weights(shape) for shape in range(SHAPE + 1))


def evaluate(pos: Position, lock_cost: float = LOCK_COST) -> int:
    """Material and placement for both sides, minus what stands on the Lava, which burns as its
    side's turn begins, and a part of what the Ice holds."""
    board, weights = pos.board, _WEIGHTS
    total = heavy = lead = 0
    for sq, p in enumerate(board):
        if p:
            worth, piece, placed = weights[p & SHAPE]
            total += placed[sq]
            heavy += piece
            lead += worth
    for sq in pos.lava:
        total -= weights[board[sq] & SHAPE][0]
    for sq in pos.locked:
        total -= int(weights[board[sq] & SHAPE][0] * lock_cost)
    endgame = heavy <= ENDGAME_MATERIAL
    kings_table = _KING_END if endgame else _KING_MIDDLE
    white, black = pos.kings
    if white >= 0:
        total += kings_table[white]
    if black >= 0:
        total -= kings_table[black ^ 56]
    if endgame and abs(lead) >= MOP_UP_MARGIN and white >= 0 and black >= 0:
        total += _mop_up(white, black, white_leads=lead > 0)
    return total if pos.turn == WHITE else -total


def _mop_up(white: int, black: int, *, white_leads: bool) -> int:
    """The side ahead drives the other king to the edge and walks its own king up to it, the way a
    lone king is mated; the search alone would not see that far."""
    loser = black if white_leads else white
    edge = max(3 - loser % 8, loser % 8 - 4) + max(3 - loser // 8, loser // 8 - 4)
    near = abs(white % 8 - black % 8) + abs(white // 8 - black // 8)
    bonus = 10 * edge + 4 * (14 - near)
    return bonus if white_leads else -bonus
