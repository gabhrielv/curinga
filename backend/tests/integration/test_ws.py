from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession, WebSocketDisconnect, aconnect_ws
from httpx_ws.transport import ASGIWebSocketTransport
from sqlalchemy.exc import DBAPIError

from tests.conftest import ORIGIN


async def recv(ws: AsyncWebSocketSession) -> Any:
    """Every receive is bounded, so a missing reply fails the test instead of hanging it."""
    return await asyncio.wait_for(ws.receive_json(), timeout=5)


def ws_client_for(app: FastAPI) -> AsyncClient:
    """Opened inside each test: the WS transport must start and stop in the same task."""
    return AsyncClient(
        transport=ASGIWebSocketTransport(app=app),
        base_url="https://testserver",
        headers={"Origin": ORIGIN},
    )


async def handshake(app: FastAPI, headers: list[tuple[bytes, bytes]]) -> list[dict[str, Any]]:
    """Drives one raw ASGI WebSocket handshake and returns what the server sent."""
    scope = {
        "type": "websocket",
        "asgi": {"version": "3.0"},
        "scheme": "wss",
        "path": "/ws",
        "raw_path": b"/ws",
        "query_string": b"",
        "root_path": "",
        "headers": [(b"host", b"testserver"), *headers],
        "client": ("127.0.0.1", 50000),
        "server": ("testserver", 443),
        "subprotocols": [],
    }
    sent: list[dict[str, Any]] = []
    connected = False

    async def receive() -> dict[str, Any]:
        nonlocal connected
        if not connected:
            connected = True
            return {"type": "websocket.connect"}
        await asyncio.sleep(3600)
        return {"type": "websocket.disconnect", "code": 1000}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    await asyncio.wait_for(app(scope, receive, send), timeout=5)
    return sent


async def test_without_a_session_the_socket_is_accepted_then_closed_with_4401(app: FastAPI) -> None:
    """Closing before accept reaches a browser as a bare 1006; it could not tell a lost session
    from a server that is down. Accept first, then close with the real code."""
    sent = await handshake(app, [(b"origin", ORIGIN.encode())])
    assert [m["type"] for m in sent] == ["websocket.accept", "websocket.close"]
    assert sent[1]["code"] == 4401


async def test_a_foreign_origin_is_accepted_then_closed_with_4403(app: FastAPI) -> None:
    sent = await handshake(app, [(b"origin", b"https://evil.example")])
    assert [m["type"] for m in sent] == ["websocket.accept", "websocket.close"]
    assert sent[1]["code"] == 4403


async def test_ws_requires_session_cookie(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        async with aconnect_ws("/ws", ws_client) as ws:
            with pytest.raises(WebSocketDisconnect) as exc:
                await recv(ws)
        assert exc.value.code == 4401


async def test_ws_rejects_foreign_origin(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        await ws_client.post("/api/auth/guest")
        async with aconnect_ws("/ws", ws_client, headers={"Origin": "https://evil.example"}) as ws:
            with pytest.raises(WebSocketDisconnect) as exc:
                await recv(ws)
        assert exc.value.code == 4403


async def _create_room(client: AsyncClient, seats: int = 2) -> str:
    await client.post("/api/auth/guest")
    created = await client.post(
        "/api/rooms", json={"config": {"game": "blackjack", "seats": seats}}
    )
    assert created.status_code == 201, created.text
    token: str = created.json()["token"]
    return token


async def _error_code(ws: AsyncWebSocketSession) -> str:
    message = await recv(ws)
    assert message["type"] == "error", message
    (code,) = message["error"]
    return str(code)


async def test_ws_join_room_and_errors(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        token = await _create_room(ws_client)
        async with aconnect_ws("/ws", ws_client) as ws:
            await ws.send_text("not json")
            assert await _error_code(ws) == "VALIDATION_ERROR"
            await ws.send_json({"type": "join_room", "token": token})
            state = await recv(ws)
            assert state["type"] == "room_state" and state["room"]["game"] == "blackjack"
            await ws.send_json({"type": "join_room", "token": "x" * 43})
            assert await _error_code(ws) == "ROOM_NOT_FOUND"
            await ws.send_json({"type": "ping"})
            assert (await recv(ws)) == {"type": "pong"}


@pytest.mark.parametrize(
    "frame",
    [
        b"\x00\x01binary",
        "[" * 2000 + "]" * 2000,  # under the size cap, deeper than the JSON parser recurses
        "x" * 5000,  # over the 4 KB cap
        '{"type": "teleport"}',
        '{"type": "ping", "extra": 1}',
        '{"type": "take_seat", "seat": 99}',
        '{"type": "intent", "match_id": "00000000-0000-0000-0000-000000000000",'
        ' "expected_version": -1, "action": {"kind": "hit"}}',
    ],
    ids=[
        "binary",
        "deep json",
        "oversized",
        "unknown type",
        "extra field",
        "seat 99",
        "version -1",
    ],
)
async def test_malformed_frames_are_validation_errors_and_the_socket_stays_open(
    app: FastAPI, frame: str | bytes
) -> None:
    async with ws_client_for(app) as ws_client:
        await ws_client.post("/api/auth/guest")
        async with aconnect_ws("/ws", ws_client) as ws:
            if isinstance(frame, bytes):
                await ws.send_bytes(frame)
            else:
                await ws.send_text(frame)
            assert await _error_code(ws) == "VALIDATION_ERROR"
            await ws.send_json({"type": "ping"})
            assert (await recv(ws)) == {"type": "pong"}


async def test_a_burst_of_messages_is_rate_limited(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        await ws_client.post("/api/auth/guest")
        async with aconnect_ws("/ws", ws_client) as ws:
            for _ in range(100):
                await ws.send_json({"type": "ping"})
            replies = [await recv(ws) for _ in range(100)]
    codes = [next(iter(r["error"])) for r in replies if r["type"] == "error"]
    assert codes and set(codes) == {"RATE_LIMITED"}
    assert sum(r == {"type": "pong"} for r in replies) >= 40


async def test_signing_out_closes_that_session_s_sockets(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        await ws_client.post("/api/auth/guest")
        async with aconnect_ws("/ws", ws_client) as ws:
            await ws.send_json({"type": "ping"})
            assert (await recv(ws)) == {"type": "pong"}
            assert (await ws_client.post("/api/auth/logout")).status_code == 204
            with pytest.raises(WebSocketDisconnect) as exc:
                await recv(ws)
            assert exc.value.code == 4401


async def test_a_full_turn_over_the_socket(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        token = await _create_room(ws_client)
        async with aconnect_ws("/ws", ws_client) as ws:
            await ws.send_json({"type": "join_room", "token": token})
            assert (await recv(ws))["type"] == "room_state"
            await ws.send_json({"type": "take_seat", "seat": 0})
            assert (await recv(ws))["type"] == "room_state"
            await ws.send_json({"type": "start_match"})
            view: dict[str, Any] = {}
            while view.get("type") != "match_view":
                view = await recv(ws)
            assert view["seat"] == 0 and view["view"]["phase"] == "betting"
            await ws.send_json(
                {
                    "type": "intent",
                    "match_id": view["match_id"],
                    "expected_version": view["version"],
                    "action": {"kind": "bet", "amount": 10},
                }
            )
            later = view
            while later.get("type") != "match_view" or later["version"] == view["version"]:
                later = await recv(ws)
            assert later["version"] > view["version"]
        rooms = app.state.rooms
        for room in rooms.registry.all():
            room.cancel_tasks()


async def test_pausing_and_resuming_over_the_socket(app: FastAPI) -> None:
    async with ws_client_for(app) as ws_client:
        token = await _create_room(ws_client)
        async with aconnect_ws("/ws", ws_client) as ws:
            await ws.send_json({"type": "join_room", "token": token})
            await ws.send_json({"type": "take_seat", "seat": 0})
            await ws.send_json({"type": "start_match"})
            state: dict[str, Any] = {}
            while state.get("type") != "room_state" or state["room"]["match"] is None:
                state = await recv(ws)
            await ws.send_json({"type": "pause_match"})
            while state.get("type") != "room_state" or state["room"]["paused"] is None:
                state = await recv(ws)
            assert state["room"]["paused"]["resume_in"] is None  # alone against bots
            await ws.send_json({"type": "resume_match"})
            while state.get("type") != "room_state" or state["room"]["paused"] is not None:
                state = await recv(ws)
        for room in app.state.rooms.registry.all():
            room.cancel_tasks()


async def test_an_unexpected_error_in_an_intent_answers_internal_error_and_keeps_the_socket(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """A failure the services do not expect (here the database refusing the insert) answers the
    error envelope instead of dropping the socket, and the log never holds the SQL parameters
    or the payload."""

    async def failing_submit(*args: Any, **kwargs: Any) -> None:
        raise DBAPIError(
            "INSERT INTO match_actions (action) VALUES ($1)",
            {"action": "SECRET-PARAMETER"},
            Exception("SECRET-CAUSE"),
        )

    monkeypatch.setattr(app.state.rooms, "submit", failing_submit)
    caplog.set_level(logging.DEBUG)
    async with ws_client_for(app) as ws_client:
        await ws_client.post("/api/auth/guest")
        async with aconnect_ws("/ws", ws_client) as ws:
            await ws.send_json(
                {
                    "type": "intent",
                    "match_id": str(uuid.uuid4()),
                    "expected_version": 0,
                    "action": {"kind": "fold", "card": "SECRET-PAYLOAD"},
                }
            )
            assert await _error_code(ws) == "INTERNAL_ERROR"
            await ws.send_json({"type": "ping"})
            assert (await recv(ws)) == {"type": "pong"}
    logged = "\n".join(logging.Formatter().format(record) for record in caplog.records)
    assert "DBAPIError" in logged  # the log says what failed...
    assert "SECRET" not in logged  # ...but not with what
