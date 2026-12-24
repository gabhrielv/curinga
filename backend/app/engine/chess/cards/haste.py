"""Pressa: a second move in the same turn. It gives no check and takes nothing, it may be left
out, and there is none after a first move that gives check."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import FREE_SECOND, QUIET_SECOND, WHITE, Position
from app.engine.chess.cards.base import ChessCard, Need, Reading, Step, Wish, update
from app.engine.chess.movegen import Move, in_check, legal_moves
from app.engine.chess.state import ChessState, Effect
from app.engine.core.types import SeatId
from app.engine.events.catalog import Rarity

TEMPO = 40  # what two moves running are worth in any position, in centipawns


class Haste(ChessCard):
    id = "chess.haste"
    rarity = Rarity.LEGENDARY

    def until(self, at: int, up: bool) -> int:
        return at + 1  # it ends with the turn it is played in

    def moved(self, state: ChessState, effect: Effect, move: Move, seat: SeatId) -> Step:
        if effect.data:
            return state, ()  # the second move is made
        again = self.carry(state.pos, move, effect.upgraded)
        if again is state.pos:
            return state, ()
        state, _ = update(state, effect, data=(1,))
        return replace(state, pos=again), ()

    def carry(self, pos: Position, move: Move, up: bool) -> Position:
        if in_check(pos):
            return pos
        again = replace(
            pos,
            turn=1 - pos.turn,
            ep=-1,
            fullmove=pos.fullmove - (pos.turn == WHITE),
            second=FREE_SECOND if up else QUIET_SECOND,
        )
        return again if legal_moves(again) else pos

    def reads(self, r: Reading, need: Need) -> Wish:
        """Two moves running are nearly always worth something: it waits for more than that."""
        return Wish(r.gain(self, ()) - TEMPO)
