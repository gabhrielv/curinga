"""Room configuration chosen by the host (validated at the API/WS boundary)."""

from __future__ import annotations

from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine.catalog import CATALOG


class BlackjackRoomConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    game: Literal["blackjack"] = "blackjack"
    seats: int = Field(default=4, ge=2, le=6)
    total_rounds: Literal[10, 15, 20] = 10
    events_mode: Literal["off", "chosen", "random", "draft"] = "random"
    chosen_events: tuple[str, ...] = Field(default=(), max_length=20)
    fill_with_bots: bool = True

    @model_validator(mode="after")
    def _check_events(self) -> Self:
        if self.events_mode == "chosen":
            if not self.chosen_events:
                raise ValueError("chosen_events must not be empty when events_mode is 'chosen'")
            for card_id in self.chosen_events:
                if not CATALOG.has(card_id) or CATALOG.get(card_id).game != self.game:
                    raise ValueError(f"unknown 21 chaos card: {card_id}")
        elif self.chosen_events:
            raise ValueError("chosen_events is only allowed when events_mode is 'chosen'")
        return self


RoomConfig = BlackjackRoomConfig  # becomes a discriminated union on "game" in F2
