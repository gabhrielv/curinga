"""Types shared by every game engine."""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, ClassVar, Protocol

SeatId = int
View = dict[str, Any]


@dataclass(frozen=True, slots=True)
class Fact:
    """Something that happened. Feeds event triggers, missions and achievements.

    ``public=False`` marks a fact derived from still-hidden state (e.g. about the dealer's hole
    card). Private facts never feed event triggers: an announcement would leak them.
    """

    name: str
    data: Mapping[str, Any] = field(default_factory=dict)
    public: bool = True


@dataclass(frozen=True, slots=True)
class Transition[S]:
    state: S
    facts: tuple[Fact, ...] = ()


@dataclass(frozen=True, slots=True)
class Outcome:
    winners: tuple[SeatId, ...]
    scores: Mapping[SeatId, int]
    data: Mapping[str, Any] = field(default_factory=dict)


class EngineError(Exception):
    """An illegal action. ``code`` is an error-envelope code (e.g. ILLEGAL_ACTION)."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(detail or code)
        self.code = code
        self.detail = detail


class GameRules[S](Protocol):
    game_id: ClassVar[str]

    def setup(self, config: Any, seed: bytes) -> S: ...

    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Any: ...

    def legal_actions(self, state: S, seat: SeatId) -> Sequence[str]: ...

    def decision_key(self, state: S, seat: SeatId) -> Hashable:
        """Changes whenever what this seat can decide changes (used for STALE_ACTION)."""
        ...

    def pending_seats(self, state: S) -> Sequence[SeatId]:
        """Seats the match is waiting on (drives turn timers)."""
        ...

    def apply(self, state: S, action: Any) -> Transition[S]: ...

    def view(self, state: S, seat: SeatId | None) -> View: ...

    def replay_view(self, state: S) -> View: ...

    def outcome(self, state: S) -> Outcome | None: ...
