"""The solo run's service (F4 plan, Task 12): one active run per account, stored move by move,
each fight settled once, and what a win opens."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import func, select

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import Run, RunLog, RunProgress, User
from app.engine.core.commit import verify_commit
from app.engine.core.types import Outcome
from app.engine.run.fight import fight_seed
from app.engine.run.state import (
    Deal,
    RunPhase,
    action_from_json,
    action_to_json,
    from_json,
    to_json,
)
from app.services.auth import AuthService
from app.services.matches import MatchService
from app.services.runs import RunService
from tests.integration.run_service_helpers import (
    RULES,
    do,
    end_chess,
    first_choice,
    place,
    seed_with,
    stored,
    to_the_first_fight,
)
from tests.integration.test_realtime import make_user
from tests.unit.engine.run_helpers import road


@pytest.fixture
async def runs(app: FastAPI, fast: Settings) -> AsyncIterator[RunService]:
    matches = MatchService(app.state.db, fast, app.state.bots)
    service = RunService(app.state.db, fast, matches)
    yield service
    for host in service.registry.all():
        host.cancel_tasks()


@pytest.fixture
async def ana(app: FastAPI) -> User:
    return await make_user(app, "ana_run")


@pytest.fixture
def chess_first(monkeypatch: pytest.MonkeyPatch) -> bytes:
    seed = seed_with("chess")
    monkeypatch.setattr("app.services.runs.secrets.token_bytes", lambda n: seed)
    return seed


async def refused(attempt: Any) -> str:
    with pytest.raises(AppError) as error:
        await attempt
    return error.value.code


async def test_a_run_begins_and_is_found_again(app: FastAPI, runs: RunService, ana: User) -> None:
    assert await runs.current(ana) is None
    begun = await runs.begin(ana, "banco", 0, 0)
    assert (begun.creditor, begun.act, begun.floor, begun.debt) == ("banco", 1, 0, 0)
    assert begun.limit == 70_000 and await runs.current(ana) == begun
    host = await runs.host_of(ana)
    row, log, _ = await stored(app, host)
    assert row.status == "active" and log == [] and row.version == 0
    assert verify_commit(row.seed, str(row.id), row.commit) and row.commit == begun.commit


async def test_one_active_run_per_account(app: FastAPI, runs: RunService, ana: User) -> None:
    both = await asyncio.gather(
        runs.begin(ana, "casa", 0, 0), runs.begin(ana, "agiota", 0, 0), return_exceptions=True
    )
    errors = [one for one in both if isinstance(one, BaseException)]
    assert len(errors) == 1 and isinstance(errors[0], AppError)
    assert (errors[0].code, errors[0].status) == ("RUN_ACTIVE", 409)
    async with app.state.db.session() as session:
        assert (await session.execute(select(func.count()).select_from(Run))).scalar_one() == 1
    other = await make_user(app, "beto_run")
    assert (await runs.begin(other, "casa", 0, 0)).creditor == "casa"  # each has their own


async def test_every_action_is_stored_before_the_answer(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await do(runs, host, "bless", index=1)
    row, log, _ = await stored(app, host)
    assert from_json(row.state) == host.state and host.state.fichas == 15_000
    assert (row.version, host.version, [entry.seq for entry in log]) == (1, 1, [1])
    assert log[0].action == {"kind": "bless", "index": 1} and log[0].match_id is None


async def test_nothing_is_stored_when_the_action_is_refused(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    before = host.state
    assert await refused(runs.act(host, {"kind": "go", "stop": "1-0"}, 0)) == "ILLEGAL_ACTION"
    assert await refused(runs.act(host, {"kind": "bless", "index": 1}, 7)) == "STALE_ACTION"
    fake = {"kind": "fight_over", "report": {"result": "win"}}
    assert await refused(runs.act(host, fake, 0)) == "ILLEGAL_ACTION"
    row, log, _ = await stored(app, host)
    assert host.state is before and row.version == 0 and log == []


async def test_two_writers_cannot_store_the_same_step(
    app: FastAPI, runs: RunService, ana: User, fast: Settings
) -> None:
    """Another process with the same run in memory: the version decides, nothing is paid twice."""
    await runs.begin(ana, "casa", 0, 0)
    here = await runs.host_of(ana)
    there = RunService(app.state.db, fast, runs.matches)
    late = await there.host_of(ana)
    await do(runs, here, "bless", index=1)
    assert await refused(there.act(late, {"kind": "bless", "index": 1}, 0)) == "STALE_ACTION"
    row, log, _ = await stored(app, here)
    assert from_json(row.state).fichas == 15_000 and len(log) == 1


async def test_a_fight_is_a_match_of_the_run(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    match = host.running_match()
    assert match is not None and match.seed == fight_seed(chess_first, 1, 1, 0) != chess_first
    assert [slot.kind for slot in match.seats] == ["user", "bot"]
    assert (match.seats[0].user_id, match.seats[1].bot_style) == (ana.id, "beginner")
    _, _, fights = await stored(app, host)
    assert [(row.run_id, row.room_id, row.status) for row in fights] == [
        (host.run_id, None, "in_progress")
    ]


async def test_the_log_replayed_is_the_saved_state(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    await end_chess(runs, host)
    for _ in range(12):  # on, until a fight that is not chess
        if host.state.phase is RunPhase.FIGHT:
            break
        await runs.act(host, action_to_json(first_choice(host.state)), host.version)
    row, log, _ = await stored(app, host)
    state = RULES.start("casa", 0, 0, row.seed)
    for entry in log:
        state = RULES.apply(state, action_from_json(entry.action)).state
    assert state == host.state == from_json(row.state)
    assert [entry.seq for entry in log] == list(range(1, row.version + 1))


async def test_a_fight_settles_once(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    match = host.running_match()
    await end_chess(runs, host, win=False)
    assert match is not None and match.finished and host.state.debt == 10_000
    row, log, fights = await stored(app, host)
    assert [entry.match_id for entry in log] == [None, None, match.id]
    assert log[-1].action["report"]["result"] == "lose" and fights[0].status == "finished"
    # the same end told again changes nothing
    async with app.state.db.session() as session:
        await runs.settle(session, host, match, Outcome((1,), {0: 0, 1: 1}, {}))
        await session.commit()
    again, log_again, _ = await stored(app, host)
    assert (again.version, again.state) == (row.version, row.state)
    assert len(log_again) == len(log) and host.state.debt == 10_000


async def test_abandoning_is_a_defeat_and_ends_the_match_in_play(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    await runs.abandon(ana)
    row, log, fights = await stored(app, host)
    assert row.status == "abandoned" and row.finished_at is not None
    assert row.result is not None and row.result["won"] is False
    assert log[-1].action == {"kind": "abandon"} and fights[0].status == "aborted"
    assert host.bot_task is None or host.bot_task.done() or host.bot_task.cancelling()
    assert await runs.current(ana) is None and (await runs.progress(ana)).titles == ()
    assert await refused(runs.abandon(ana)) == "RUN_NOT_FOUND"
    assert await refused(runs.act(host, {"kind": "decline"}, host.version)) == "RUN_NOT_FOUND"
    assert (await runs.begin(ana, "casa", 0, 0)).act == 1  # and another may begin


async def test_a_locked_ascension_is_refused(runs: RunService, ana: User) -> None:
    assert await refused(runs.begin(ana, "casa", 1, 0)) == "ASCENSION_LOCKED"
    assert await refused(runs.begin(ana, "casa", 10, 1)) == "ASCENSION_LOCKED"
    assert await refused(runs.begin(ana, "casa", 0, 1)) == "VALIDATION_ERROR"  # it is A10 and more
    assert await refused(runs.begin(ana, "nobody", 0, 0)) == "VALIDATION_ERROR"


async def _win_at(
    app: FastAPI, runs: RunService, user: User, ascension: int, infinite: int
) -> None:
    """Beats the third boss (the Ice Queen, at chess) at this level."""
    await runs.begin(user, "casa", ascension, infinite)
    host = await runs.host_of(user)
    state = replace(
        host.state,
        act=3,
        bosses=(host.state.bosses[0], host.state.bosses[1], "grandmaster"),
        stops=road("rest"),
        path=("1-0",),
        phase=RunPhase.MAP,
        paper={},
    )
    await place(app, host, state)
    await do(runs, host, "go", stop="boss")
    await end_chess(runs, host)
    assert host.state.phase is RunPhase.OVER and host.state.won


async def test_a_win_unlocks_the_next_and_records_title_and_bosses(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await _win_at(app, runs, ana, 0, 0)
    after = await runs.progress(ana)
    assert (after.ascension, after.infinite, after.titles) == (1, 0, ("a0",))
    assert after.bosses == {"grandmaster": {"casa": 0}}
    assert await runs.current(ana) is None
    await _win_at(app, runs, ana, 1, 0)
    after = await runs.progress(ana)
    assert (after.ascension, after.titles) == (2, ("a0", "a1"))
    assert after.bosses == {"grandmaster": {"casa": 1}}  # the hardest it fell at
    await _win_at(app, runs, ana, 0, 0)  # an easier win takes nothing away
    assert await runs.progress(ana) == after


async def test_a_win_at_the_last_ascension_opens_the_infinito(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    async with app.state.db.session() as session:
        session.add(RunProgress(user_id=ana.id, ascension=10))
        await session.commit()
    await _win_at(app, runs, ana, 10, 0)
    after = await runs.progress(ana)
    assert (after.ascension, after.infinite, after.titles) == (10, 1, ("a10",))
    await _win_at(app, runs, ana, 10, 1)
    after = await runs.progress(ana)
    assert (after.infinite, after.titles) == (2, ("a10", "infinite_1"))
    assert after.bosses == {"grandmaster": {"casa": 11}}


async def test_a_boss_beaten_counts_even_when_the_run_is_lost(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    boss = "ice_queen"
    act = 2
    bosses = (host.state.bosses[0], boss, host.state.bosses[2])
    state = replace(
        host.state, act=act, bosses=bosses, stops=road("rest"), path=("1-0",), phase=RunPhase.MAP
    )
    await place(app, host, state)
    await do(runs, host, "go", stop="boss")
    await end_chess(runs, host)
    assert host.state.phase is RunPhase.SHARE
    await runs.abandon(ana)
    after = await runs.progress(ana)
    assert after.bosses == {boss: {"casa": 0}} and after.titles == () and after.ascension == 0


async def test_losing_to_a_boss_ends_the_run(app: FastAPI, runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    bosses = ("gravedigger", *host.state.bosses[1:])
    state = replace(
        host.state, bosses=bosses, stops=road("rest"), path=("1-0",), phase=RunPhase.MAP
    )
    await place(app, host, state)
    await do(runs, host, "go", stop="boss")
    await end_chess(runs, host, win=False)
    row, _, _ = await stored(app, host)
    assert row.status == "lost" and row.finished_at is not None
    assert row.result == {"won": False, "act": 1, "floor": 9, "debt": host.state.debt}
    assert await runs.current(ana) is None


async def test_a_boss_who_spares_me_is_played_again(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    """A run in a fight always has its match: the boss played again opens by itself."""
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    state = replace(
        host.state,
        bosses=("gravedigger", *host.state.bosses[1:]),
        stops=road("rest"),
        path=("1-0",),
        phase=RunPhase.MAP,
        deals=(Deal(1, "tip", style="guarantor"),),
        next_uid=2,
    )
    await place(app, host, state)
    await do(runs, host, "go", stop="boss")
    first = host.running_match()
    await end_chess(runs, host, win=False)
    second = host.running_match()
    assert host.state.phase is RunPhase.FIGHT and host.state.attempt == 1
    assert first is not None and second is not None and second.id != first.id
    assert second.seed != first.seed and second.version == 0


async def test_a_guest_who_creates_an_account_keeps_the_run(app: FastAPI, runs: RunService) -> None:
    async with app.state.db.session() as session:
        guest, _ = await AuthService(session, app.state.settings).create_guest()
    begun = await runs.begin(guest, "casa", 0, 0)
    async with app.state.db.session() as session:
        mine = await session.get(User, guest.id)
        assert mine is not None
        auth = AuthService(session, app.state.settings)
        user, _ = await auth.upgrade_guest(mine, "carla_run", "s3nha-forte")
    assert await runs.current(user) == begun


async def test_deleting_the_account_deletes_its_runs(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    async with app.state.db.session() as session:
        await session.delete(await session.get(User, ana.id))
        await session.commit()
        assert (await session.execute(select(func.count()).select_from(Run))).scalar_one() == 0
        assert (await session.execute(select(func.count()).select_from(RunLog))).scalar_one() == 0


def test_an_action_goes_to_json_and_back() -> None:
    run = RULES.start("casa", 0, 0, bytes(16))
    for action in RULES.legal_actions(run):
        assert action_from_json(action_to_json(action)) == action
    assert from_json(to_json(run)) == run
