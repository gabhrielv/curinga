"""Adversarial: a client cannot win its run by hand, play somebody else's, or read what is ahead."""

from __future__ import annotations

import json
import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession, aconnect_ws
from sqlalchemy import select

from app.db.models import Run
from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.events import EVENTS
from app.engine.run.state import RunState, from_json
from tests.integration.run_service_helpers import begin_with, seed_with
from tests.integration.test_ws import recv, ws_client_for

BODY = {"creditor": "casa"}


async def begin(client: AsyncClient) -> str:
    await client.post("/api/auth/guest")
    r = await client.post("/api/runs", json=BODY)
    assert r.status_code == 201, r.text
    run_id: str = r.json()["id"]
    return run_id


async def state_of(app: FastAPI, run_id: str) -> RunState:
    async with app.state.db.session() as session:
        row = await session.execute(select(Run).where(Run.id == uuid.UUID(run_id)))
        return from_json(row.scalar_one().state)


async def ask(ws: AsyncWebSocketSession, version: int, action: Mapping[str, Any]) -> Any:
    await ws.send_json({"type": "run_action", "expected_version": version, "action": dict(action)})
    return await recv(ws)


async def refused(ws: AsyncWebSocketSession, version: int, action: Mapping[str, Any]) -> str:
    message = await ask(ws, version, action)
    assert message["type"] == "error", message
    (code,) = message["error"]
    return str(code)


@pytest.fixture
def chess_first(monkeypatch: pytest.MonkeyPatch) -> bytes:
    return begin_with(monkeypatch, seed_with("chess", first=True))


async def to_the_fight(ws: AsyncWebSocketSession) -> dict[str, Any]:
    """Blessed, and into the first floor's chess: the fight as I see it."""
    view = (await ask(ws, 0, {"kind": "bless", "index": 1}))["run"]["view"]
    stop = next(s for s in view["map"] if s["floor"] == 1 and s["game"] == "chess")
    assert (await ask(ws, 1, {"kind": "go", "stop": stop["id"]}))["type"] == "run_view"
    fight: dict[str, Any] = await recv(ws)
    assert fight["type"] == "match_view"
    return fight


async def test_a_client_cannot_send_fight_over(app: FastAPI, chess_first: bytes) -> None:
    win = {"result": "win", "debt": 0, "limit": 50_000, "asked": 0, "steps": 10}
    async with ws_client_for(app) as client:
        run_id = await begin(client)
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json({"type": "join_run"})
            assert (await recv(ws))["type"] == "run_view"
            fight = await to_the_fight(ws)
            for action in (
                {"kind": "fight_over", "report": win},
                {"kind": "fight_void"},
                {"kind": "accept", "report": win},
                {"kind": "abandon"},
                {"kind": "leave"},
            ):
                assert await refused(ws, 2, action) == "ILLEGAL_ACTION"
            await ws.send_json(
                {
                    "type": "intent",
                    "match_id": fight["match_id"],
                    "expected_version": 0,
                    "action": {"kind": "forfeit", "seat": 1},
                }
            )
            assert set((await recv(ws))["error"]) == {"ILLEGAL_ACTION"}
        after = await state_of(app, run_id)
    assert after.phase.value == "fight" and after.debt == 0


async def test_a_client_cannot_play_a_fight_that_is_not_its_own(
    app: FastAPI, chess_first: bytes
) -> None:
    async with ws_client_for(app) as mine, ws_client_for(app) as theirs:
        run_id = await begin(mine)
        async with aconnect_ws("/ws", mine) as ws:
            await ws.send_json({"type": "join_run"})
            await recv(ws)
            fight = await to_the_fight(ws)
        move = {
            "type": "intent",
            "match_id": fight["match_id"],
            "expected_version": 0,
            "action": {"kind": "resign"},
        }
        await theirs.post("/api/auth/guest")
        async with aconnect_ws("/ws", theirs) as ws:
            await ws.send_json(move)  # at no table
            assert set((await recv(ws))["error"]) == {"ROOM_NOT_FOUND"}
            await ws.send_json({"type": "join_run"})
            assert set((await recv(ws))["error"]) == {"RUN_NOT_FOUND"}
            assert await refused(ws, 0, {"kind": "bless", "index": 1}) == "RUN_NOT_FOUND"
        await theirs.post("/api/runs", json=BODY)
        async with aconnect_ws("/ws", theirs) as ws:  # at their own
            await ws.send_json({"type": "join_run"})
            await recv(ws)
            await to_the_fight(ws)
            await ws.send_json(move)
            assert set((await recv(ws))["error"]) == {"MATCH_NOT_FOUND"}
        assert (await state_of(app, run_id)).phase.value == "fight"


def strings(data: Any) -> set[str]:
    """Every text in a message, keys and values."""
    if isinstance(data, Mapping):
        return {str(k) for k in data} | {s for v in data.values() for s in strings(v)}
    if isinstance(data, list):
        return {s for v in data for s in strings(v)}
    return {data} if isinstance(data, str) else set()


async def test_no_message_carries_an_event_name_a_shop_ahead_an_offer_or_a_foes_card(
    app: FastAPI, chess_first: bytes
) -> None:
    async with ws_client_for(app) as client:
        run_id = await begin(client)
        said: list[Any] = []
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json({"type": "join_run"})
            said.append(await recv(ws))
            view = (await ask(ws, 0, {"kind": "bless", "index": 1}))["run"]["view"]
            stop = next(s for s in view["map"] if s["floor"] == 1 and s["game"] == "chess")
            said += [await ask(ws, 1, {"kind": "go", "stop": stop["id"]}), await recv(ws)]
        state = await state_of(app, run_id)
    names = set().union(*(strings(message) for message in said))
    assert not names & set(EVENTS)
    assert not names & {boss for boss in BOSSES if boss != state.bosses[0]}
    assert not names & (set(BENEFITS) | set(PRICES))  # nothing is on offer yet
    assert not names & {"seed", "streams", "stock", "foe_hand", "report"}
    text = json.dumps(said)
    assert chess_first.hex() not in text
    assert not any(stream.key.hex() in text for stream in state.streams.values())
    events = [s for message in said[:2] for s in message["run"]["view"]["map"]]
    assert all(s.get("event") is None for s in events)


@pytest.mark.parametrize(
    "message",
    [
        {"type": "join_run", "user_id": str(uuid.uuid4())},
        {"type": "run_action", "action": {"kind": "leave"}},
        {"type": "run_action", "expected_version": -1, "action": {"kind": "leave"}},
        {"type": "run_action", "expected_version": 0, "action": []},
        {"type": "run_action", "expected_version": 0, "action": {str(n): n for n in range(9)}},
        {"type": "run_action", "expected_version": 0, "action": {}, "run_id": "x"},
        {"type": "run_action", "expected_version": 0, "action": {"kind": "x" * 5000}},
    ],
    ids=["who", "no version", "negative", "a list", "too many", "extra", "oversized"],
)
async def test_unknown_or_oversized_fields_are_refused_with_the_envelope(
    app: FastAPI, message: dict[str, Any]
) -> None:
    async with ws_client_for(app) as client:
        await begin(client)
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json({"type": "join_run"})
            await recv(ws)
            await ws.send_json(message)
            answer = await recv(ws)
            assert answer["type"] == "error" and set(answer["error"]) == {"VALIDATION_ERROR"}


@pytest.mark.parametrize(
    "action",
    [
        {},
        {"kind": None},
        {"kind": ["bless"]},
        {"kind": "bless", "index": True},
        {"kind": "bless", "index": "1"},
        {"kind": "bless", "index": 10**30},
        {"kind": "bless", "index": -1},
        {"kind": "go", "stop": "../boss"},
        {"kind": "pay", "amount": -1000},
        {"kind": "pay", "amount": 1.5},
        {"kind": "bless", "index": 1, "style": "guarantor"},
    ],
    ids=lambda action: json.dumps(action)[:40],
)
async def test_strange_actions_change_nothing(app: FastAPI, action: dict[str, Any]) -> None:
    async with ws_client_for(app) as client:
        run_id = await begin(client)
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json({"type": "join_run"})
            before = await recv(ws)
            assert await refused(ws, 0, action) == "ILLEGAL_ACTION"
            await ws.send_json({"type": "join_run"})
            assert await recv(ws) == before
        assert (await state_of(app, run_id)).fichas == 5000


async def test_a_socket_is_at_one_table_at_a_time(app: FastAPI) -> None:
    async with ws_client_for(app) as client:
        await begin(client)
        room = await client.post("/api/rooms", json={"config": {"game": "blackjack", "seats": 2}})
        async with aconnect_ws("/ws", client) as ws:
            await ws.send_json({"type": "join_run"})
            assert (await recv(ws))["type"] == "run_view"
            await ws.send_json({"type": "join_room", "token": room.json()["token"]})
            assert (await recv(ws))["type"] == "room_state"
            assert await refused(ws, 0, {"kind": "bless", "index": 1}) == "RUN_NOT_FOUND"
            assert app.state.runs.registry.all() == []
            await ws.send_json({"type": "join_run"})
            assert (await recv(ws))["type"] == "run_view"
            await ws.send_json({"type": "take_seat", "seat": 0})
            assert set((await recv(ws))["error"]) == {"ROOM_NOT_FOUND"}
