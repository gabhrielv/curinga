"""The single WebSocket endpoint. Thin: authenticate, validate, dispatch to services."""

from __future__ import annotations

import contextlib
import json
import logging
import time
import traceback
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.errors import AppError, error_body
from app.core.messages import message_for, pick_locale
from app.core.origin import is_trusted_origin
from app.core.security import SESSION_COOKIE, token_hash
from app.db.models import User
from app.services.auth import AuthService
from app.services.rooms import RoomService
from app.services.runs import RunService
from app.services.sockets import SessionSockets
from app.ws.protocol import (
    MAX_MESSAGE_BYTES,
    CloseRoom,
    Intent,
    JoinRoom,
    JoinRun,
    LeaveRoom,
    LeaveSeat,
    PauseMatch,
    Ping,
    ResumeMatch,
    RunActionMsg,
    StartMatch,
    TakeSeat,
    UpdateConfig,
    client_message,
)

log = logging.getLogger("curinga.ws")
router = APIRouter()

CLOSE_UNAUTHENTICATED = 4401
CLOSE_FORBIDDEN = 4403
CLOSE_NORMAL = 1000


class TokenBucket:
    def __init__(self, rate: float = 20, burst: float = 40) -> None:
        self.rate, self.burst = rate, burst
        self.tokens, self.stamp = burst, time.monotonic()

    def take(self) -> bool:
        now = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (now - self.stamp) * self.rate)
        self.stamp = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


class SocketConnection:
    """Adapts a Starlette WebSocket to the services' Connection protocol."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket

    async def send_json(self, data: Any) -> None:
        await self.websocket.send_json(data)

    async def close(self, code: int) -> None:
        with contextlib.suppress(RuntimeError):  # already closed
            await self.websocket.close(code=code)


async def _authenticate(websocket: WebSocket) -> User | None:
    async with websocket.app.state.db.session() as session:
        auth = AuthService(session, websocket.app.state.settings)
        return await auth.authenticate(websocket.cookies.get(SESSION_COOKIE))


@router.websocket("/ws")
async def ws_endpoint(websocket: WebSocket) -> None:
    # Accept first, then close with the real code: a close before the accept reaches a browser
    # as a bare 1006, the same as a server that is down, and the client could not tell them apart.
    await websocket.accept()
    settings = websocket.app.state.settings
    if not is_trusted_origin(websocket.headers.get("origin"), settings.allowed_origins):
        await websocket.close(code=CLOSE_FORBIDDEN)
        return
    user = await _authenticate(websocket)
    if user is None:
        await websocket.close(code=CLOSE_UNAUTHENTICATED)
        return
    rooms: RoomService = websocket.app.state.rooms
    runs: RunService = websocket.app.state.runs
    sockets: SessionSockets = websocket.app.state.sockets
    session_key = token_hash(websocket.cookies.get(SESSION_COOKIE, ""))
    conn = SocketConnection(websocket)
    sockets.add(session_key, conn)
    bucket = TokenBucket()
    locale = pick_locale(websocket.headers.get("accept-language"), user.locale)

    async def send_error(code: str, message: str | None = None) -> None:
        await websocket.send_json(
            {"type": "error", **error_body(code, message or message_for(code, locale))}
        )

    try:
        while True:
            frame = await websocket.receive()
            if frame["type"] == "websocket.disconnect":
                break
            if not bucket.take():
                await send_error("RATE_LIMITED")
                continue
            raw = frame.get("text")
            if raw is None or len(raw.encode()) > MAX_MESSAGE_BYTES:  # binary or oversized
                await send_error("VALIDATION_ERROR")
                continue
            try:
                message = client_message.validate_python(json.loads(raw))
            except (ValueError, RecursionError, ValidationError):
                await send_error("VALIDATION_ERROR")
                continue
            try:
                await _dispatch(rooms, runs, conn, user, message)
            except AppError as exc:
                await send_error(exc.code, exc.message)
            except WebSocketDisconnect:
                raise
            except Exception as exc:
                # A bug or a database failure: the player gets the envelope and keeps the socket.
                # The log says what failed and where, never the error's text (a database error
                # carries the SQL and its parameters) nor the payload.
                log.error(
                    "unexpected %s handling %s\n%s",
                    type(exc).__name__,
                    type(message).__name__,
                    "".join(traceback.format_tb(exc.__traceback__)),
                )
                await send_error("INTERNAL_ERROR")
    except (WebSocketDisconnect, RuntimeError):  # the peer left, or we closed it (sign-out)
        pass
    finally:
        sockets.remove(session_key, conn)
        try:
            await rooms.leave(conn, user)
        finally:
            await runs.leave(conn)


async def _dispatch(
    rooms: RoomService, runs: RunService, conn: SocketConnection, user: User, message: object
) -> None:
    """A socket is at one table at a time: a room, or the account's run."""
    match message:
        case JoinRoom(token=token):
            await rooms.join(conn, user, token)
            await runs.leave(conn)
        case JoinRun():
            await runs.join(conn, user)
            await rooms.leave(conn, user)
        case RunActionMsg(expected_version=version, action=action):
            await runs.act(runs.run_of(conn), action, version)
        case LeaveRoom():
            await rooms.leave(conn, user)
        case TakeSeat(seat=seat):
            await rooms.take_seat(conn, user, seat)
        case LeaveSeat():
            await rooms.leave_seat(conn, user)
        case UpdateConfig(config=config):
            await rooms.update_config(conn, user, config)
        case StartMatch():
            await rooms.start_match(conn, user)
        case Intent(match_id=match_id, expected_version=version, action=action) if runs.has(conn):
            await runs.submit(conn, user, match_id, version, action)
        case Intent(match_id=match_id, expected_version=version, action=action):
            await rooms.submit(conn, user, match_id, version, action)
        case PauseMatch():
            await rooms.pause(conn, user)
        case ResumeMatch():
            await rooms.resume(conn, user)
        case CloseRoom():
            await rooms.close(conn, user)
        case Ping():
            await conn.send_json({"type": "pong"})
