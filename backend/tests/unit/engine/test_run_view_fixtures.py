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


def test_the_stories_are_what_a_paper_is_told_on(built: dict[str, Any]) -> None:
    """Views one after the other, from real runs: the first whole, then only what changed."""
    told: dict[str, list[dict[str, Any]]] = {}
    for name, (first, *changes) in built["stories"].items():
        told[name] = [first]
        for changed in changes:
            assert changed and set(changed) <= set(first)
            told[name].append({**told[name][-1], **changed})
    assert set(told) == set(fixtures.STORIES)

    def signed(name: str) -> dict[str, Any]:
        before, after = (told[name][n]["deals"] for n in (-2, -1))
        (deal,) = [d for d in after if d["uid"] not in {b["uid"] for b in before}]
        return dict(deal)

    assert [view["phase"] for view in told["signed"][:3]] == ["deal"] * 3
    assert signed("signed")["price"] and signed("signed")["style"] is None
    assert told["lucky"][0]["paper"]["price"] and signed("lucky")["style"] == "clean"
    assert signed("lucky")["price"] is None
    assert len(told["full"][-1]["deals"]) == len(told["full"][-2]["deals"])
    assert [view["phase"] for view in told["bought"]] == ["shop", "deal", "deal", "shop"]
    ends = {name: views[-1] for name, views in told.items()}
    for name in ("win", "elite", "lose", "collected", "saved", "boss_lost", "paid", "freed"):
        assert told[name][0]["phase"] == "fight" and ends[name]["settled"]["lines"], name
        assert ends[name]["settled"]["after"] == ends[name]["debt"] or name == "win"
    assert ends["elite"]["phase"] == "deal" and ends["paid"]["phase"] == "share"
    assert ends["freed"]["won"] and not ends["boss_lost"]["won"] and not ends["collected"]["won"]
    assert "saved" in {line["kind"] for line in ends["saved"]["settled"]["lines"]}
    assert ends["dice"]["fichas"] != told["dice"][0]["fichas"]
    assert len(ends["inspector"]["deals"]) == len(told["inspector"][0]["deals"]) - 1


def test_a_fight_comes_with_the_account_of_the_house(built: dict[str, Any]) -> None:
    assert set(built["houses"]) == {"start", "offer", "poor"}
    assert built["houses"]["offer"]["offer"] and built["houses"]["start"]["price"] is not None
    assert built["houses"]["poor"]["why_not"] == "limit"
