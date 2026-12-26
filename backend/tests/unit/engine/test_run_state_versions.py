"""A run in progress crosses updates of the game (F4 spec §10.4)."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping
from dataclasses import fields, replace
from typing import Any, cast

import pytest

from app.engine.core.rng import Rng
from app.engine.run import updates
from app.engine.run.deals import BENEFITS, PRICES, STYLES
from app.engine.run.events import EVENTS
from app.engine.run.rules import RunRules
from app.engine.run.state import (
    Deal,
    RunPhase,
    RunState,
    action_from_json,
    from_json,
    to_json,
)
from app.engine.version import RUN_VERSION
from scripts import run_states as saved
from tests.unit.engine.run_helpers import enter, kinds, make_run, on_the_way

RULES = RunRules()
VERSIONS = range(1, RUN_VERSION + 1)
HOW = "raise RUN_VERSION and run `uv run python -m scripts.run_states`"


def file_of(version: int) -> dict[str, Any]:
    path = saved.path_of(version)
    assert path.exists(), f"no saved states of version {version}: {HOW}"
    data: dict[str, Any] = json.loads(path.read_text())
    return data


def plays_on(run: RunState) -> None:
    """Every phase shows itself and leads to an end."""
    RULES.view(run)
    for _, state in saved.walk(run, Rng.from_seed(bytes(16), "on")):
        RULES.view(state)


# ------------------------------------------------------------------ the saved versions
@pytest.mark.parametrize("version", VERSIONS)
def test_every_saved_version_still_loads(version: int) -> None:
    states: Mapping[str, Any] = file_of(version)["states"]
    assert set(states) >= {phase.value for phase in RunPhase}
    for name, data in states.items():
        run = RULES.load(data, version)
        assert run.phase.value == name or name == "deals"
        plays_on(run)


def test_a_state_of_this_version_loads_as_it_was() -> None:
    for data in file_of(RUN_VERSION)["states"].values():
        run = RULES.load(data, RUN_VERSION)
        assert run == from_json(data) and json.loads(json.dumps(to_json(run))) == data


def test_the_same_decisions_still_lead_to_the_same_run() -> None:
    """Otherwise a finished run would not verify: a changed rule is a new version."""
    journey = file_of(RUN_VERSION)["journey"]
    run, _ = saved.begun(journey["begun"])
    for action in journey["actions"]:
        run = RULES.apply(run, action_from_json(action)).state
    assert json.loads(json.dumps(to_json(run))) == journey["end"], HOW


@pytest.mark.parametrize("version", VERSIONS)
def test_nothing_a_saved_run_may_name_is_forgotten(version: int) -> None:
    """Taking a deal away needs a new version, and its rarity in RETIRED: it is what is given
    back for it."""
    names = file_of(version)
    if version == RUN_VERSION:
        assert set(names["benefits"]) <= set(BENEFITS), HOW
        for kind, catalog in saved.CATALOGS.items():
            assert set(names[kind]) <= set(catalog), HOW
    for benefit, rarity in names["benefits"].items():
        if benefit not in BENEFITS:
            assert updates.RETIRED[benefit] == rarity
    assert set(names["creditors"]) <= set(saved.CATALOGS["creditors"])


# ------------------------------------------------------------------ what changed in between
def test_a_field_a_later_version_adds_takes_its_default() -> None:
    whole = to_json(replace(on_the_way("poker"), fichas=9000, loyal=3))
    for name in ("loyal", "off", "complications", "waiting", "won", "paper"):
        old = {key: value for key, value in whole.items() if key != name}
        run = RULES.load(old, 0)
        default = next(f for f in fields(RunState) if f.name == name)
        assert getattr(run, name) == getattr(RunState("casa"), name), default
        assert run.fichas == 9000


def test_a_field_a_later_version_drops_is_ignored() -> None:
    data = to_json(on_the_way("poker"))
    data["luck"] = 7
    data["stops"][0]["weather"] = "rain"
    data["deals"] = [{"uid": 1, "benefit": "tip", "colour": "red"}]
    assert RULES.load(data, 0).deals == (Deal(1, "tip"),)


def test_a_stream_a_later_version_adds_is_there_and_is_always_the_same() -> None:
    data = to_json(on_the_way("poker"))
    del data["streams"]["infinite"]
    run = RULES.load(data, 0)
    assert run.streams["infinite"] == RULES.load(data, 0).streams["infinite"]
    assert run.streams["infinite"].key not in {
        stream.key for name, stream in run.streams.items() if name != "infinite"
    }


@pytest.fixture(autouse=True)
def the_catalogs_go_back_in_their_order() -> Iterator[None]:
    """What a test takes away comes back where it was: draws and lists follow a catalog's order, and
    ``monkeypatch`` alone would leave it at the end for every test after this one."""
    before = [(catalog, dict(catalog)) for catalog in (BENEFITS, PRICES, STYLES, EVENTS)]
    yield
    for catalog, entries in cast(Any, before):
        catalog.clear()
        catalog.update(entries)


def without(monkeypatch: pytest.MonkeyPatch, catalog: Any, *names: str) -> None:
    for name in names:
        monkeypatch.delitem(catalog, name)


def test_a_deal_that_no_longer_exists_is_given_back_as_its_shop_price(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run = make_run("tip", "gone_common", "gone_rare", "gone_legendary", fichas=100, off=(2,))
    for rarity in ("common", "rare", "legendary"):
        monkeypatch.setitem(updates.RETIRED, f"gone_{rarity}", updates.Rarity(rarity))
    after = RULES.load(to_json(replace(run, streams=on_the_way().streams)), 0)
    assert [deal.benefit for deal in after.deals] == ["tip"]
    assert after.fichas == 100 + 8000 + 12_000 + 16_000


def test_a_deal_whose_price_or_style_no_longer_exists_goes_on_without_it() -> None:
    run = replace(on_the_way(), deals=(Deal(1, "tip", "gone", "gone", bought=True),), next_uid=2)
    assert RULES.load(to_json(run), 0).deals == (Deal(1, "tip"),)


def test_an_event_a_boss_or_a_promise_that_no_longer_exists_is_replaced_or_dropped() -> None:
    run = on_the_way("event", waiting=("gone", "foe_card"), complications=("gone",))
    stops = (replace(run.stops[0], event="gone"), *run.stops[1:])
    bosses = ("gone", *run.bosses[1:])
    after = RULES.load(to_json(replace(run, stops=stops, bosses=bosses)), 0)
    assert after.stops[0].event in EVENTS and after.bosses[1:] == run.bosses[1:]
    assert after.waiting == ("foe_card",) and after.complications == ()
    plays_on(after)


@pytest.mark.parametrize("catalog", [BENEFITS, PRICES, STYLES, EVENTS], ids=["b", "p", "s", "e"])
def test_whatever_is_taken_away_the_run_goes_on(
    monkeypatch: pytest.MonkeyPatch, catalog: Any
) -> None:
    """Each saved phase, loaded after everything it names in this catalog was taken away. A name
    another catalog has too (an event and a benefit are both the collector) says nothing."""
    others = {n for c in (BENEFITS, PRICES, STYLES, EVENTS) if c is not catalog for n in c}
    for data in file_of(RUN_VERSION)["states"].values():
        text = json.dumps(data)
        named = [name for name in catalog if f'"{name}"' in text]
        with monkeypatch.context() as patch:
            without(patch, catalog, *named)
            run = RULES.load(data, 0)
            said = json.dumps(to_json(run))
            assert run.phase.value == "over" or not any(
                f'"{name}"' in said for name in named if name not in others
            )
            plays_on(run)


def test_a_contract_with_a_deal_that_no_longer_exists_is_negotiated_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    won = RULES.apply(
        enter(on_the_way("elite poker")), saved.RunAction("fight_over", report=_won())
    ).state
    assert won.phase is RunPhase.DEAL
    offered = won.paper["offers"]
    without(monkeypatch, BENEFITS, offered[0])
    after = RULES.load(to_json(won), 0)
    assert after.phase is RunPhase.DEAL and after.paper["offers"] and "benefit" in kinds(after)
    assert offered[0] not in after.paper["offers"]


def test_a_shelf_keeps_what_still_exists(monkeypatch: pytest.MonkeyPatch) -> None:
    shop = enter(on_the_way("shop"))
    shelf = [entry["benefit"] for entry in shop.paper["stock"]]
    without(monkeypatch, BENEFITS, shelf[1])
    after = RULES.load(to_json(shop), 0)
    assert after.phase is RunPhase.SHOP
    assert [entry["benefit"] for entry in after.paper["stock"]] == [shelf[0], *shelf[2:]]


def _won() -> saved.FightReport:
    return saved.FightReport("win", debt=0, limit=50_000, asked=0, steps=10)
