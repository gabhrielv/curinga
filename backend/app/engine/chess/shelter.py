"""Which walls leave the side to move a move (Muralha, wave 1 spec §12.3).

Walls only stop things: a move that crosses or lands on one, and a slider's attack. So one pass
over the moves answers for any set of walls, without trying them on the board: a move is legal
behind the walls ``S`` when no wall of ``S`` stands in its way, and every line of attack on the
king after it has a wall of ``S`` on it.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from itertools import combinations

from app.engine.chess.board import (
    BISHOP,
    KING,
    KNIGHT,
    PAWN,
    ROOK,
    Position,
    atoms_of,
    color_of,
)
from app.engine.chess.movegen import (
    CASTLE,
    CASTLES,
    DIAGONAL_RAYS,
    JUMP,
    KING_TARGETS,
    KNIGHT_TARGETS,
    ORTHOGONAL_RAYS,
    PAWN_ATTACKS,
    Move,
    between,
    is_legal,
    make,
    pseudo_moves,
)


@dataclass(frozen=True, slots=True)
class Way:
    """What the walls must do for one move to be legal, as bitboards."""

    avoid: int  # no wall on these squares
    block: tuple[int, ...] = ()  # one wall at least on each of these lines

    def open_with(self, walls: int) -> bool:
        return not walls & self.avoid and all(walls & line for line in self.block)


def bits(squares: Iterable[int]) -> int:
    out = 0
    for sq in squares:
        out |= 1 << sq
    return out


def lines_on(pos: Position, target: int, by: int) -> tuple[int, ...] | None:
    """The lines on which ``by``'s sliders attack ``target``, each as the empty squares of the
    line; None when something attacks it that no wall can stop."""
    board = pos.board
    contact = ((KNIGHT, KNIGHT_TARGETS), (KING, KING_TARGETS), (PAWN, PAWN_ATTACKS[1 - by]))
    for atom, table in contact:
        for t in table[target]:
            if board[t] and color_of(board[t]) == by and atoms_of(board[t]) & atom:
                return None
    lines: list[int] = []
    for atom, rays in ((BISHOP, DIAGONAL_RAYS), (ROOK, ORTHOGONAL_RAYS)):
        for ray in rays[target]:
            line = 0
            for t in ray:
                if t in pos.walls:
                    break
                if board[t]:
                    if color_of(board[t]) == by and atoms_of(board[t]) & atom:
                        if not line:
                            return None
                        lines.append(line)
                    break
                line |= 1 << t
    return tuple(lines)


def _path(move: Move) -> int:
    if move.flags & CASTLE:
        return bits(next(c[5] for c in CASTLES if c[1] == move.frm and c[2] == move.to))
    crossed = () if move.flags & JUMP else between(move.frm, move.to)
    return bits((*crossed, move.to))


def ways(pos: Position) -> list[Way]:
    """Every move of the side to move that some walls (or none) make legal."""
    out: list[Way] = []
    for move in pseudo_moves(pos):
        if move.flags & CASTLE:
            if is_legal(pos, move):
                out.append(Way(_path(move)))
            continue
        path = _path(move)
        found = _way(pos, move, path | (1 << move.lands))
        if found is not None:
            out.append(found)
        if move.lands != move.to and not pos.board[move.lands]:
            # with a wall where the Ice would take it, the piece stops where it was played
            stop = _way(pos, move._replace(lands=move.to, promotion=""), path)
            if stop is not None:
                out.append(Way(stop.avoid, (*stop.block, 1 << move.lands)))
    return out


def _way(pos: Position, move: Move, avoid: int) -> Way | None:
    after = make(pos, move)
    king = after.kings[pos.turn]
    if king == move.lands and king in pos.lava:
        return None
    lines = lines_on(after, king, 1 - pos.turn)
    return None if lines is None else Way(avoid, lines)


def wall_sets(
    pos: Position, options: tuple[int, ...], count: int
) -> tuple[tuple[int, ...], ...] | None:
    """The sets of ``count`` options that leave the side to move a move, in the options' order;
    None when every set does."""
    found = ways(pos)
    seen = apart = 0  # moves already legal that share no square: one wall stops one of them
    for way in found:
        if not way.block and not way.avoid & seen:
            seen |= way.avoid
            apart += 1
    if apart > count:
        return None
    found.sort(key=lambda way: len(way.block))
    sets = tuple(combinations(options, count))
    good = tuple(s for s in sets if any(way.open_with(bits(s)) for way in found))
    return None if len(good) == len(sets) else good
