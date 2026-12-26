"""A room's options as plain data, read back from where they were stored. What a client sends is
validated at the API's door by the models of ``room_config.py``; this reads the same options
without pydantic, which the browser does not have, and refuses the same ones."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import asdict, dataclass, fields
from typing import Any, ClassVar, Protocol

from app.core.app_error import AppError
from app.engine.catalog import CATALOG
from app.engine.events.catalog import is_upgraded

# Seconds per side and seconds added per move (spec F3 §3.1); "none" plays without a clock.
CLOCKS: dict[str, tuple[int, int]] = {
    "5+3": (300, 3),
    "10+5": (600, 5),
    "15+10": (900, 10),
    "none": (0, 0),
}
MOST_CHOSEN = 20


class RoomOptions(Protocol):
    """What the services read of any room's options; the rest is its game's (``games.py``)."""

    @property
    def game(self) -> str: ...
    @property
    def seats(self) -> int: ...
    @property
    def fill_with_bots(self) -> bool: ...
    def model_dump(self, *, mode: str) -> dict[str, Any]: ...


@dataclass(frozen=True)
class _Options:
    CHOICES: ClassVar[Mapping[str, tuple[Any, ...]]]

    def model_dump(self, *, mode: str = "json") -> dict[str, Any]:
        """As the API's models write themselves."""
        dump = asdict(self)
        dump["chosen_events"] = list(dump["chosen_events"])
        return dump


@dataclass(frozen=True)
class BlackjackOptions(_Options):
    game: str = "blackjack"
    seats: int = 4
    events_mode: str = "random"
    chosen_events: tuple[str, ...] = ()
    fill_with_bots: bool = True
    total_rounds: int = 10

    CHOICES: ClassVar[Mapping[str, tuple[Any, ...]]] = {
        "seats": (2, 3, 4, 5, 6),
        "events_mode": ("off", "chosen", "random", "draft"),
        "total_rounds": (10, 15, 20),
    }


@dataclass(frozen=True)
class PokerOptions(_Options):
    game: str = "poker"
    seats: int = 4
    events_mode: str = "random"
    chosen_events: tuple[str, ...] = ()
    fill_with_bots: bool = True
    starting_chips: int = 1000
    hand_limit: int = 30
    blind_speed: str = "normal"

    CHOICES: ClassVar[Mapping[str, tuple[Any, ...]]] = {
        "seats": (2, 3, 4, 5, 6),
        "events_mode": ("off", "random"),
        "starting_chips": (1000, 2000),
        "hand_limit": (0, 30, 50),
        "blind_speed": ("slow", "normal", "turbo"),
    }


@dataclass(frozen=True)
class ChessOptions(_Options):
    game: str = "chess"
    seats: int = 2
    events_mode: str = "random"
    chosen_events: tuple[str, ...] = ()
    fill_with_bots: bool = True
    clock: str = "10+5"
    ai_level: str = "club"

    CHOICES: ClassVar[Mapping[str, tuple[Any, ...]]] = {
        "seats": (2,),
        "events_mode": ("off", "random"),
        "clock": tuple(CLOCKS),
        "ai_level": ("beginner", "casual", "club", "strong"),
    }


AnyOptions = BlackjackOptions | PokerOptions | ChessOptions
OPTIONS: dict[str, type[AnyOptions]] = {
    "blackjack": BlackjackOptions,
    "poker": PokerOptions,
    "chess": ChessOptions,
}


def parse_options(data: Any) -> AnyOptions:
    """Raises ``VALIDATION_ERROR``. A poker room stored before rules 6 with chosen cards or the
    Draft opens with its chaos on and without its chosen cards (spec F2 §8)."""
    game = data.get("game") if isinstance(data, Mapping) else None
    kind = OPTIONS.get(game) if isinstance(game, str) else None
    if kind is None:
        raise AppError("VALIDATION_ERROR", 422)
    values = dict(data)
    if game == "poker" and values.get("events_mode") in ("chosen", "draft"):
        values.pop("chosen_events", None)
        values["events_mode"] = "random"
    chosen = values.pop("chosen_events", [])
    if (
        not values.keys() <= {field.name for field in fields(kind)}
        or not isinstance(values.get("fill_with_bots", True), bool)
        or not all(_is_one_of(values.get(k, v[0]), v) for k, v in kind.CHOICES.items())
        or not _may_choose(kind.game, values.get("events_mode"), chosen)
    ):
        raise AppError("VALIDATION_ERROR", 422)
    return kind(**values, chosen_events=tuple(chosen))


def _is_one_of(value: Any, choices: tuple[Any, ...]) -> bool:
    return any(type(value) is type(choice) and value == choice for choice in choices)


def _may_choose(game: str, mode: Any, chosen: Any) -> bool:
    if not isinstance(chosen, list | tuple) or len(chosen) > MOST_CHOSEN:
        return False
    if mode != "chosen":
        return not chosen
    return bool(chosen) and all(
        isinstance(card, str)
        and not is_upgraded(card)  # only a run's hand holds one (wave 1 spec §3)
        and CATALOG.has(card)
        and CATALOG.get(card).game == game
        for card in chosen
    )
