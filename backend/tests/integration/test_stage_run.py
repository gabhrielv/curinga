"""The command that puts a run at one of its moments (app/scripts/stage_run.py)."""

from __future__ import annotations

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.models import User
from app.engine.run.fight import fight_seed, fight_spec
from app.engine.run.signed import limit_of, stops_by_id, ways_on
from app.engine.run.state import RunPhase
from app.scripts import stage_run
from app.scripts.stage_run import SCENES
from app.services.games import adapter_for
from app.services.run_verification import verify_run
from app.services.runs import RunHost, RunService
from tests.integration.run_service_helpers import do, end_chess, first_choice

PHASES = {"deal", "shop", "rest", "event", "share"}


@pytest.fixture
def staged(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(stage_run, "get_settings", lambda: settings)


async def at(runs: RunService, user: User, scene: str) -> RunHost:
    assert await stage_run.run(user.username, scene) == 0
    return await runs.host_of(user)


async def go(runs: RunService, host: RunHost, game: str) -> None:
    stops = stops_by_id(host.state)
    way = next(stop for stop in ways_on(host.state) if stops[stop].game == game)
    await do(runs, host, "go", stop=way)


@pytest.mark.parametrize("scene", sorted(SCENES))
@pytest.mark.usefixtures("staged")
async def test_a_staged_run_goes_on_like_any_other(
    app: FastAPI, runs: RunService, ana: User, scene: str
) -> None:
    host = await at(runs, ana, scene)
    if scene in PHASES:
        assert host.state.phase.value == scene
    action = first_choice(host.state)
    said = {"index": action.index, "stop": action.stop, "deal": action.deal, "other": action.other}
    await do(runs, host, action.kind, **{name: v for name, v in said.items() if v is not None})
    await runs.abandon(ana)
    result = await verify_run(app.state.db, host.run_id)
    assert result.ok, result.message


@pytest.mark.usefixtures("staged")
@pytest.mark.parametrize("game", ["blackjack", "poker", "chess"])
async def test_a_game_has_its_fight_one_step_away(runs: RunService, ana: User, game: str) -> None:
    host = await at(runs, ana, game)
    await go(runs, host, game)
    match = host.running_match()
    assert match is not None and match.adapter.game_id == game
    if game == "chess":  # so what comes first does not wait for the bot
        assert match.adapter.rules.pending_seats(match.state) == (0,)
    spec = fight_spec(host.state)
    assert match.seed == fight_seed(host.seed, spec.act, spec.floor, spec.attempt)
    assert adapter_for(game) is match.adapter


@pytest.mark.usefixtures("staged")
async def test_one_more_defeat_ends_a_run_at_its_limit(runs: RunService, ana: User) -> None:
    host = await at(runs, ana, "debt")
    assert host.state.debt == limit_of(host.state)
    await go(runs, host, "chess")
    await end_chess(runs, host, win=False)
    assert host.state.phase is RunPhase.OVER and not host.state.won


@pytest.mark.usefixtures("staged")
async def test_the_boss_takes_the_run_of_who_loses(runs: RunService, ana: User) -> None:
    host = await at(runs, ana, "boss")
    assert ways_on(host.state) == ("boss",) and host.state.debt < limit_of(host.state)
    await do(runs, host, "go", stop="boss")
    await end_chess(runs, host, win=False)
    assert host.state.phase is RunPhase.OVER and not host.state.won


@pytest.mark.usefixtures("staged")
async def test_the_shop_and_the_rest_have_something_for_me(runs: RunService, ana: User) -> None:
    for scene, kinds in (("shop", {"buy", "strip"}), ("rest", {"soothe", "style"})):
        host = await at(runs, ana, scene)
        legal = {action["kind"] for action in host.state_payload()["run"]["view"]["legal"]}
        assert kinds <= legal, scene
        await runs.abandon(ana)


@pytest.mark.usefixtures("staged")
async def test_a_run_going_on_is_never_taken_for_a_scene(
    runs: RunService, ana: User, capsys: pytest.CaptureFixture[str]
) -> None:
    await runs.begin(ana, "banco", 0, 0)
    assert await stage_run.run(ana.username, "shop") == 1
    assert "já tem uma run" in capsys.readouterr().out
    summary = await runs.current(ana)
    assert summary is not None and summary.creditor == "banco"


@pytest.mark.usefixtures("staged")
async def test_who_or_what_is_unknown_is_said(capsys: pytest.CaptureFixture[str]) -> None:
    assert await stage_run.run("ninguem", "shop") == 1
    assert "ninguem" in capsys.readouterr().out
    assert stage_run.main(["ana_run", "nowhere"]) == 2
    assert "shop" in capsys.readouterr().err
    assert stage_run.main([]) == 2
