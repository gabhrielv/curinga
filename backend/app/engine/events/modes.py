"""How a match draws its chaos events (spec §5.4). Shared by every game."""

from __future__ import annotations

from enum import StrEnum


class EventsMode(StrEnum):
    OFF = "off"
    CHOSEN = "chosen"
    RANDOM = "random"
    DRAFT = "draft"
