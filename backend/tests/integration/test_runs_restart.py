"""Coming back to a run (F4 spec §10.4): after leaving, after a restart, after an update."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import update

from app.db.models import Match, MatchAction, User
from app.engine.run.difficulty import ACTS
from app.engine.run.fight import fight_seed
from app.engine.run.state import RunPhase, RunState
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.rooms import RoomService
from app.services.runs import RunService
from app.services.runtime import RoomRegistry
from tests.integration.run_service_helpers import (
    do,
    end_chess,
    later,
    place,
    stored,
    to_the_first_fight,
)
from tests.integration.test_realtime import FakeConnection
from tests.unit.engine import run_helpers as build


async def join(runs: RunService, user: User) -> FakeConnection:
    conn = FakeConnection()
    await runs.join(conn, user)
    return conn


def heard(conn: FakeConnection) -> tuple[Any, Any]:
    """What a device shows: the run, and the fight."""
    run, match = conn.last("run_view"), conn.last("match_view")
    return run and run["run"], match and (match["match_id"], match["version"], match["view"])


def _won(run: RunState) -> RunState:
    return build.fought(build.enter(run))


PLACES: dict[str, Callable[[], RunState]] = {
    "blessing": lambda: build.RULES.start("casa", 0, 0, build.SEED),
    "map": lambda: build.on_the_way("poker"),
    "deal": lambda: _won(build.on_the_way("elite poker")),
    "shop": lambda: build.enter(build.on_the_way("shop")),
    "rest": lambda: build.enter(build.on_the_way("rest", debt=20_000)),
    "event": lambda: build.enter(build.on_the_way("event")),
    "share": lambda: _won(build.on_the_way()),
}


@pytest.mark.parametrize("phase", PLACES)
async def test_a_restart_in_each_phase_comes_back_to_it(
    app: FastAPI, runs: RunService, ana: User, phase: str
) -> None:
    state = PLACES[phase]()
    assert state.phase.value == phase
    await runs.begin(ana, "casa", 0, 0)
    await place(app, await runs.host_of(ana), state)
    before = heard(await join(runs, ana))
    after = later(runs)
    conn = await join(after, ana)
    assert heard(conn) == before and after.run_of(conn).state == state
    assert before[0]["view"]["phase"] == phase


async def test_a_restart_in_a_fight_comes_back_to_the_same_move(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    match = host.running_match()
    assert match is not None
    async with host.lock:
        await runs.matches.submit(
            host, ana.id, match.id, 0, {"kind": "move", "from": "e2", "to": "e4"}
        )
        assert match.version == 1  # nobody is connected: the answer waits
    after = later(runs)
    back = await after.host_of(ana)
    async with back.lock:
        await after.back_to_the_fight(back)
    again = back.running_match()
    assert again is not None and again is not match
    assert (again.id, again.version, again.state) == (match.id, 1, match.state)
    assert (again.seed, again.commit) == (match.seed, match.commit)
    _, _, fights = await stored(app, back)
    assert len(fights) == 1


async def test_an_open_offer_survives_leaving_and_a_restart(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    host = runs.run_of(conn)
    await to_the_first_fight(runs, host)
    match = host.running_match()
    assert match is not None
    await runs.submit(conn, ana, match.id, 0, {"kind": "ask_card"})
    before = heard(conn)
    house = before[1][2]["you"]["house"]
    assert len(house["offer"]) == 2 and house["debt"] == 1000
    await runs.leave(conn)
    assert heard(await join(runs, ana)) == before
    after = later(runs)
    back = await join(after, ana)
    assert heard(back) == before  # the same two cards, the same price paid
    assert after.run_of(back).state.debt == 0  # the run hears of it when the fight ends


async def test_a_match_that_ended_without_its_settlement_is_settled_on_return_once(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)

    async def dies(*args: Any) -> None:
        raise RuntimeError("the server stopped here")

    with monkeypatch.context() as broken:
        broken.setattr(runs, "settle", dies)
        with pytest.raises(RuntimeError):
            await end_chess(runs, host, win=False)
    row, log, fights = await stored(app, host)
    assert row.status == "active" and len(log) == 2 and fights[0].status == "in_progress"
    for service in (later(runs), later(runs)):  # and once only, however often I come back
        conn = await join(service, ana)
        view = heard(conn)[0]["view"]
        assert (view["debt"], view["settled"]["result"]) == (ACTS[0].defeat, "lose")
    row, log, fights = await stored(app, host)
    assert len(log) == 3 and [fight.status for fight in fights] == ["finished"]


async def test_a_run_in_a_fight_whose_match_was_never_opened_opens_it(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await place(app, host, build.enter(build.on_the_way("chess")))
    conn = await join(later(runs), ana)
    assert heard(conn)[1] is not None
    _, _, fights = await stored(app, host)
    assert [fight.status for fight in fights] == ["in_progress"]


@pytest.mark.parametrize("why", ["rules", "log"])
async def test_an_older_fight_starts_over_with_the_debt_it_began_with(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes, why: str
) -> None:
    """The game's rules changed in between, or its log no longer replays: the run is never lost."""
    await runs.begin(ana, "casa", 0, 0)
    conn = await join(runs, ana)
    host = runs.run_of(conn)
    await to_the_first_fight(runs, host)
    match = host.running_match()
    assert match is not None
    await runs.submit(conn, ana, match.id, 0, {"kind": "ask_card"})  # owes 1000 in this fight
    async with app.state.db.session() as session:
        if why == "rules":
            old = update(Match).where(Match.id == match.id).values(rules_version=1)
        else:
            wrong = {"kind": "take_card", "seat": 1, "index": 0}  # nobody asked for one there
            old = update(MatchAction).where(MatchAction.match_id == match.id).values(action=wrong)
        await session.execute(old)
        await session.commit()
    after = later(runs)
    conn = await join(after, ana)
    run, fight = heard(conn)
    assert run["view"]["phase"] == "fight" and run["version"] == 3
    assert fight[0] != str(match.id) and fight[1] == 0 and fight[2]["you"]["house"]["debt"] == 0
    back = after.run_of(conn)
    again = back.running_match()
    assert again is not None and again.seed == fight_seed(chess_first, 1, 1, 1) != match.seed
    _, log, fights = await stored(app, back)
    assert log[-1].action == {"kind": "fight_void"} and back.state.attempt == 1
    assert [row.status for row in fights] == ["aborted", "in_progress"]


async def test_starting_the_server_leaves_every_run_alone(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    row, log, fights = await stored(app, host)
    matches = MatchService(app.state.store, runs.settings, app.state.bots)
    rooms = RoomService(app.state.store, runs.settings, RoomRegistry(), matches)
    assert await recover(rooms, matches) == 0 and rooms.registry.all() == []
    row_after, log_after, fights_after = await stored(app, host)
    assert (row_after.version, row_after.status) == (row.version, "active")
    assert len(log_after) == len(log)
    assert [(f.id, f.status) for f in fights_after] == [(f.id, f.status) for f in fights]


async def test_the_boss_again_after_a_restart_keeps_his_ruler(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    again = build.on_the_way(
        phase=RunPhase.MAP, bosses=("gravedigger", *host.state.bosses[1:]), attempt=0
    )
    await place(app, host, again)
    await do(runs, host, "go", stop="boss")
    before = heard(await join(runs, ana))
    assert heard(await join(later(runs), ana)) == before
