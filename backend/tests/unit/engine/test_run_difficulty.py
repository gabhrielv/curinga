"""The run's difficulty is one file of numbers (app/engine/run/difficulty.py): changing one there
changes the run, and nothing else has to be touched."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest

from app.engine.bots.blackjack import STYLES
from app.engine.bots.chess_levels import LEVELS
from app.engine.bots.run import wants
from app.engine.run import difficulty
from app.engine.run.bosses import BOSSES
from app.engine.run.fight import fight_spec, fight_terms
from app.engine.run.settlement import defeat_costs
from app.engine.run.signed import here
from tests.unit.engine.run_helpers import enter, on_the_way


def test_an_act_is_one_line(monkeypatch: pytest.MonkeyPatch) -> None:
    line = replace(difficulty.ACTS[0], card=700, defeat=9000, chess="club", chess_elite="strong")
    monkeypatch.setattr(difficulty, "ACTS", (line, *difficulty.ACTS[1:]))
    run, elite = enter(on_the_way("chess")), enter(on_the_way("elite chess"))
    stop = here(run)
    assert stop is not None
    assert fight_terms(run, stop).base == 700
    assert sum(cost["amount"] for cost in defeat_costs(run, stop)) == 9000
    assert [foe.style for foe in fight_spec(run).foes] == ["club"]
    assert [foe.style for foe in fight_spec(elite).foes] == ["strong"]


def test_every_name_in_the_file_is_one_that_exists() -> None:
    assert len(difficulty.ACTS) == 3
    for act in difficulty.ACTS:
        assert {act.chess, act.chess_elite} <= set(LEVELS) and act.rival in STYLES
    assert set(difficulty.BOSSES) == set(BOSSES)
    for name, line in difficulty.BOSSES.items():
        assert (line.chess is not None) == (BOSSES[name].game == "chess")
        assert (line.chips is None) == (BOSSES[name].game == "chess")


def test_any_chess_level_may_be_given_to_a_boss_or_an_act(monkeypatch: pytest.MonkeyPatch) -> None:
    def plays(**changes: Any) -> str:
        bosses = ("gravedigger", "", "")
        return fight_spec(enter(on_the_way(bosses=bosses, **changes))).foes[0].style

    monkeypatch.setitem(BOSSES, "gravedigger", replace(BOSSES["gravedigger"], chess="strong"))
    assert plays() == plays(complications=("harder",)) == "strong"
    monkeypatch.setitem(BOSSES, "gravedigger", replace(BOSSES["gravedigger"], chess="beginner"))
    assert [plays(complications=("harder",) * n) for n in range(4)] == [
        "beginner",
        "casual",  # made harder, it plays as the acts ahead do
        "club",
        "club",
    ]
    monkeypatch.setattr(difficulty, "ACTS", (replace(difficulty.ACTS[0], chess="club"),) * 3)
    assert plays() == "club"  # never worse than the first ordinary fight


def test_a_boss_gets_more_cards_in_the_fight_only_if_its_line_says_so(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for deals in (True, False):
        line = replace(difficulty.BOSSES["gravedigger"], deals=deals)
        monkeypatch.setitem(difficulty.BOSSES, "gravedigger", line)
        spec = fight_spec(enter(on_the_way(bosses=("gravedigger", "", ""), debt=20_000)))
        assert spec.config.duel.foe_deals is deals and spec.config.duel.foe_cards == 2
        # a careful player knows it as a boss either way, and pays what would be too much elsewhere
        house = {"why_not": None, "price": 10**6, "pay": ["debt"], "debt": 0, "limit": 10**9}
        assert wants("careful", spec)(house, 0)
        assert not wants("careful", fight_spec(enter(on_the_way("chess"))))(house, 0)
