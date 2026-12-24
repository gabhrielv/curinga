"""Névoa: my half of the board is hidden from the other side during its next reply, from this
move on."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.cards.base import ChessCard, Step
from app.engine.chess.state import ChessState, Effect, Veil
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity


class Fog(ChessCard):
    id = "chess.fog"
    rarity = Rarity.RARE
    turns = 1
    turns_up = 2

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        assert effect.owner is not None  # a personal card
        veil = Veil(1 - effect.owner, len(state.history), state.pos.board, len(state.burned))
        return replace(state, veils=(*state.veils, veil)), ()

    def end(self, state: ChessState, effect: Effect) -> Step:
        return replace(state, veils=tuple(v for v in state.veils if v.seat == effect.owner)), ()
