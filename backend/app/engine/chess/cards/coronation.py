"""Coroação: for some turns the pawns of both sides promote on a nearer rank."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position
from app.engine.chess.cards.base import ChessCard
from app.engine.chess.state import Effect
from app.engine.events.catalog import Rarity


class Coronation(ChessCard):
    id = "chess.coronation"
    rarity = Rarity.RARE
    board = True
    at_once = False
    turns = 3

    def change(self, pos: Position, effect: Effect) -> Position:
        """White's 6th rank and black's 3rd; the 5th and the 4th upgraded."""
        return replace(pos, promo_rows=(3, 4) if effect.upgraded else (2, 5))

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, promo_rows=(0, 7))
