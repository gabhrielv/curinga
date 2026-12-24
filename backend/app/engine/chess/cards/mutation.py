"""Mutação: my next pawn to promote may become an Amazona. It waits until then, whatever I pick."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import AMAZON_PROMOTIONS, STANDARD_PROMOTIONS, WHITE, Position
from app.engine.chess.cards.base import ChessCard
from app.engine.chess.state import ChessState, Effect
from app.engine.events.catalog import Rarity


class Mutation(ChessCard):
    id = "chess.mutation"
    rarity = Rarity.COMMON

    def change(self, pos: Position, effect: Effect) -> Position:
        """Upgraded, that pawn promotes one rank sooner too."""
        (white, black), (early_white, early_black) = pos.promotions, pos.early
        if pos.turn == WHITE:
            white, early_white = AMAZON_PROMOTIONS, int(effect.upgraded)
        else:
            black, early_black = AMAZON_PROMOTIONS, 7 - effect.upgraded
        return replace(pos, promotions=(white, black), early=(early_white, early_black))

    def over(self, state: ChessState, effect: Effect) -> bool:
        assert effect.owner is not None  # a personal card
        return state.pos.promotions[state.colors[effect.owner]] == STANDARD_PROMOTIONS
