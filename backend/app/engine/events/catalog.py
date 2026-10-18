"""Chaos card definitions (metadata + behavior) and the catalog that holds them."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Literal, get_args

from app.engine.core.rng import Rng
from app.engine.core.types import Fact, SeatId

TriggerKind = Literal["random", "every_n_turns", "on_fact", "never"]
TRIGGER_KINDS: frozenset[str] = frozenset(get_args(TriggerKind))


class Rarity(StrEnum):
    COMMON = "common"
    RARE = "rare"
    LEGENDARY = "legendary"


RARITY_WEIGHT: Mapping[Rarity, int] = {Rarity.COMMON: 60, Rarity.RARE: 30, Rarity.LEGENDARY: 10}


class WhenPlayed(StrEnum):
    SYMMETRIC = "symmetric"
    OWNER_BENEFITS = "owner_benefits"


@dataclass(frozen=True, slots=True)
class Trigger:
    kind: TriggerKind
    n: int = 0
    fact: str = ""

    def fires(self, turn: int, facts: Sequence[Fact]) -> bool:
        """``on_fact`` only looks at public facts, so an announcement never leaks hidden state.

        ``random`` cards never fire here: the scheduler's chaos clock decides for all of them.
        """
        if self.kind == "every_n_turns":
            return self.n > 0 and turn > 0 and turn % self.n == 0
        if self.kind == "on_fact":
            return any(f.public and f.name == self.fact for f in facts)
        return False


@dataclass(frozen=True, slots=True)
class ActiveEvent:
    """An announced or active chaos event.

    ``params`` are public (announced with the event, drawn from the public ``events`` stream).
    ``secret`` holds hidden values drawn from the ``secret`` stream; it never leaves the server.
    """

    card_id: str
    params: Mapping[str, Any]
    owner: SeatId | None
    remaining: int
    secret: Mapping[str, Any] = field(default_factory=dict)
    hold: int = 0  # boundaries an announced card still waits before it may activate


Hook = Callable[[Any, ActiveEvent, Mapping[str, Any]], Any]
Resolver = Callable[[Rng], Mapping[str, Any]]
# Draws public params that depend on the game when announced (e.g. empty squares for terrain).
StateResolver = Callable[[Rng, Any], Mapping[str, Any]]
# Effects are deterministic in (state, event): any randomness is drawn up front by a resolver.
StateEffect = Callable[[Any, ActiveEvent], Any]
CanPlay = Callable[[Any, SeatId], bool]


@dataclass(frozen=True, slots=True)
class ChaosCardDef:
    id: str
    game: str
    rarity: Rarity
    trigger: Trigger
    duration: int  # event turns while active; 0 = instantaneous
    when_played: WhenPlayed
    incompatible_with: frozenset[str] = frozenset()
    resolve: Resolver | None = None  # draws public params when announced ("events" stream)
    resolve_secret: Resolver | None = None  # draws hidden values when announced ("secret" stream)
    resolve_on: StateResolver | None = None  # draws public params from the game state ("events")
    hooks: Mapping[str, Hook] = field(default_factory=dict)
    on_activate: StateEffect | None = None
    on_expire: StateEffect | None = None
    can_play: CanPlay | None = None

    @property
    def i18n_key(self) -> str:
        return f"events.{self.id}"

    def metadata(self) -> dict[str, Any]:
        """Public, JSON-friendly description used by GET /api/events."""
        return {
            "id": self.id,
            "game": self.game,
            "rarity": self.rarity.value,
            "trigger": {"kind": self.trigger.kind, "n": self.trigger.n, "fact": self.trigger.fact},
            "duration": self.duration,
            "when_played": self.when_played.value,
            "incompatible_with": sorted(self.incompatible_with),
            "i18n_key": self.i18n_key,
        }


class CatalogError(ValueError):
    pass


class Catalog:
    def __init__(self, cards: Iterable[ChaosCardDef]) -> None:
        self._cards: dict[str, ChaosCardDef] = {}
        for card in cards:
            if card.id in self._cards:
                raise CatalogError(f"duplicate chaos card id: {card.id}")
            self._cards[card.id] = card
        self._validate()

    def _validate(self) -> None:
        for card in self._cards.values():
            if card.duration < 0:
                raise CatalogError(f"{card.id}: duration must be >= 0")
            if card.trigger.kind not in TRIGGER_KINDS:
                raise CatalogError(f"{card.id}: unknown trigger kind {card.trigger.kind!r}")
            if card.trigger.kind == "every_n_turns" and card.trigger.n <= 0:
                raise CatalogError(f"{card.id}: every_n_turns needs n > 0")
            if card.trigger.kind == "on_fact" and not card.trigger.fact:
                raise CatalogError(f"{card.id}: on_fact needs a fact name")
            if card.id in card.incompatible_with:
                raise CatalogError(f"{card.id}: a card cannot be incompatible with itself")
            for other in card.incompatible_with:
                if other not in self._cards:
                    raise CatalogError(f"{card.id}: unknown incompatible card {other}")
                if card.id not in self._cards[other].incompatible_with:
                    raise CatalogError(f"{card.id} <-> {other}: incompatibility must be symmetric")

    def get(self, card_id: str) -> ChaosCardDef:
        try:
            return self._cards[card_id]
        except KeyError as exc:
            raise CatalogError(f"unknown chaos card: {card_id}") from exc

    def has(self, card_id: str) -> bool:
        return card_id in self._cards

    def for_game(self, game: str) -> tuple[ChaosCardDef, ...]:
        return tuple(
            sorted((c for c in self._cards.values() if c.game == game), key=lambda c: c.id)
        )

    def all(self) -> tuple[ChaosCardDef, ...]:
        return tuple(sorted(self._cards.values(), key=lambda c: c.id))
