"""The run's own state (F4 spec §6, §10.3)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

StopKind = Literal["fight", "elite", "event", "shop", "rest", "boss"]
GAMES = ("blackjack", "poker", "chess")


@dataclass(frozen=True, slots=True)
class Stop:
    """One place of an act's map."""

    id: str  # "{floor}-{column}", or "boss"
    floor: int  # from 1; the boss is past the last one
    column: int
    kind: StopKind
    game: str | None = None  # of a fight or an elite
    foe: int = 0  # 0 to 2: who sits there (at poker, how they play)
    event: str | None = None
    to: tuple[str, ...] = ()  # the stops it leads to
