"""Chaos card definitions (metadata + behavior) and the catalog that holds them."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from app.engine.core.types import SeatId


class Rarity(StrEnum):
    COMMON = "common"
    RARE = "rare"
    LEGENDARY = "legendary"


RARITY_WEIGHT: Mapping[Rarity, int] = {Rarity.COMMON: 60, Rarity.RARE: 30, Rarity.LEGENDARY: 10}

# An upgraded card is its base id with this mark ("chess.lava+"). Only a run puts one in a hand:
# no deal draws one and a room never chooses one (wave 1 spec §3).
UPGRADE_MARK = "+"


def base_id(card_id: str) -> str:
    return card_id.removesuffix(UPGRADE_MARK)


def is_upgraded(card_id: str) -> bool:
    return card_id.endswith(UPGRADE_MARK)


def upgraded(card_id: str) -> str:
    return base_id(card_id) + UPGRADE_MARK


class WhenPlayed(StrEnum):
    SYMMETRIC = "symmetric"
    OWNER_BENEFITS = "owner_benefits"


@dataclass(frozen=True, slots=True)
class ActiveEvent:
    """A chaos card at work on the table for some rounds.

    ``params`` are public. ``secret`` holds hidden values drawn from the ``secret`` stream; it
    never leaves the server.
    """

    card_id: str
    params: Mapping[str, Any]
    owner: SeatId | None
    remaining: int
    secret: Mapping[str, Any] = field(default_factory=dict)
    upgraded: bool = False  # played as its upgrade (the "+" id): its duration and params


Hook = Callable[[Any, ActiveEvent, Mapping[str, Any]], Any]


@dataclass(frozen=True, slots=True)
class Upgrade:
    """What the catalog knows of a card's upgrade; the rest is in its game's rules. ``duration``
    left at its default keeps the base card's."""

    duration: int | None = None


@dataclass(frozen=True, slots=True)
class ChaosCardDef:
    id: str
    game: str
    rarity: Rarity
    duration: int  # turns or rounds at work; 0 = instantaneous
    when_played: WhenPlayed
    drawn: bool = False  # the table may draw it too, besides the hands (chess)
    incompatible_with: frozenset[str] = frozenset()
    hooks: Mapping[str, Hook] = field(default_factory=dict)
    upgrade: Upgrade | None = None

    def duration_for(self, upgraded: bool) -> int:
        if upgraded and self.upgrade is not None and self.upgrade.duration is not None:
            return self.upgrade.duration
        return self.duration

    @property
    def i18n_key(self) -> str:
        return f"events.{self.id}"

    def metadata(self) -> dict[str, Any]:
        """Public, JSON-friendly description used by GET /api/events."""
        return {
            "id": self.id,
            "game": self.game,
            "rarity": self.rarity.value,
            "drawn": self.drawn,
            "duration": self.duration,
            "when_played": self.when_played.value,
            "incompatible_with": sorted(self.incompatible_with),
            "i18n_key": self.i18n_key,
        }


class CatalogError(ValueError):
    pass


class Catalog:
    """The cards by id. An upgraded id ("x+") finds the base card's def, when it has an upgrade.
    ``require_upgrades`` refuses a card without one (every card of a wave has its upgrade)."""

    def __init__(self, cards: Iterable[ChaosCardDef], *, require_upgrades: bool = False) -> None:
        self._cards: dict[str, ChaosCardDef] = {}
        for card in cards:
            if card.id in self._cards:
                raise CatalogError(f"duplicate chaos card id: {card.id}")
            if is_upgraded(card.id):
                raise CatalogError(f"{card.id}: a card id never ends in {UPGRADE_MARK!r}")
            self._cards[card.id] = card
        self._validate(require_upgrades)

    def _validate(self, require_upgrades: bool) -> None:
        for card in self._cards.values():
            if card.duration < 0:
                raise CatalogError(f"{card.id}: duration must be >= 0")
            if card.upgrade is None and require_upgrades:
                raise CatalogError(f"{card.id}: every card needs an upgrade")
            if card.duration_for(upgraded=True) < 0:
                raise CatalogError(f"{card.id}: upgrade duration must be >= 0")
            if card.id in card.incompatible_with:
                raise CatalogError(f"{card.id}: a card cannot be incompatible with itself")
            for other in card.incompatible_with:
                if other not in self._cards:
                    raise CatalogError(f"{card.id}: unknown incompatible card {other}")
                if card.id not in self._cards[other].incompatible_with:
                    raise CatalogError(f"{card.id} <-> {other}: incompatibility must be symmetric")

    def get(self, card_id: str) -> ChaosCardDef:
        """The card's def; for an upgraded id, its base card's (which holds the upgrade)."""
        card = self._cards.get(base_id(card_id))
        if card is None or (is_upgraded(card_id) and card.upgrade is None):
            raise CatalogError(f"unknown chaos card: {card_id}")
        return card

    def has(self, card_id: str) -> bool:
        card = self._cards.get(base_id(card_id))
        return card is not None and (not is_upgraded(card_id) or card.upgrade is not None)

    def for_game(self, game: str) -> tuple[ChaosCardDef, ...]:
        return tuple(
            sorted((c for c in self._cards.values() if c.game == game), key=lambda c: c.id)
        )

    def all(self) -> tuple[ChaosCardDef, ...]:
        return tuple(sorted(self._cards.values(), key=lambda c: c.id))
