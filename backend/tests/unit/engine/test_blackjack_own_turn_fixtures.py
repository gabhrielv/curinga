"""The own-turn views the 21 table is tested on are what the engine sends now, and each scenario
still shows the path it is named after."""

from __future__ import annotations

import json
from typing import Any

import pytest

import scripts.blackjack_own_turn_fixtures as fixtures

ME = fixtures.ME


@pytest.fixture(scope="module")
def scenarios() -> dict[str, dict[str, Any]]:
    data: dict[str, dict[str, Any]] = json.loads(fixtures.build())
    return data


def settled(sc: dict[str, Any]) -> dict[str, Any]:
    last: dict[str, Any] = sc["views"][-1]["last_round"]
    return last


def outcomes(sc: dict[str, Any], seat: int = ME) -> list[tuple[str, int]]:
    return [(h["outcome"], h["delta"]) for h in settled(sc)["seats"][seat]["hands"]]


def test_the_file_matches_what_the_engine_sends_now(scenarios: dict[str, Any]) -> None:
    hint = "run `uv run python -m scripts.blackjack_own_turn_fixtures`"
    assert fixtures.OUT.exists(), hint
    disk = json.loads(fixtures.OUT.read_text())
    stale = sorted(n for n in disk.keys() | scenarios.keys() if disk.get(n) != scenarios.get(n))
    if stale:  # no assert: pytest's diff of the whole file never finishes
        pytest.fail(f"own-turn.json is out of date in {stale}: {hint}", pytrace=False)


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("drunk_18", [("win", 50)]),
        ("drunk_15", [("win", 50)]),
        ("gala_split_choice", [("win", 100), ("win", 50)]),
        ("gala_win", [("win", 100)]),
        ("five_win", [("five_card", 50)]),
        ("joker_hit", [("win", 50)]),
        ("flag_mine_last", None),
        ("insurance_skipped", [("bust", -50)]),
        ("play_two_types", [("win", 100)]),
        ("last_round", [("win", 100)]),
    ],
)
def test_my_result(
    scenarios: dict[str, Any], name: str, expected: list[tuple[str, int]] | None
) -> None:
    sc = scenarios[name]
    if expected is None:
        assert outcomes(sc, 5) == [("surrender", -25)]
        assert [p["owner"] for p in settled(sc)["plays"]] == [5] and sc["views"][-1]["plays"] == []
    else:
        assert outcomes(sc) == expected


def test_the_limit_19_view(scenarios: dict[str, Any]) -> None:
    sc = scenarios["limit_19_table"]
    at = next(i for i, step in enumerate(sc["steps"]) if "play_card" in step)
    before, after = sc["views"][at - 1], sc["views"][at]
    totals = [[s["hands"][0]["total"] for s in v["seats"]] for v in (before, after)]
    assert totals[0][:3] == [21, 20, 17] and totals[1][:3] == [11, 20, 17]
    assert after["seats"][1]["hands"][0]["busted"] and (after["target"], before["target"]) == (
        19,
        21,
    )


def test_the_others_paths(scenarios: dict[str, Any]) -> None:
    def bot_play(name: str) -> tuple[str, int]:
        step = next(s for s in scenarios[name]["steps"] if "play_card" in s)
        seat, _, card, *_ = step.split(":")
        return card, int(seat)

    assert bot_play("drunk_bot") == (fixtures.DRUNK_DEALER, 0)
    assert bot_play("gala_bot") == (fixtures.GALA_ROUND, 1)
    assert bot_play("faceup_bot") == (fixtures.FACE_UP, 0)
    assert bot_play("flag_bot") == (fixtures.WHITE_FLAG, 0)
    assert all(v["dealer"]["hole_shown"] is None for v in scenarios["faceup_bot"]["views"])
    both = {e["id"] for v in scenarios["two_collective"]["views"] for e in v["events"]["active"]}
    assert both == {fixtures.DRUNK_DEALER, fixtures.MOVING_TARGET}


def test_the_new_cards_and_the_curse(scenarios: dict[str, Any]) -> None:
    dealt = scenarios["deal_round_2"]["views"]
    sizes = [[s["chaos_hand_size"] for s in v["seats"]] for v in (dealt[0], dealt[-1])]
    assert sizes == [[2, 0, 1, 0, 0, 0], [2, 1, 2, 1, 1, 1]]
    curse = scenarios["curse_three_rounds"]["views"]
    left = {v["round"]: [e["remaining"] for e in v["events"]["active"]] for v in curse}
    assert left == {3: [3], 4: [2], 5: [1], 6: [], 7: []}
    assert any(v["last_round"] and v["last_round"]["seats"][ME]["hands"][0]["toll"] for v in curse)


def test_four_hands_and_the_insurance(scenarios: dict[str, Any]) -> None:
    assert max(len(v["seats"][ME]["hands"]) for v in scenarios["free_split_4"]["views"]) == 4
    waiting = [
        v for v in scenarios["insurance_bust"]["views"] if v["you"]["legal"][-1:] == ["accept_bust"]
    ]
    assert [v["you"]["legal"] for v in waiting] == [["play_card", "accept_bust"]]
