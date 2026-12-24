"""Lava: at the start of each side's turn, every piece of that side still on it burns."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position
from app.engine.chess.cards.ground import Ground
from app.engine.chess.state import Effect
from app.engine.events.catalog import Rarity


class Lava(Ground):
    id = "chess.lava"
    rarity = Rarity.COMMON
    turns = 4

    def change(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, lava=pos.lava | frozenset(effect.squares))

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, lava=pos.lava - frozenset(effect.squares))
