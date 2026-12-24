"""Muralha: walls nothing passes but a knight's jump. They rise at once, so they may stop a check,
and even take the player out of a checkmate."""

from __future__ import annotations

from dataclasses import replace
from itertools import combinations

from app.engine.chess.board import Position
from app.engine.chess.cards.base import ChessCard, Need, Step, update
from app.engine.chess.cards.ground import contest, draw_near_the_fight, nearest, open_squares
from app.engine.chess.movegen import in_check, legal_moves
from app.engine.chess.shelter import bits, lines_on, wall_sets, ways
from app.engine.chess.sight import seen_board
from app.engine.chess.state import ChessState, Effect
from app.engine.core.rng import Rng
from app.engine.core.types import SeatId
from app.engine.events.catalog import Rarity

MANY = 24  # the options offered when three walls are not free to go anywhere


class Wall(ChessCard):
    id = "chess.wall"
    rarity = Rarity.COMMON
    board = True
    saves = True
    uncovers = True
    turns = 3

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        count = 3 if up else 2
        pos = state.pos
        mine = None if seat is None else state.colors[seat]
        options = open_squares(state, seat, beside=mine)
        if len(options) < count:
            return Need(count, options)
        seen = replace(pos, board=seen_board(state, seat))
        scores = contest(seen, options)
        if mine != pos.turn:
            return Need(count, options, None, nearest(scores, count))
        sets = wall_sets(pos, options, count)
        if sets is not None and count > 2 and len(options) > MANY:
            useful = bits(sq for way in ways(pos) for line in way.block for sq in _on(line))
            options = tuple(
                sorted(sorted(options, key=lambda sq: (not useful >> sq & 1, -scores[sq]))[:MANY])
            )
            sets = wall_sets(pos, options, count)
        return Need(count, options, sets, _suggest(seen, options, sets, scores, count))

    def draw(self, state: ChessState, rng: Rng) -> tuple[int, ...] | None:
        return draw_near_the_fight(state, rng, (1, 1))

    def change(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, walls=pos.walls | frozenset(effect.squares))

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, walls=pos.walls - frozenset(effect.squares))

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        """Walls the table announced rise only where nothing stands now, and never take the last
        move from the side to move: then only one rises, or none."""
        free = tuple(sq for sq in effect.squares if not state.pos.board[sq])
        kept: tuple[int, ...] = free
        if legal_moves(state.pos):
            tries = (s for n in range(len(free), -1, -1) for s in combinations(free, n))
            kept = next(
                s for s in tries if legal_moves(self.change(state.pos, replace(effect, squares=s)))
            )
        state, effect = update(state, effect, squares=kept)
        return replace(state, pos=self.change(state.pos, effect)), ()


def _on(line: int) -> list[int]:
    return [sq for sq in range(64) if line >> sq & 1]


def _suggest(
    pos: Position,
    options: tuple[int, ...],
    sets: tuple[tuple[int, ...], ...] | None,
    scores: dict[int, int],
    count: int,
) -> tuple[int, ...]:
    """The set nearest the fight; in check, first of all one that stops the check. ``pos`` is
    what the player sees of the board."""
    checks = lines_on(pos, pos.kings[pos.turn], 1 - pos.turn) if in_check(pos) else ()
    if sets is None:
        if not checks:
            return nearest(scores, count)
        near_king = [sq for line in checks for sq in _on(line) if sq in scores]
        sets = tuple(combinations(sorted({*near_king, *nearest(scores, 8)}), count))

    def worth(squares: tuple[int, ...]) -> tuple[bool, int]:
        walls = bits(squares)
        stops = bool(checks) and all(walls & line for line in checks or ())
        return stops, sum(scores[sq] for sq in squares)

    return max(sets, key=worth, default=())
