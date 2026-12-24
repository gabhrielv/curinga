"""Areia: one square nobody stands on nor crosses for a turn; it drops at once."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position
from app.engine.chess.cards.base import ChessCard, Need
from app.engine.chess.cards.ground import contest, nearest, open_squares
from app.engine.chess.movegen import legal_moves
from app.engine.chess.sight import seen_board
from app.engine.chess.state import ChessState, Effect
from app.engine.core.types import SeatId
from app.engine.events.catalog import Rarity


class Sand(ChessCard):
    id = "chess.sand"
    rarity = Rarity.COMMON
    turns = 1
    turns_up = 2

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        options = tuple(
            sq for sq in open_squares(state, seat) if legal_moves(_covered(state.pos, sq))
        )
        seen = replace(state.pos, board=seen_board(state, seat))
        return Need(1, options, None, nearest(contest(seen, options), 1))

    def change(self, pos: Position, effect: Effect) -> Position:
        return _covered(pos, *effect.squares)

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, walls=pos.walls - frozenset(effect.squares))


def _covered(pos: Position, *squares: int) -> Position:
    return replace(pos, walls=pos.walls | frozenset(squares))
