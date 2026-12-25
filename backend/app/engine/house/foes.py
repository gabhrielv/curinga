"""The cards an opponent of a run's fight starts with (F4 spec §6.3)."""

from __future__ import annotations

from collections.abc import Mapping

from app.engine.core.rng import Rng
from app.engine.events.catalog import RARITY_WEIGHT, Rarity, upgraded
from app.engine.house.account import draw
from app.engine.house.terms import Duel


def foe_hand(duel: Duel, deck: Mapping[str, Rarity], rng: Rng) -> tuple[str, ...]:
    """Different cards of the game, by the rooms' rarity weights, the first ones upgraded."""
    cards = draw(
        rng, [(card, RARITY_WEIGHT[rarity]) for card, rarity in deck.items()], duel.foe_cards
    )
    better = duel.foe_upgraded
    return (*map(upgraded, cards[:better]), *cards[better:])
