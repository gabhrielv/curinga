"""Rooms: create, join/leave, seats, host config, close. Owns the in-memory registry."""

from __future__ import annotations

import asyncio
import uuid

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import new_token, token_hash
from app.db.models import Room, User
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.services.host import Connection, SeatSlot
from app.services.matches import MatchService
from app.services.room_config import RoomConfig
from app.services.runtime import RoomRegistry, RoomRuntime


class RoomService:
    def __init__(
        self, db: Database, settings: Settings, registry: RoomRegistry, matches: MatchService
    ) -> None:
        self.db = db
        self.settings = settings
        self.registry = registry
        self.matches = matches
        self._joined: dict[Connection, RoomRuntime] = {}

    # ---------------------------------------------------------------- create
    async def create(self, host: User, config: RoomConfig) -> tuple[RoomRuntime, str]:
        token = new_token()
        room_id = uuid.uuid4()
        async with self.db.session() as session:
            await repo.add_room(
                session,
                Room(
                    id=room_id,
                    token_hash=token_hash(token),
                    host_id=host.id,
                    game=config.game,
                    config=config.model_dump(mode="json"),
                ),
            )
            await session.commit()
        room = RoomRuntime(
            id=room_id,
            token_hash=token_hash(token),
            host_id=host.id,
            host_name=host.username,
            config=config,
            lobby=[None] * config.seats,
            send_timeout=self.settings.send_timeout_seconds,
        )
        self.registry.add(room)
        self.arm_idle(room)
        return room, token

    def find(self, token: str) -> RoomRuntime:
        room = self.registry.by_token_hash(token_hash(token))
        if room is None:
            raise AppError("ROOM_NOT_FOUND", 404)
        if room.closed:
            raise AppError("ROOM_CLOSED", 410)
        return room

    def room_of(self, conn: Connection) -> RoomRuntime:
        room = self._joined.get(conn)
        if room is None or room.closed:
            raise AppError("ROOM_NOT_FOUND", 404)
        return room

    # ------------------------------------------------------------ membership
    async def join(self, conn: Connection, user: User, token: str) -> RoomRuntime:
        room = self.find(token)
        if self._joined.get(conn) is not None:
            await self.leave(conn, user)
        async with room.lock:
            tabs = room.members.get(user.id)
            if tabs is None and len(room.members) >= self.settings.max_room_members:
                raise AppError("ROOM_FULL", 409)
            if tabs is not None and len(tabs) >= self.settings.max_tabs_per_member:
                raise AppError("RATE_LIMITED", 429)
            room.members.setdefault(user.id, set()).add(conn)
            room.names[user.id] = user.username
            self._joined[conn] = room
            if room.idle_task is not None:
                room.idle_task.cancel()
                room.idle_task = None
            await self.matches.on_reconnect(room, user.id)
            await room.broadcast()
            if room.extras is not None:  # the last chess review, for a late arrival
                await room.send_to(user.id, room.extras)
        return room

    async def leave(self, conn: Connection, user: User) -> None:
        room = self._joined.pop(conn, None)
        if room is None:
            return
        async with room.lock:
            conns = room.members.get(user.id, set())
            conns.discard(conn)
            if not conns:
                room.members.pop(user.id, None)
                if room.running_match() is None:
                    index = room.lobby_index_of(user.id)
                    if index is not None:
                        room.lobby[index] = None
                else:
                    self.matches.on_disconnect(room, user.id)
            if not room.members:
                self.arm_idle(room)
            await room.broadcast()

    # ----------------------------------------------------------------- seats
    async def take_seat(self, conn: Connection, user: User, seat: int) -> None:
        room = self.room_of(conn)
        async with room.lock:
            if room.running_match() is not None:
                raise AppError("MATCH_IN_PROGRESS", 409)
            if not 0 <= seat < len(room.lobby):
                raise AppError("VALIDATION_ERROR", 422)
            occupant = room.lobby[seat]
            if occupant is not None and occupant.user_id != user.id:
                raise AppError("SEAT_TAKEN", 409)
            current = room.lobby_index_of(user.id)
            if current is not None:
                room.lobby[current] = None
            room.lobby[seat] = SeatSlot(
                kind="user",
                name=user.username,
                holder=f"user:{user.id}",
                user_id=user.id,
                lobby_index=seat,
            )
            await room.broadcast()

    async def leave_seat(self, conn: Connection, user: User) -> None:
        room = self.room_of(conn)
        async with room.lock:
            if room.running_match() is not None:
                raise AppError("MATCH_IN_PROGRESS", 409)
            index = room.lobby_index_of(user.id)
            if index is not None:
                room.lobby[index] = None
            await room.broadcast()

    # ---------------------------------------------------------------- config
    async def update_config(self, conn: Connection, user: User, config: RoomConfig) -> None:
        room = self.room_of(conn)
        async with room.lock:
            if user.id != room.host_id:
                raise AppError("NOT_HOST", 403)
            if room.running_match() is not None:
                raise AppError("MATCH_IN_PROGRESS", 409)
            if config.game != room.config.game:
                raise AppError("VALIDATION_ERROR", 422)
            lobby = room.lobby[: config.seats]
            lobby += [None] * (config.seats - len(lobby))
            room.lobby = lobby
            room.config = config
            async with self.db.session() as session:
                await repo.update_room_config(session, room.id, config.model_dump(mode="json"))
                await session.commit()
            await room.broadcast()

    async def start_match(self, conn: Connection, user: User) -> None:
        room = self.room_of(conn)
        async with room.lock:
            await self.matches.start(room, user.id)

    async def submit(
        self,
        conn: Connection,
        user: User,
        match_id: uuid.UUID,
        version: int,
        action: dict[str, object],
    ) -> None:
        room = self.room_of(conn)
        async with room.lock:
            await self.matches.submit(room, user.id, match_id, version, dict(action))

    # ----------------------------------------------------------------- close
    async def pause(self, conn: Connection, user: User) -> None:
        room = self.room_of(conn)
        async with room.lock:
            await self.matches.pause(room, user.id)

    async def resume(self, conn: Connection, user: User) -> None:
        room = self.room_of(conn)
        async with room.lock:
            await self.matches.resume(room, user.id)

    async def close(self, conn: Connection, user: User) -> None:
        room = self.room_of(conn)
        if user.id != room.host_id:
            raise AppError("NOT_HOST", 403)
        await self._close(room)

    async def _close(self, room: RoomRuntime) -> None:
        async with room.lock:
            if room.closed:
                return
            await self.matches.abort(room)
            async with self.db.session() as session:
                await repo.close_room(session, room.id)
                await session.commit()
            room.closed = True
            room.cancel_tasks()
            await room.broadcast()
            self.registry.remove(room)
            for conn in [c for c, r in self._joined.items() if r is room]:
                self._joined.pop(conn, None)

    def arm_idle(self, room: RoomRuntime) -> None:
        if room.idle_task is not None:
            room.idle_task.cancel()
        room.idle_task = asyncio.create_task(self._idle_close(room))

    async def _idle_close(self, room: RoomRuntime) -> None:
        await asyncio.sleep(self.settings.room_idle_seconds)
        if not room.members:
            room.idle_task = None
            await self._close(room)
