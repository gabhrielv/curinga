"""Room configuration chosen by the host (validated at the API/WS boundary)."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

from app.engine.catalog import CATALOG
from app.engine.events.catalog import is_upgraded

EventsModeName = Literal["off", "chosen", "random", "draft"]


class _GameRoomConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    game: str
    seats: int = Field(default=4, ge=2, le=6)
    events_mode: EventsModeName = "random"
    chosen_events: tuple[str, ...] = Field(default=(), max_length=20)
    fill_with_bots: bool = True

    @model_validator(mode="after")
    def _check_events(self) -> Self:
        game = self.game
        if self.events_mode == "chosen":
            if not self.chosen_events:
                raise ValueError("chosen_events must not be empty when events_mode is 'chosen'")
            for card_id in self.chosen_events:
                if is_upgraded(card_id):  # only a run's hand holds one (wave 1 spec §3)
                    raise ValueError(f"upgraded cards are only for the run: {card_id}")
                if not CATALOG.has(card_id) or CATALOG.get(card_id).game != game:
                    raise ValueError(f"unknown {game} chaos card: {card_id}")
        elif self.chosen_events:
            raise ValueError("chosen_events is only allowed when events_mode is 'chosen'")
        return self


class BlackjackRoomConfig(_GameRoomConfig):
    game: Literal["blackjack"] = "blackjack"
    total_rounds: Literal[10, 15, 20] = 10


class PokerRoomConfig(_GameRoomConfig):
    """Spec F2 §3.1: the chaos is on or off (no chosen cards, no draft)."""

    game: Literal["poker"] = "poker"
    events_mode: Literal["off", "random"] = "random"
    starting_chips: Literal[1000, 2000] = 1000
    hand_limit: Literal[0, 30, 50] = 30  # 0 = no limit
    blind_speed: Literal["slow", "normal", "turbo"] = "normal"


# Seconds per side and seconds added per move (spec F3 §3.1); "none" plays without a clock.
CLOCKS: dict[str, tuple[int, int]] = {
    "5+3": (300, 3),
    "10+5": (600, 5),
    "15+10": (900, 10),
    "none": (0, 0),
}
ClockName = Literal["5+3", "10+5", "15+10", "none"]
AiLevel = Literal["beginner", "casual", "club", "strong"]


class ChessRoomConfig(_GameRoomConfig):
    """Spec F3 §3.1: always two seats; the chaos is on or off (no chosen cards, no draft)."""

    game: Literal["chess"] = "chess"
    seats: Literal[2] = 2
    events_mode: Literal["off", "random"] = "random"
    clock: ClockName = "10+5"
    ai_level: AiLevel = "club"


AnyRoomConfig = BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig
RoomConfig = Annotated[AnyRoomConfig, Field(discriminator="game")]
_ROOM_CONFIG: TypeAdapter[AnyRoomConfig] = TypeAdapter(RoomConfig)


def parse_room_config(data: Any) -> AnyRoomConfig:
    """A stored config, validated for its game. A poker room stored before rules 6 with chosen
    cards or the Draft opens with its chaos on and without its chosen cards (spec F2 §8); a config
    received from a client goes through ``RoomConfig`` instead, which stays strict."""
    if (
        isinstance(data, Mapping)
        and data.get("game") == "poker"
        and data.get("events_mode") in ("chosen", "draft")
    ):
        data = {key: value for key, value in data.items() if key != "chosen_events"}
        data["events_mode"] = "random"
    return _ROOM_CONFIG.validate_python(data)
