"""Adversarial: WebSocket abuse gets the right close codes and envelope codes.

The basic cases (no cookie, foreign Origin, oversized, binary, unknown type, extra fields, seat 99,
negative version, burst) live in tests/integration/test_ws.py; these add what an attacker would
try next.
"""

from __future__ import annotations

import random
import string
import uuid

import pytest
from fastapi import FastAPI
from httpx_ws import WebSocketDisconnect, aconnect_ws

from tests.integration.test_ws import recv, ws_client_for

ALPHABET = string.ascii_letters + string.digits + "-_"


async def test_a_thousand_guessed_room_tokens_find_nothing(app: FastAPI) -> None:
    rng = random.Random(1)
    async with ws_client_for(app) as client:
        await client.post("/api/auth/guest")
        token = (
            await client.post("/api/rooms", json={"config": {"game": "blackjack", "seats": 2}})
        ).json()["token"]
        guesses = {"".join(rng.choice(ALPHABET) for _ in range(43)) for _ in range(1000)} - {token}
        codes: set[str] = set()
        batch = list(guesses)
        # 40 guesses per socket: within one connection's burst, so none is rate limited.
        for start in range(0, len(batch), 40):
            async with aconnect_ws("/ws", client) as ws:
                for guess in batch[start : start + 40]:
                    await ws.send_json({"type": "join_room", "token": guess})
                for _ in batch[start : start + 40]:
                    codes |= set((await recv(ws))["error"])
    assert codes == {"ROOM_NOT_FOUND"}


@pytest.mark.parametrize("cookie", ["forged-" + "x" * 36, ""], ids=["forged", "empty"])
async def test_a_forged_session_cookie_is_closed_with_4401(app: FastAPI, cookie: str) -> None:
    async with ws_client_for(app) as client:
        client.cookies.set("curinga_session", cookie)
        async with aconnect_ws("/ws", client) as ws:
            with pytest.raises(WebSocketDisconnect) as exc:
                await recv(ws)
        assert exc.value.code == 4401


async def test_a_signed_out_session_cannot_reconnect(app: FastAPI) -> None:
    async with ws_client_for(app) as client:
        await client.post("/api/auth/guest")
        old = client.cookies.get("curinga_session")
        await client.post("/api/auth/logout")
        client.cookies.set("curinga_session", old or "")
        async with aconnect_ws("/ws", client) as ws:
            with pytest.raises(WebSocketDisconnect) as exc:
                await recv(ws)
        assert exc.value.code == 4401


@pytest.mark.parametrize(
    "frame",
    [
        "[]",
        '"join_room"',
        "null",
        "42",
        '{"type": null}',
        '{"type": "intent", "match_id": "x", "expected_version": 0, "action": {"kind": "hit"}}',
        '{"type": "intent", "match_id": "'
        + str(uuid.uuid4())
        + '", "expected_version": 0, "action": {"a": 1, "b": 2, "c": 3, "d": 4, "e": 5}}',
    ],
    ids=["array", "string", "null", "number", "null type", "bad uuid", "action too big"],
)
async def test_shapes_that_are_not_messages_are_validation_errors(app: FastAPI, frame: str) -> None:
    async with ws_client_for(app) as client:
        await client.post("/api/auth/guest")
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_text(frame)
            assert set((await recv(ws))["error"]) == {"VALIDATION_ERROR"}


async def test_an_intent_outside_any_room_is_room_not_found(app: FastAPI) -> None:
    async with ws_client_for(app) as client:
        await client.post("/api/auth/guest")
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json(
                {
                    "type": "intent",
                    "match_id": str(uuid.uuid4()),
                    "expected_version": 0,
                    "action": {"kind": "hit"},
                }
            )
            assert set((await recv(ws))["error"]) == {"ROOM_NOT_FOUND"}
