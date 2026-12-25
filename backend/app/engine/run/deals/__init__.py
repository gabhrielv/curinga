"""The deals: what may be offered, what it asks in exchange and how it may be written."""

from __future__ import annotations

from collections.abc import Collection, Sequence

from app.engine.core.rng import Rng
from app.engine.events.catalog import RARITY_WEIGHT, Rarity
from app.engine.run.deals.base import NOTHING, Gain, Lever, Term, to_hundreds
from app.engine.run.deals.benefits import BENEFITS
from app.engine.run.deals.prices import PRICES
from app.engine.run.deals.styles import STYLES, Style, roll_style
from app.engine.run.deals.waiting import WAITING, Waiting

PRICES_OFFERED = 2


def allowed(benefit: str, price: str) -> bool:
    """The two sides of a deal never move the same lever."""
    return BENEFITS[benefit].lever is not PRICES[price].lever


def draw_benefits(
    rng: Rng,
    count: int,
    owned: Collection[str],
    slots: int | None,
    rarities: Sequence[Rarity] | None = None,
) -> tuple[str, ...]:
    """Different benefits I do not have: the rarity first, 60, 30 and 10, then one of it."""
    pools: dict[Rarity, list[str]] = {rarity: [] for rarity in rarities or Rarity}
    for benefit in BENEFITS.values():
        fits = benefit.id not in owned and (slots is not None or not benefit.only_with_slots)
        if benefit.rarity in pools and fits:
            pools[benefit.rarity].append(benefit.id)
    drawn: list[str] = []
    while len(drawn) < count and (left := [rarity for rarity in pools if pools[rarity]]):
        pool = pools[left[rng.weighted_index([RARITY_WEIGHT[rarity] for rarity in left])]]
        drawn.append(pool.pop(rng.randbelow(len(pool))))
    return tuple(drawn)


def draw_prices(rng: Rng, benefit: str, paid: Collection[str]) -> tuple[str, ...]:
    """Two prices for this benefit, none that I pay already; fewer when there are no more."""
    left = [price for price in PRICES if price not in paid and allowed(benefit, price)]
    count = min(PRICES_OFFERED, len(left))
    return tuple(left.pop(rng.randbelow(len(left))) for _ in range(count))


__all__ = [
    "BENEFITS",
    "NOTHING",
    "PRICES",
    "STYLES",
    "WAITING",
    "Gain",
    "Lever",
    "Style",
    "Term",
    "Waiting",
    "allowed",
    "draw_benefits",
    "draw_prices",
    "roll_style",
    "to_hundreds",
]
