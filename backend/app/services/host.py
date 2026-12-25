"""What a match runs for: a room, or a solo run's fight. A host keeps who is connected, the match
in play with its clocks and tasks, and sends each member what they may see (one process)."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Hashable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, ClassVar, Literal, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.core.types import Outcome
from app.services.games import GameAdapter

log = logging.getLogger("curinga.realtime")


class Connection(Protocol):
    async def send_json(self, data: Any) -> None: ...


@dataclass(eq=False)
class SeatSlot:
    kind: Literal["user", "bot"]
    name: str
    holder: str  # identity that owns a chaos hand in the room series
    user_id: uuid.UUID | None = None
    lobby_index: int = 0
    bot_controlled: bool = False  # a human seat temporarily played by a bot
    bot_style: str | None = None  # a bot seat's personality (poker), shown translated

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> SeatSlot:
        """As ``to_json`` stored it."""
        user_id = data.get("user_id")
        return cls(
            kind="user" if data["kind"] == "user" else "bot",
            name=str(data["name"]),
            holder=str(data["holder"]),
            user_id=uuid.UUID(str(user_id)) if user_id else None,
            lobby_index=int(str(data.get("lobby_index", 0))),
            bot_style=str(data["bot_style"]) if data.get("bot_style") else None,
        )

    @property
    def is_bot_driven(self) -> bool:
        return self.kind == "bot" or self.bot_controlled

    def to_json(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "name": self.name,
            "holder": self.holder,
            "user_id": str(self.user_id) if self.user_id else None,
            "lobby_index": self.lobby_index,
            "bot_style": self.bot_style,
        }


@dataclass(eq=False)
class LiveMatch:
    id: uuid.UUID
    adapter: GameAdapter
    seed: bytes
    commit: str
    seats: list[SeatSlot]
    state: Any
    version: int = 0
    keys: list[Hashable] = field(default_factory=list)
    last_change: list[int] = field(default_factory=list)
    finished: bool = False

    def seat_of(self, user_id: uuid.UUID) -> int | None:
        for index, slot in enumerate(self.seats):
            if slot.user_id == user_id:
                return index
        return None

    def refresh_keys(self) -> None:
        rules = self.adapter.rules
        new_keys = [rules.decision_key(self.state, seat) for seat in range(len(self.seats))]
        if not self.keys:
            self.last_change = [self.version] * len(new_keys)
        else:
            for seat, key in enumerate(new_keys):
                if key != self.keys[seat]:
                    self.last_change[seat] = self.version
        self.keys = new_keys


@dataclass(frozen=True)
class Pause:
    """A paused table (spec §6, Pausa): who paused it, what each waiting clock had left, and when it
    resumes on its own (None against bots)."""

    by: uuid.UUID
    name: str
    left: dict[int, tuple[Hashable, float]]
    resume_at: float | None
    since: float = 0.0  # when it began (monotonic): a chess clock's turn moves on by the pause


@dataclass(frozen=True)
class MatchRow:
    """What a stored match belongs to, and what is kept with it besides who sits there."""

    config: dict[str, Any]
    room_id: uuid.UUID | None = None
    run_id: uuid.UUID | None = None
    seats: Sequence[Mapping[str, Any]] = ()  # per seat, what goes with it (a hand, the white)


@dataclass(eq=False, kw_only=True)
class MatchHost:
    timed: ClassVar[bool] = True  # its matches have clocks, and who lets one run out times out
    stands_in: ClassVar[bool] = True  # who leaves has a grace, then a bot plays or they lose
    pauses: ClassVar[bool] = True

    members: dict[uuid.UUID, set[Connection]] = field(default_factory=dict)
    names: dict[uuid.UUID, str] = field(default_factory=dict)
    match: LiveMatch | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    deadlines: dict[int, tuple[Hashable, float]] = field(default_factory=dict)
    # A chess clock's running turn: its key and when it began (monotonic), from which the server
    # measures each move's time (spec F3 §3.3).
    turn: tuple[Hashable, float] | None = None
    timer_task: asyncio.Task[None] | None = None
    bot_task: asyncio.Task[None] | None = None
    disconnect_tasks: dict[uuid.UUID, asyncio.Task[None]] = field(default_factory=dict)
    pause: Pause | None = None
    pause_task: asyncio.Task[None] | None = None
    pauses_used: dict[uuid.UUID, int] = field(default_factory=dict)
    send_timeout: float = 2.0

    # ------------------------------------------------- what each host decides
    def bots_may_move(self) -> bool:
        return True

    async def over(self, session: AsyncSession, match: LiveMatch, outcome: Outcome) -> None:
        """What the end of a match writes, in the same transaction as its result: an error here
        leaves the match unfinished."""

    def after_over(self, match: LiveMatch, outcome: Outcome) -> None:
        """What it changes in memory, once that is stored."""

    async def go_on(self) -> None:
        """What comes next, once everybody heard how the match ended."""

    def state_payload(self) -> dict[str, Any] | None:
        """What every member gets before their view of the match."""
        return None

    # ------------------------------------------------------------------------
    def is_connected(self, user_id: uuid.UUID) -> bool:
        return bool(self.members.get(user_id))

    def running_match(self) -> LiveMatch | None:
        return self.match if self.match is not None and not self.match.finished else None

    def _tasks(self) -> list[asyncio.Task[None] | None]:
        return [self.timer_task, self.bot_task, self.pause_task, *self.disconnect_tasks.values()]

    def cancel_tasks(self) -> None:
        for task in self._tasks():
            if task is not None and task is not asyncio.current_task():
                task.cancel()
        self.disconnect_tasks.clear()

    # ----------------------------------------------------------- payloads
    def view_payload(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        """The match as one seat sees it. There are no spectators: a member without a seat in this
        match waits in the lobby and gets no view."""
        match = self.match
        if match is None:
            return None
        seat = match.seat_of(user_id)
        if seat is None:
            return None
        now = time.monotonic()
        return {
            "type": "match_view",
            "match_id": str(match.id),
            "version": match.version,
            "seat": seat,
            "view": match.adapter.rules.view(match.state, seat),
            # When the running turn began, server time in ms (chess clocks count from it).
            "clock_started_at": None
            if self.turn is None
            else round((time.time() - (now - self.turn[1])) * 1000),
            # seconds left per waiting seat, so clients can show a countdown (visual only)
            "deadlines": {
                str(s): round(max(0.0, deadline - now), 1)
                for s, (_, deadline) in self.deadlines.items()
            }
            if self.pause is None
            else {str(s): round(left, 1) for s, (_, left) in self.pause.left.items()},
        }

    async def broadcast(self) -> None:
        state = self.state_payload()
        for user_id in list(self.members):
            view = self.view_payload(user_id)
            await self._send(user_id, state, view)

    async def send_all(self, payload: dict[str, Any]) -> None:
        for user_id in list(self.members):
            await self._send(user_id, payload)

    async def send_to(self, user_id: uuid.UUID, payload: dict[str, Any]) -> None:
        await self._send(user_id, payload)

    async def _send(self, user_id: uuid.UUID, *payloads: dict[str, Any] | None) -> None:
        """Sends under the room lock, so each send is bounded: a client that stopped reading or a
        dead socket is dropped instead of freezing the room."""
        conns = self.members.get(user_id, set())
        for conn in list(conns):
            try:
                for payload in payloads:
                    if payload is not None:
                        await asyncio.wait_for(conn.send_json(payload), self.send_timeout)
            except Exception:
                log.info("dropping a dead or stuck connection for %s", user_id)
                conns.discard(conn)
        if not conns:
            self.members.pop(user_id, None)
