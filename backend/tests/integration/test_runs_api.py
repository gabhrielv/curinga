"""The solo run over REST (F4 plan, Task 12): what the hub needs, and nothing hidden."""

from __future__ import annotations

import json
import uuid

from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select

from app.db.models import Run
from app.engine.run.bosses import BOSSES
from app.engine.run.events import EVENTS
from app.engine.run.state import from_json
from tests.conftest import MakeApp, MakeClient

BODY = {"creditor": "casa", "ascension": 0, "infinite": 0}


async def guest(client: AsyncClient) -> uuid.UUID:
    r = await client.post("/api/auth/guest")
    assert r.status_code == 201
    return uuid.UUID(r.json()["id"])


async def test_begin_find_and_abandon(client: AsyncClient) -> None:
    await guest(client)
    nothing = await client.get("/api/runs/current")
    assert nothing.status_code == 200 and nothing.json() is None
    begun = await client.post("/api/runs", json=BODY)
    assert begun.status_code == 201
    run = begun.json()
    assert set(run) == {
        "id",
        "creditor",
        "ascension",
        "infinite",
        "act",
        "floor",
        "debt",
        "limit",
        "commit",
    }
    assert (await client.get("/api/runs/current")).json() == run
    assert (await client.post("/api/runs/current/abandon")).status_code == 204
    assert (await client.get("/api/runs/current")).json() is None


async def test_a_second_run_is_refused_with_the_envelope(client: AsyncClient) -> None:
    await guest(client)
    assert (await client.post("/api/runs", json=BODY)).status_code == 201
    r = await client.post("/api/runs", json=BODY)
    assert r.status_code == 409 and "RUN_ACTIVE" in r.json()["error"]


async def test_a_locked_level_is_refused(client: AsyncClient) -> None:
    await guest(client)
    r = await client.post("/api/runs", json={**BODY, "ascension": 1})
    assert r.status_code == 403 and "ASCENSION_LOCKED" in r.json()["error"]
    progress = await client.get("/api/runs/progress")
    assert progress.json() == {"ascension": 0, "infinite": 0, "titles": [], "bosses": {}}


async def test_wrong_bodies_are_refused(client: AsyncClient) -> None:
    await guest(client)
    wrong = (
        {**BODY, "creditor": "nobody"},
        {**BODY, "ascension": -1},
        {**BODY, "ascension": 11},
        {**BODY, "infinite": 10**9},
        {**BODY, "seed": "00" * 16},
        {"creditor": "casa"} | {"ascension": "0"},
    )
    for body in wrong:
        r = await client.post("/api/runs", json=body)
        assert r.status_code == 422, body
        assert "VALIDATION_ERROR" in r.json()["error"]
    assert (await client.get("/api/runs/current")).json() is None


async def test_nobody_without_an_account_has_a_run(client: AsyncClient) -> None:
    for method, path in (
        ("GET", "/api/runs/current"),
        ("POST", "/api/runs"),
        ("POST", "/api/runs/current/abandon"),
        ("GET", "/api/runs/progress"),
    ):
        r = await client.request(method, path, json=BODY if path == "/api/runs" else None)
        assert r.status_code == 401, path


async def test_writes_need_a_trusted_origin(client: AsyncClient) -> None:
    await guest(client)
    elsewhere = {"Origin": "https://elsewhere.example"}
    for path in ("/api/runs", "/api/runs/current/abandon"):
        r = await client.post(path, json=BODY, headers=elsewhere)
        assert r.status_code == 403, path


async def test_another_account_gets_404(client: AsyncClient, make_client: MakeClient) -> None:
    await guest(client)
    mine = (await client.post("/api/runs", json=BODY)).json()
    other = await make_client()
    await guest(other)
    assert (await other.get("/api/runs/current")).json() is None
    r = await other.post("/api/runs/current/abandon")
    assert r.status_code == 404 and "RUN_NOT_FOUND" in r.json()["error"]
    assert (await client.get("/api/runs/current")).json() == mine


async def test_the_seed_and_hidden_things_never_leave_an_active_run(
    app: FastAPI, client: AsyncClient
) -> None:
    user = await guest(client)
    bodies = [(await client.post("/api/runs", json=BODY)).json()]
    for path in ("/api/runs/current", "/api/runs/progress", "/api/me"):
        bodies.append((await client.get(path)).json())
    said = json.dumps(bodies)
    async with app.state.db.session() as session:
        row = (await session.execute(select(Run).where(Run.user_id == user))).scalar_one()
    state = from_json(row.state)
    assert row.seed.hex() not in said
    assert not any(stream.key.hex() in said for stream in state.streams.values())
    assert not any(f'"{name}"' in said for name in (*BOSSES, *EVENTS))


async def test_beginning_runs_has_the_limit_of_rooms(
    make_app: MakeApp, make_client: MakeClient
) -> None:
    client = await make_client(make_app(rooms_per_hour=2))
    await guest(client)
    for _ in range(2):
        assert (await client.post("/api/runs", json=BODY)).status_code == 201
        assert (await client.post("/api/runs/current/abandon")).status_code == 204
    r = await client.post("/api/runs", json=BODY)
    assert r.status_code == 429 and "RATE_LIMITED" in r.json()["error"]
