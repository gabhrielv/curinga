"""The server in one object, for one player: requests and messages in, answers and messages out.
As thin as ``app/api`` and ``app/ws``: it reads, calls a service and translates errors. What it
adds is that nothing goes on while nobody is there to play it: a room without its player leaves
the memory, as a run does, and comes back from where it was stored."""

from __future__ import annotations

import asyncio
import json
import logging
import traceback
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import parse_qs, urlsplit

from app.core.app_error import AppError, error_body
from app.core.messages import message_for
from app.engine.catalog import CATALOG
from app.local.config import LocalSettings
from app.local.protocol import (
    read_message,
    read_new_room,
    read_new_run,
    read_profile,
    refuse,
)
from app.local.store import LocalPlayer, MemoryStore, Save
from app.services.analysis import AnalysisService
from app.services.bots import BotRunner
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.rooms import RoomService
from app.services.runs import RunService, RunSummary
from app.services.runtime import RoomRegistry
from app.services.settings import ServiceSettings
from app.services.stockfish import StockfishLike

log = logging.getLogger("curinga.local")

Send = Callable[[int, str], None]


def _text(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


class LocalConnection:
    """One table of the page, as the services' ``Connection``."""

    def __init__(self, number: int, send: Send) -> None:
        self.number = number
        self.send = send
        self.in_order = asyncio.Lock()  # one message at a time, as they came

    async def send_json(self, data: Any) -> None:
        self.send(self.number, _text(data))


class LocalGame:
    def __init__(
        self,
        saved: str | None,
        save: Save,
        send: Send,
        stockfish: StockfishLike | None = None,
        settings: ServiceSettings | None = None,
        locale: str = "pt-BR",
    ) -> None:
        """``saved``: what ``save`` was last given; a new game begins in ``locale``. Raises
        ``NewerSaveError`` for a save of a newer game than this one."""
        settings = settings or LocalSettings()
        self.send = send
        self.store = MemoryStore(saved, save, locale)
        self.bots = BotRunner(0, stockfish)
        self.analysis = AnalysisService(self.store, settings, self.bots)
        self.matches = MatchService(self.store, settings, self.bots, self.analysis)
        self.rooms = RoomService(self.store, settings, RoomRegistry(), self.matches)
        self.runs = RunService(self.store, settings, self.matches)
        self._connections: dict[int, LocalConnection] = {}
        self._door = asyncio.Lock()  # who comes in and who goes out of the room, one at a time

    @property
    def me(self) -> LocalPlayer:
        return self.store.player

    async def start(self) -> None:
        self.analysis.start()

    async def stop(self) -> None:
        await self.analysis.stop()
        for host in (*self.rooms.registry.all(), *self.runs.registry.all()):
            host.cancel_tasks()
        await self.bots.close()

    # -------------------------------------------------------------- requests
    async def request(self, method: str, path: str, body: str | None) -> tuple[int, str]:
        """The API's answer: its status and its body, empty when there is none."""
        try:
            status, answer = await self._answer(method, path, body)
        except AppError as exc:
            return exc.status, self._error(exc.code, exc.message)
        except Exception as exc:
            self._log_unexpected(exc, f"{method} {path}")
            return 500, self._error("INTERNAL_ERROR")
        return status, "" if status == 204 else _text(answer)

    async def _answer(self, method: str, path: str, body: str | None) -> tuple[int, Any]:
        url = urlsplit(path)
        match method, url.path.removeprefix("/api/").split("/"):
            case "GET", ["me"]:
                return 200, self._profile()
            case "PATCH", ["me"]:
                await self.store.update_player(*read_profile(body))
                return 200, self._profile()
            case "GET", ["events"]:
                return 200, self._events(parse_qs(url.query))
            case "POST", ["rooms"]:
                return 201, await self._new_room(body)
            case "GET", ["rooms", token]:
                return 200, await self._room(token)
            case "GET", ["runs", "current"]:
                run = await self.runs.current(self.me)
                return 200, None if run is None else self._run(run)
            case "POST", ["runs"]:
                return 201, self._run(await self.runs.begin(self.me, **read_new_run(body)))
            case "POST", ["runs", "current", "abandon"]:
                await self.runs.abandon(self.me)
                return 204, None
            case "GET", ["runs", "progress"]:
                progress = await self.runs.progress(self.me)
                return 200, {
                    "ascension": progress.ascension,
                    "infinite": progress.infinite,
                    "titles": list(progress.titles),
                    "bosses": progress.bosses,
                }
        raise AppError("NOT_FOUND", 404)

    def _profile(self) -> dict[str, Any]:
        return {
            "id": str(self.me.id),
            "username": self.me.username,
            "is_guest": False,
            "locale": self.me.locale,
            "settings": self.me.settings,
        }

    @staticmethod
    def _events(query: dict[str, list[str]]) -> list[dict[str, Any]]:
        if "game" not in query:
            return [card.metadata() for card in CATALOG.all()]
        game = query["game"][-1]
        if game not in ("blackjack", "poker", "chess"):
            raise refuse()
        return [card.metadata() for card in CATALOG.for_game(game)]

    @staticmethod
    def _run(run: RunSummary) -> dict[str, Any]:
        return {
            "id": str(run.id),
            "creditor": run.creditor,
            "ascension": run.ascension,
            "infinite": run.infinite,
            "act": run.act,
            "floor": run.floor,
            "debt": run.debt,
            "limit": run.limit,
            "commit": run.commit,
        }

    # ------------------------------------------------------------------ rooms
    @asynccontextmanager
    async def _awake(self) -> AsyncIterator[None]:
        """The room, in memory for as long as somebody is in it."""
        async with self._door:
            if not self.rooms.registry.all():
                await recover(self.rooms, self.matches)
            try:
                yield
            finally:
                self._sleep()

    def _sleep(self) -> None:
        for room in self.rooms.registry.all():
            if not room.members:
                room.cancel_tasks()
                self.rooms.registry.remove(room)

    async def _new_room(self, body: str | None) -> dict[str, Any]:
        config = read_new_room(body)
        async with self._awake():
            for old in self.rooms.registry.all():  # one table at a time
                await self.rooms.shut(old)
            room, token = await self.rooms.create(self.me, config)
        return {"room_id": str(room.id), "token": token, "url": f"/r/{token}"}

    async def _room(self, token: str) -> dict[str, Any]:
        async with self._awake():
            room = self.rooms.find(token)
            return {
                "room_id": str(room.id),
                "game": room.config.game,
                "host_name": room.host_name,
                "seats_total": len(room.lobby),
                "seats_taken": sum(1 for slot in room.lobby if slot is not None),
                "match_in_progress": room.running_match() is not None,
            }

    # --------------------------------------------------------------- messages
    async def open(self, conn: int) -> None:
        self._connections[conn] = LocalConnection(conn, self.send)

    async def receive(self, conn: int, text: str) -> None:
        connection = self._connections.get(conn)
        if connection is None:  # it closed while this was on its way
            return
        async with connection.in_order:
            try:
                kind, fields = read_message(text)
                await self._dispatch(connection, kind, fields)
            except AppError as exc:
                await self._tell_error(connection, exc.code, exc.message)
            except Exception as exc:
                self._log_unexpected(exc, "a message")
                await self._tell_error(connection, "INTERNAL_ERROR")

    async def close(self, conn: int) -> None:
        connection = self._connections.pop(conn, None)
        if connection is None:
            return
        async with connection.in_order:
            await self._leave_room(connection)
            await self.runs.leave(connection)

    async def _dispatch(self, conn: LocalConnection, kind: str, fields: dict[str, Any]) -> None:
        """A connection is at one table at a time: a room, or the run."""
        match kind:
            case "join_room":
                async with self._awake():
                    await self.rooms.join(conn, self.me, fields["token"])
                await self.runs.leave(conn)
            case "join_run":
                await self.runs.join(conn, self.me)
                await self._leave_room(conn)
            case "leave_room":
                await self._leave_room(conn)
            case "run_action":
                await self.runs.act(
                    self.runs.run_of(conn), fields["action"], fields["expected_version"]
                )
            case "intent":
                table = self.runs if self.runs.has(conn) else self.rooms
                await table.submit(
                    conn, self.me, fields["match_id"], fields["expected_version"], fields["action"]
                )
            case "take_seat":
                await self.rooms.take_seat(conn, self.me, fields["seat"])
            case "leave_seat":
                await self.rooms.leave_seat(conn, self.me)
            case "update_config":
                await self.rooms.update_config(conn, self.me, fields["config"])
            case "start_match":
                await self.rooms.start_match(conn, self.me)
            case "pause_match":
                await self.rooms.pause(conn, self.me)
            case "resume_match":
                await self.rooms.resume(conn, self.me)
            case "close_room":
                await self.rooms.close(conn, self.me)
            case "ping":
                await conn.send_json({"type": "pong"})

    async def _leave_room(self, conn: LocalConnection) -> None:
        async with self._door:
            await self.rooms.leave(conn, self.me)
            self._sleep()

    # ----------------------------------------------------------------- errors
    def _error(self, code: str, message: str | None = None) -> str:
        return _text(error_body(code, message or message_for(code, self.me.locale)))

    async def _tell_error(
        self, conn: LocalConnection, code: str, message: str | None = None
    ) -> None:
        said = error_body(code, message or message_for(code, self.me.locale))
        await conn.send_json({"type": "error", **said})

    @staticmethod
    def _log_unexpected(exc: Exception, doing: str) -> None:
        where = "".join(traceback.format_tb(exc.__traceback__))
        log.error("unexpected %s in %s\n%s", type(exc).__name__, doing, where)
