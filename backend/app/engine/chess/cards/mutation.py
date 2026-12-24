"""Mutação: my next pawn to promote may become an Amazona. It waits until then, whatever I pick."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import (
    AMAZON_PROMOTIONS,
    STANDARD_PROMOTIONS,
    WHITE,
    Position,
    color_of,
    kind_of,
)
from app.engine.chess.cards.base import ChessCard, Need, Reading, Wish
from app.engine.chess.state import ChessState, Effect
from app.engine.events.catalog import Rarity

ON_ITS_WAY = 150  # what it is worth to the AI with a pawn on its way, in centipawns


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

    def reads(self, r: Reading, need: Need) -> Wish | None:
        """With a pawn on its way: past the middle, and no pawn of theirs can stop it."""
        return Wish(ON_ITS_WAY) if any(_runs(r.pos, sq, r.color) for sq in range(64)) else None


def _runs(pos: Position, sq: int, color: int) -> bool:
    p = pos.board[sq]
    if not p or color_of(p) != color or kind_of(p) != "p":
        return False
    row, file = divmod(sq, 8)
    if row > 3 if color == WHITE else row < 4:
        return False
    ahead = range(row) if color == WHITE else range(row + 1, 8)
    return not any(
        (other := pos.board[r * 8 + f]) and color_of(other) != color and kind_of(other) == "p"
        for r in ahead
        for f in range(max(0, file - 1), min(8, file + 2))
    )
