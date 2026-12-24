"""Static evaluation for the chess search (spec F3 §6.2): material by movement atoms, piece-square
tables, and what the chaos changes. Scores are centipawns from the side to move's point of view."""

from __future__ import annotations

from functools import cache

from app.engine.chess.board import (
    BISHOP,
    KING,
    KNIGHT,
    PAWN,
    ROOK,
    SHAPE,
    WHITE,
    Position,
    atoms_of,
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
LAVA_RISK = 0.6  # a piece standing on the Lava is mostly lost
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
    return ATOM_VALUE.get(atoms_of(p), 900)


@cache
def _info(shape: int) -> tuple[int, tuple[int, ...], bool, bool]:
    """(value, table, is king, is pawn) of a piece's shape, computed once per shape."""
    atoms = atoms_of(shape)
    return ATOM_VALUE.get(atoms, 900), _table(atoms), bool(atoms & KING), bool(atoms & PAWN)


def evaluate(pos: Position, lava_risk: float = LAVA_RISK, lock_cost: float = LOCK_COST) -> int:
    """Material and placement for both sides, minus most of what stands on the Lava and a part of
    what the Ice holds (how much each weighs is the level's grasp of the chaos)."""
    board, lava, locked = pos.board, pos.lava, pos.locked
    total = heavy = 0
    material = [0, 0]  # white, black
    kings: list[tuple[int, int]] = []
    for sq, p in enumerate(board):
        if not p:
            continue
        worth, table, king, pawn = _info(p & SHAPE)
        if king:
            kings.append((sq, p))
            continue
        if not pawn:
            heavy += worth
        black = p & 2
        material[1 if black else 0] += worth
        w = worth + table[sq ^ 56 if black else sq]
        if lava and sq in lava:
            w -= int(worth * lava_risk)
        if locked and sq in locked:
            w -= int(worth * lock_cost)
        total += -w if black else w
    kings_table = _KING_END if heavy <= ENDGAME_MATERIAL else _KING_MIDDLE
    for sq, p in kings:
        total += -kings_table[sq ^ 56] if p & 2 else kings_table[sq]
    lead = material[0] - material[1]
    if heavy <= ENDGAME_MATERIAL and abs(lead) >= MOP_UP_MARGIN and len(kings) == 2:
        total += _mop_up(kings, white_leads=lead > 0)
    return total if pos.turn == WHITE else -total


def _mop_up(kings: list[tuple[int, int]], *, white_leads: bool) -> int:
    """The side ahead drives the other king to the edge and walks its own king up to it, the way a
    lone king is mated; the search alone would not see that far."""
    white = next(sq for sq, p in kings if not p & 2)
    black = next(sq for sq, p in kings if p & 2)
    loser = black if white_leads else white
    edge = max(3 - loser % 8, loser % 8 - 4) + max(3 - loser // 8, loser // 8 - 4)
    near = abs(white % 8 - black % 8) + abs(white // 8 - black // 8)
    bonus = 10 * edge + 4 * (14 - near)
    return bonus if white_leads else -bonus
