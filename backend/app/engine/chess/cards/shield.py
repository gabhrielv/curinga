"""Escudo: the piece that makes this move cannot be captured during the next replies. It keeps
its shield as it moves, and loses it the moment it gives check."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position, uid_of
from app.engine.chess.cards.base import ChessCard, Step, square_of, update
from app.engine.chess.movegen import Move, keep_shields
from app.engine.chess.state import ChessState, Effect
from app.engine.core.types import SeatId
from app.engine.events.catalog import Rarity


class Shield(ChessCard):
    id = "chess.shield"
    rarity = Rarity.COMMON
    turns = 2
    turns_up = 3

    def moved(self, state: ChessState, effect: Effect, move: Move, seat: SeatId) -> Step:
        if effect.uids:
            return state, ()  # it is on a piece already, and goes with it
        state, _ = update(state, effect, uids=(uid_of(state.pos.board[move.lands]),))
        return replace(state, pos=self.carry(state.pos, move, effect.upgraded)), ()

    def carry(self, pos: Position, move: Move, up: bool) -> Position:
        return keep_shields(replace(pos, shielded=pos.shielded | {move.lands}))

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, shielded=pos.shielded - {square_of(pos, uid) for uid in effect.uids})

    def over(self, state: ChessState, effect: Effect) -> bool:
        """It broke, or its piece is gone."""
        return any(square_of(state.pos, uid) not in state.pos.shielded for uid in effect.uids)
