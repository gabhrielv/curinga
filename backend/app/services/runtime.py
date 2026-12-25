"""In-memory room runtime (one process) and the payloads broadcast to clients."""

from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.repositories import rooms as repo
from app.engine.core.types import Outcome
from app.services.host import LiveMatch, MatchHost, SeatSlot
from app.services.room_config import RoomConfig


@dataclass(eq=False, kw_only=True)
class RoomRuntime(MatchHost):
    id: uuid.UUID
    token_hash: str
    host_id: uuid.UUID
    host_name: str
    config: RoomConfig
    lobby: list[SeatSlot | None]
    hands: dict[str, tuple[str, ...]] = field(default_factory=dict)
    closed: bool = False
    # The last chess review sent to the room (match_extras), kept until the next match ends, so
    # someone who joins later gets it too.
    extras: dict[str, Any] | None = None
    idle_task: asyncio.Task[None] | None = None

    def lobby_index_of(self, user_id: uuid.UUID) -> int | None:
        for index, slot in enumerate(self.lobby):
            if slot is not None and slot.user_id == user_id:
                return index
        return None

    def _tasks(self) -> list[asyncio.Task[None] | None]:
        return [*super()._tasks(), self.idle_task]

    # ------------------------------------------------------- a match's end
    @staticmethod
    def _hands_left(match: LiveMatch, outcome: Outcome) -> dict[str, tuple[str, ...]]:
        """Every seat's chaos hand, which seeds the room's next match."""
        by_seat: dict[str, list[str]] = dict(outcome.data.get("hands", {}))
        return {slot.holder: tuple(by_seat.get(str(i), [])) for i, slot in enumerate(match.seats)}

    async def over(self, session: AsyncSession, match: LiveMatch, outcome: Outcome) -> None:
        await repo.save_room_hands(session, self.id, self._hands_left(match, outcome))

    def after_over(self, match: LiveMatch, outcome: Outcome) -> None:
        self.hands.update(self._hands_left(match, outcome))
        self.extras = None  # the last review was of the match before this one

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
