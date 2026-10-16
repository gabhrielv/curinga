"""In-memory room runtime (one process) and the payloads broadcast to clients."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Hashable
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from app.services.games import GameAdapter
from app.services.room_config import RoomConfig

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


@dataclass(eq=False)
class RoomRuntime:
    id: uuid.UUID
    token_hash: str
    host_id: uuid.UUID
    host_name: str
    config: RoomConfig
    lobby: list[SeatSlot | None]
    hands: dict[str, tuple[str, ...]] = field(default_factory=dict)
    members: dict[uuid.UUID, set[Connection]] = field(default_factory=dict)
    names: dict[uuid.UUID, str] = field(default_factory=dict)
    match: LiveMatch | None = None
    closed: bool = False
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    deadlines: dict[int, tuple[Hashable, float]] = field(default_factory=dict)
    # A chess clock's running turn: its key and when it began (monotonic), from which the server
    # measures each move's time (spec F3 §3.3).
    turn: tuple[Hashable, float] | None = None
    # The last chess review sent to the room (match_extras), kept until the next match ends, so
    # someone who joins later gets it too.
    extras: dict[str, Any] | None = None
    timer_task: asyncio.Task[None] | None = None
    bot_task: asyncio.Task[None] | None = None
    idle_task: asyncio.Task[None] | None = None
    disconnect_tasks: dict[uuid.UUID, asyncio.Task[None]] = field(default_factory=dict)
    pause: Pause | None = None
    pause_task: asyncio.Task[None] | None = None
    pauses_used: dict[uuid.UUID, int] = field(default_factory=dict)
    send_timeout: float = 2.0

    def is_connected(self, user_id: uuid.UUID) -> bool:
        return bool(self.members.get(user_id))

    def lobby_index_of(self, user_id: uuid.UUID) -> int | None:
        for index, slot in enumerate(self.lobby):
            if slot is not None and slot.user_id == user_id:
                return index
        return None

    def running_match(self) -> LiveMatch | None:
        return self.match if self.match is not None and not self.match.finished else None

    def cancel_tasks(self) -> None:
        tasks = [
            self.timer_task,
            self.bot_task,
            self.idle_task,
            self.pause_task,
            *self.disconnect_tasks.values(),
        ]
        for task in tasks:
            if task is not None and task is not asyncio.current_task():
                task.cancel()
        self.disconnect_tasks.clear()

    # ----------------------------------------------------------- payloads
    def state_payload(self) -> dict[str, Any]:
        match = self.match
        return {
            "type": "room_state",
            "room": {
                "id": str(self.id),
                "game": self.config.game,
                "config": self.config.model_dump(mode="json"),
                "host_id": str(self.host_id),
                "closed": self.closed,
                "lobby": [
                    None
                    if slot is None
                    else {
                        "user_id": str(slot.user_id),
                        "name": slot.name,
                        "connected": self.is_connected(slot.user_id) if slot.user_id else False,
                    }
                    for slot in self.lobby
                ],
                "members": [
                    {"user_id": str(uid), "name": self.names.get(uid, "?")}
                    for uid, conns in self.members.items()
                    if conns
                ],
                "paused": self._pause_payload(),
                "match": None
                if match is None
                else {
                    "id": str(match.id),
                    "commit": match.commit,
                    "version": match.version,
                    "finished": match.finished,
                    "seats": [
                        {
                            "kind": slot.kind,
                            "name": slot.name,
                            "user_id": str(slot.user_id) if slot.user_id else None,
                            "connected": slot.kind == "bot"
                            or (slot.user_id is not None and self.is_connected(slot.user_id)),
                            "bot_controlled": slot.bot_controlled,
                            "bot_style": slot.bot_style,
                        }
                        for slot in match.seats
                    ],
                },
            },
        }

    def _pause_payload(self) -> dict[str, Any] | None:
        if self.pause is None:
            return None
        resume_in = None
        if self.pause.resume_at is not None:
            resume_in = round(max(0.0, self.pause.resume_at - time.monotonic()), 1)
        return {"by": str(self.pause.by), "name": self.pause.name, "resume_in": resume_in}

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


class RoomRegistry:
    def __init__(self) -> None:
        self._by_id: dict[uuid.UUID, RoomRuntime] = {}
        self._by_token: dict[str, RoomRuntime] = {}

    def add(self, room: RoomRuntime) -> None:
        self._by_id[room.id] = room
        self._by_token[room.token_hash] = room

    def remove(self, room: RoomRuntime) -> None:
        self._by_id.pop(room.id, None)
        self._by_token.pop(room.token_hash, None)

    def by_token_hash(self, token_hash: str) -> RoomRuntime | None:
        return self._by_token.get(token_hash)

    def by_id(self, room_id: uuid.UUID) -> RoomRuntime | None:
        return self._by_id.get(room_id)

    def all(self) -> list[RoomRuntime]:
        return list(self._by_id.values())
