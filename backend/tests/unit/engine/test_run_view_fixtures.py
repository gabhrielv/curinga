"""The run's screens are tested on real views of the server (frontend/src/run/dev/fixtures.json) and
on the engine's own lists of deals, events, bosses and rules: a new one without its words or its
figure fails in the frontend's tests."""

from __future__ import annotations

import json
from typing import Any

import pytest

import scripts.run_view_fixtures as fixtures
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.state import RunPhase


@pytest.fixture(scope="module")
def built() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(fixtures.build())
    return data


def test_the_run_fixtures_are_what_the_engine_sends_now() -> None:
    hint = "run `uv run python -m scripts.run_view_fixtures`"
    assert fixtures.OUT.exists(), hint
    if fixtures.OUT.read_text() != fixtures.build():
        pytest.fail(f"frontend/src/run/dev/fixtures.json is out of date: {hint}", pytrace=False)


def test_there_is_a_view_of_every_phase_and_every_name(built: dict[str, Any]) -> None:
    phases = {view["phase"] for view in built["views"].values()}
    assert phases == {phase.value for phase in RunPhase}
    assert [b["id"] for b in built["catalog"]["benefits"]] == list(BENEFITS)
    assert built["catalog"]["prices"] == list(PRICES)
    assert len(built["catalog"]["ascension"]) == 10 and len(built["catalog"]["complications"]) == 10


def test_a_fight_comes_with_the_account_of_the_house(built: dict[str, Any]) -> None:
    assert set(built["houses"]) == {"start", "offer", "poor"}
    assert built["houses"]["offer"]["offer"] and built["houses"]["start"]["price"] is not None
    assert built["houses"]["poor"]["why_not"] == "limit"
