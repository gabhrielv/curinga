"""Updates in the middle of a run, and the proof at its end (F4 spec §10.4, §10.3)."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import update

from app.core.config import Settings
from app.db.models import Match, MatchAction, Run, RunLog, User
from app.engine.run.state import RunPhase, from_json, to_json
from app.engine.version import RUN_VERSION
from app.scripts import verify as verify_cli
from app.services.run_verification import RunVerification, verify_run
from app.services.runs import RunHost, RunService
from app.services.verification import verify_match
from tests.integration.run_service_helpers import (
    RULES,
    do,
    end_chess,
    first_choice,
    later,
    stored,
    to_the_first_fight,
)
from tests.integration.test_realtime import FakeConnection

OLD = RUN_VERSION - 1


async def lost_run(runs: RunService, user: User) -> RunHost:
    """Begun by the rules and lost by them: every chess fight resigned until the debt is more
    than the limit, every other decision the first one."""
    await runs.begin(user, "casa", 0, 0)
    host = await runs.host_of(user)
    await to_the_first_fight(runs, host)
    await end_chess(runs, host, win=False)
    await play_to_the_end(runs, host)
    return host


async def short_run(runs: RunService, user: User) -> RunHost:
    """One fight won, and the run given up."""
    await runs.begin(user, "casa", 0, 0)
    host = await runs.host_of(user)
    await to_the_first_fight(runs, host)
    await end_chess(runs, host)
    await runs.abandon(user)
    return host


async def play_to_the_end(runs: RunService, host: RunHost) -> None:
    """Every fight is given up, whatever the game."""
    while not host.ended:
        if host.state.phase is RunPhase.FIGHT:
            await give_up(runs, host)
        else:
            action = first_choice(host.state)
            if action.kind == "go":  # chess ends in one move, and an empty stop in none
                stops = {stop.id: stop for stop in host.state.stops}
                ways = [a for a in RULES.legal_actions(host.state) if a.kind == "go"]
                games = ("chess", None, "blackjack", "poker")
                action = min(ways, key=lambda way: games.index(stops[way.stop or ""].game))
            await runs.act(host, _payload(action), host.version)


def _payload(action: Any) -> dict[str, Any]:
    said = {"index": action.index, "stop": action.stop, "deal": action.deal}
    return {"kind": action.kind, **{name: v for name, v in said.items() if v is not None}}


async def give_up(runs: RunService, host: RunHost) -> None:
    """The fight at hand, lost at chess; elsewhere nobody ever decides anything, to its end."""
    match = host.running_match()
    assert match is not None
    if match.adapter.game_id == "chess":
        await end_chess(runs, host, win=False)
        return
    async with host.lock:
        while not match.finished:
            seat = next(iter(match.adapter.rules.pending_seats(match.state)))
            await runs.matches.apply(host, match.adapter.timeout_action(seat), actor="system")


async def verified(app: FastAPI, host: RunHost) -> RunVerification:
    return await verify_run(app.state.db, host.run_id)


async def aged(app: FastAPI, host: RunHost) -> None:
    """The run as an older version of the game left it."""
    async with app.state.db.session() as session:
        await session.execute(update(Run).where(Run.id == host.run_id).values(run_version=OLD))
        await session.commit()


# ------------------------------------------------------------------ the update
async def test_a_run_of_another_version_is_brought_to_this_one_once(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await do(runs, host, "bless", index=1)
    await aged(app, host)
    summary = await runs.current(ana)  # looking at it changes nothing
    assert summary is not None and (await stored(app, host))[0].run_version == OLD
    for _ in range(2):
        runs = later(runs)
        host = await runs.host_of(ana)
    row, log, _ = await stored(app, host)
    assert (row.run_version, row.version, len(log)) == (RUN_VERSION, 2, 2)
    step = log[-1].action
    assert (step["kind"], step["from"], step["to"]) == ("update", OLD, RUN_VERSION)
    assert from_json(step["state"]) == host.state == from_json(row.state)
    assert host.version == 2 and host.state.fichas == 15_000


async def test_an_update_begins_the_fight_at_hand_again(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    """Its terms came from the run's old rules, so its log would tell another fight."""
    await runs.begin(ana, "casa", 0, 0)
    conn = FakeConnection()
    await runs.join(conn, ana)
    host = runs.run_of(conn)
    await to_the_first_fight(runs, host)
    old = host.running_match()
    assert old is not None
    await aged(app, host)
    runs, conn = later(runs), FakeConnection()
    await runs.join(conn, ana)
    host = runs.run_of(conn)
    new = host.running_match()
    assert new is not None and new.id != old.id and new.seed != old.seed
    assert host.state.attempt == 1 and host.state.phase is RunPhase.FIGHT
    _, log, fights = await stored(app, host)
    assert [fight.status for fight in fights] == ["aborted", "in_progress"]
    assert log[-1].action["kind"] == "update" and host.version == len(log) == 3


async def test_a_client_cannot_update_a_run(runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    with pytest.raises(Exception, match="ILLEGAL_ACTION"):
        await do(runs, host, "update", state=to_json(host.state))


# ------------------------------------------------------------------ the proof
async def test_a_finished_run_verifies_with_its_fights(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    host = await lost_run(runs, ana)
    result = await verified(app, host)
    assert result.ok, result.message
    assert result.message == "verificado"
    row, log, fights = await stored(app, host)
    assert row.status == "lost" and len(fights) >= 3
    assert [(s.version, s.first, s.last, s.checked) for s in result.stretches] == [
        (RUN_VERSION, 1, len(log), True)
    ]


async def test_an_abandoned_run_verifies(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    result = await verified(app, await short_run(runs, ana))
    assert result.ok and result.message == "verificado"


async def tamper(app: FastAPI, host: RunHost, what: str) -> None:
    row, log, _ = await stored(app, host)
    over = next(step for step in log if step.action["kind"] == "fight_over")
    report = {**over.action["report"], "debt": 1000}
    changes: dict[str, Any] = {
        "seed": update(Run).where(Run.id == row.id).values(seed=bytes(range(16))),
        "blessing": update(RunLog)
        .where(RunLog.run_id == row.id, RunLog.seq == 1)
        .values(action={"kind": "bless", "index": 2}),
        "report": update(RunLog)
        .where(RunLog.run_id == row.id, RunLog.seq == over.seq)
        .values(action={**over.action, "report": report}),
        "no fight": update(RunLog)
        .where(RunLog.run_id == row.id, RunLog.seq == over.seq)
        .values(match_id=None),
        "fight seed": update(Match).where(Match.id == over.match_id).values(seed=bytes(16)),
        "fight log": update(MatchAction)
        .where(MatchAction.match_id == over.match_id)
        .values(action={"kind": "forfeit", "seat": 0}),
        "state": update(Run).where(Run.id == row.id).values(state={**row.state, "debt": 1000}),
        "result": update(Run)
        .where(Run.id == row.id)
        .values(result={**(row.result or {}), "won": True}),
        "status": update(Run).where(Run.id == row.id).values(status="won"),
        "a step less": update(Run).where(Run.id == row.id).values(version=row.version + 1),
        "nonsense": update(RunLog)
        .where(RunLog.run_id == row.id, RunLog.seq == 1)
        .values(action={"what": 1}),
    }
    async with app.state.db.session() as session:
        await session.execute(changes[what])
        await session.commit()


@pytest.mark.parametrize(
    "what",
    [
        "seed",
        "blessing",
        "report",
        "no fight",
        "fight seed",
        "fight log",
        "state",
        "result",
        "status",
        "a step less",
        "nonsense",
    ],
)
async def test_a_changed_action_or_result_fails(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes, what: str
) -> None:
    host = await short_run(runs, ana)
    await tamper(app, host, what)
    result = await verified(app, host)
    assert not result.ok and result.message != "verificado", what


async def test_an_updated_run_verifies_from_its_last_update_and_says_so(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    await aged(app, host)
    runs = later(runs)
    host = await runs.host_of(ana)
    async with host.lock:
        await runs.back_to_the_fight(host)
    await end_chess(runs, host, win=False)
    await play_to_the_end(runs, host)
    result = await verified(app, host)
    assert result.ok and result.message == (
        "verificado a partir do passo 4: o jogo foi atualizado no meio da run"
    )
    last = (await stored(app, host))[0].version
    assert [(s.version, s.first, s.last, s.checked) for s in result.stretches] == [
        (OLD, 1, 2, False),
        (RUN_VERSION, 3, last, True),
    ]


async def test_a_run_updated_before_its_first_decision_verifies(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    await aged(app, await runs.host_of(ana))
    runs = later(runs)
    host = await runs.host_of(ana)
    await to_the_first_fight(runs, host)
    await end_chess(runs, host)
    await runs.abandon(ana)
    result = await verified(app, host)
    assert result.ok and result.message == (
        "verificado a partir do passo 2: o jogo foi atualizado no meio da run"
    )
    last = (await stored(app, host))[0].version
    assert [(s.version, s.first, s.last, s.checked) for s in result.stretches] == [
        (RUN_VERSION, 1, last, True),
    ]


async def test_a_fight_of_older_rules_is_not_checked_and_the_answer_says_so(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    host = await short_run(runs, ana)
    _, _, fights = await stored(app, host)
    async with app.state.db.session() as session:
        await session.execute(update(Match).where(Match.id == fights[0].id).values(rules_version=1))
        await session.commit()
    result = await verified(app, host)
    assert result.ok and result.message == (
        "verificado, menos 1 luta jogada com regras antigas do jogo"
    )


async def test_a_run_finished_under_older_rules_is_not_verified(
    app: FastAPI, runs: RunService, ana: User
) -> None:
    await runs.begin(ana, "casa", 0, 0)
    host = await runs.host_of(ana)
    await runs.abandon(ana)
    await aged(app, host)
    result = await verified(app, host)
    assert not result.ok and result.message == "verificação indisponível: regras antigas"


async def test_an_active_run_is_not_verified(app: FastAPI, runs: RunService, ana: User) -> None:
    await runs.begin(ana, "casa", 0, 0)
    result = await verified(app, await runs.host_of(ana))
    assert not result.ok and result.message == "a run ainda não terminou"
    assert result.stretches == ()
    assert (await verify_run(app.state.db, uuid.uuid4())).message == "run não encontrada"


async def test_the_verify_command_takes_a_match_or_a_run(
    app: FastAPI,
    runs: RunService,
    ana: User,
    chess_first: bytes,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    host = await short_run(runs, ana)
    monkeypatch.setattr(verify_cli, "get_settings", lambda: settings)
    assert await verify_cli.run(host.run_id) == 0
    assert capsys.readouterr().out.strip() == "verificado"
    _, _, fights = await stored(app, host)
    assert await verify_cli.run(fights[0].id) == 1
    assert capsys.readouterr().out.strip() == f"esta luta é da run {host.run_id}: confira a run"
    assert await verify_cli.run(uuid.uuid4()) == 1
    assert capsys.readouterr().out.strip() == "nenhuma partida ou run com este id"


async def test_a_fight_whose_run_is_gone_says_so(
    app: FastAPI, runs: RunService, ana: User, chess_first: bytes
) -> None:
    host = await short_run(runs, ana)
    _, _, fights = await stored(app, host)
    async with app.state.db.session() as session:
        await session.execute(update(Match).where(Match.id == fights[0].id).values(run_id=None))
        await session.commit()
    result = await verify_match(app.state.db, fights[0].id)
    assert not result.ok and result.message == "a run desta luta não existe mais"
