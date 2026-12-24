"""Pressa: a second move in the same turn. It gives no check and takes nothing, it may be left
out, and there is none after a first move that gives check."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import FREE_SECOND, QUIET_SECOND, WHITE
from app.engine.chess.cards.base import ChessCard, Step, update
from app.engine.chess.movegen import Move, in_check, legal_moves
from app.engine.chess.state import ChessState, Effect
from app.engine.core.types import SeatId
from app.engine.events.catalog import Rarity


class Haste(ChessCard):
    id = "chess.haste"
    rarity = Rarity.LEGENDARY

    def until(self, at: int, up: bool) -> int:
        return at + 1  # it ends with the turn it is played in

    def moved(self, state: ChessState, effect: Effect, move: Move, seat: SeatId) -> Step:
        pos = state.pos
        if effect.data or in_check(pos):
            return state, ()
        again = replace(
            pos,
            turn=1 - pos.turn,
            ep=-1,
            fullmove=pos.fullmove - (pos.turn == WHITE),
            second=FREE_SECOND if effect.upgraded else QUIET_SECOND,
        )
        if not legal_moves(again):
            return state, ()
        state, _ = update(state, effect, data=(1,))  # the first move is made
        return replace(state, pos=again), ()
