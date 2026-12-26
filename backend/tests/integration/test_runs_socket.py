"""The run as its player's devices see it (F4 plan, Task 13)."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.errors import AppError
from app.db.models import User
from app.engine.core.commit import verify_commit
from app.engine.run.difficulty import ACTS
from app.engine.run.state import RunPhase
from app.services.runs import RunService
from tests.integration.run_service_helpers import (
    begin_with,
    do,
    end_chess,
    place,
    seed_with,
    stored,
    to_the_first_fight,
)
from tests.integration.test_realtime import FakeConnection, eventually, make_user
from tests.unit.engine.run_helpers import on_the_way


async def join(runs: RunService, user: User) -> FakeConnection:
    conn = FakeConnection()
    await runs.join(conn, user)
    return conn


def run_of(conn: FakeConnection) -> dict[str, Any]:
    said = conn.last("run_view")
    assert said is not None
    run: dict[str, Any] = said["run"]
    return run


async def test_joining_shows_the_run(runs: RunService, ana: User) -> None:
    begun = await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    run = run_of(conn)
    assert (run["id"], run["version"], run["commit"]) == (str(begun.id), 0, begun.commit)
    assert run["view"]["phase"] == "blessing" and run["view"]["legal"]
    assert conn.last("match_view") is None


async def test_nobody_joins_a_run_that_is_not_there(runs: RunService, ana: User) -> None:
    with pytest.raises(AppError) as error:
        await join(runs, ana)
    assert error.value.code == "RUN_NOT_FOUND" and runs.registry.all() == []


async def test_two_devices_see_the_same_run(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    phone, desktop = await join(runs, ana), await join(runs, ana)
    await runs.act(runs.run_of(phone), {"kind": "bless", "index": 1}, 0)
    assert run_of(phone) == run_of(desktop) and run_of(phone)["version"] == 1
    assert run_of(desktop)["view"]["fichas"] == 15_000


async def test_the_same_action_twice_is_refused_the_second_time(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = runs.run_of(await join(runs, ana))
    action = {"kind": "bless", "index": 1}
    both = await asyncio.gather(
        runs.act(host, action, 0), runs.act(host, action, 0), return_exceptions=True
    )
    codes = [one.code for one in both if isinstance(one, AppError)]
    assert codes == ["STALE_ACTION"] and host.state.fichas == 15_000
    _, log, _ = await stored(app, host)
    assert len(log) == 1


async def test_each_account_has_its_own(app: FastAPI, runs: RunService, ana: User) -> None:
    beto = await make_user(app, "beto_run")
    await runs.begin(ana, "casa", 0, 0)
    await runs.begin(beto, "banco", 0, 0)
    mine, theirs = await join(runs, ana), await join(runs, beto)
    heard = len(theirs.sent)
    await runs.act(runs.run_of(mine), {"kind": "bless", "index": 1}, 0)
    assert len(theirs.sent) == heard and run_of(theirs)["view"]["creditor"] == "banco"


async def test_the_last_to_leave_lets_the_run_out_of_memory(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    phone, desktop = await join(runs, ana), await join(runs, ana)
    host = runs.run_of(phone)
    await runs.leave(phone)
    assert runs.registry.get(ana.id) is host
    await runs.leave(desktop)
    assert runs.registry.all() == []
    await runs.leave(desktop)  # twice is nothing
    again = await join(runs, ana)
    assert runs.run_of(again) is not host and run_of(again)["version"] == 0


async def test_leaving_and_joining_at_once_never_makes_two(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    old = await join(runs, ana)
    for _ in range(20):
        new = FakeConnection()
        await asyncio.gather(runs.leave(old), runs.join(new, ana))
        assert runs.registry.all() == [runs.run_of(new)]
        assert runs.run_of(new).members[ana.id] == {new}
        old = new


async def test_a_run_has_the_tabs_a_room_has(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    for _ in range(runs.settings.max_tabs_per_member):
        await join(runs, ana)
    with pytest.raises(AppError) as error:
        await join(runs, ana)
    assert error.value.code == "RATE_LIMITED"


async def test_a_fight_is_played_with_the_usual_intent(
    runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    host = runs.run_of(conn)
    await to_the_first_fight(runs, host)
    view = conn.last("match_view")
    assert view is not None and view["deadlines"] == {} and view["clock_started_at"] is None
    match = host.running_match()
    assert match is not None and view["match_id"] == str(match.id)
    await runs.submit(conn, ana, match.id, 0, {"kind": "move", "from": "e2", "to": "e4"})
    assert match.version >= 1
    await eventually(lambda: match.version >= 2)  # and the AI answers


async def test_a_fight_stands_still_with_nobody_connected(
    app: FastAPI, runs: RunService, ana: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    begin_with(monkeypatch, seed_with("chess", first=False))  # the AI moves first
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    await asyncio.sleep(0.2)
    match = host.running_match()
    assert match is not None and match.version == 0
    conn = await join(runs, ana)
    await eventually(lambda: match.version == 1)
    view = conn.last("match_view")
    assert view is not None and view["version"] == 1


async def test_the_end_of_a_fight_then_the_run(
    runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    host = runs.run_of(conn)
    await to_the_first_fight(runs, host)
    await end_chess(runs, host, win=False)
    over = conn.last("match_over")
    assert over is not None and over["result"]["winners"] == [1]
    run = run_of(conn)
    assert run["view"]["debt"] == ACTS[0].defeat and run["view"]["settled"]["result"] == "lose"
    assert conn.last("run_over") is None
    view = conn.last("match_view")
    assert view is not None and view["view"]["result"] is not None  # the table as it ended


async def test_a_finished_run_shows_its_seed_and_a_running_one_never_does(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    host = runs.run_of(conn)
    await place(app, host, on_the_way("chess", debt=50_000))
    await do(runs, host, "go", stop="1-0")
    assert chess_first.hex() not in str(conn.sent)
    await end_chess(runs, host, win=False)
    assert host.state.phase is RunPhase.OVER
    over = conn.sent[-1]
    assert over["type"] == "run_over" and over["seed"] == chess_first.hex()
    owed = 50_000 + ACTS[0].defeat
    assert over["result"] == {"won": False, "act": 1, "floor": 1, "debt": owed}
    assert verify_commit(bytes.fromhex(over["seed"]), str(host.run_id), over["commit"])
    with pytest.raises(AppError) as error:
        runs.run_of(conn)
    assert error.value.code == "RUN_NOT_FOUND"


async def test_abandoning_tells_every_device(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    phone, desktop = await join(runs, ana), await join(runs, ana)
    await runs.abandon(ana)
    for conn in (phone, desktop):
        over = conn.sent[-1]
        assert over["type"] == "run_over" and over["result"]["won"] is False
    # the same socket may join the next one
    await runs.begin(ana, "banco", 0, 0)
    await runs.join(phone, ana)
    assert run_of(phone)["view"]["creditor"] == "banco"
