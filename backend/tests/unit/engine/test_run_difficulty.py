"""The run's difficulty is one file of numbers (app/engine/run/difficulty.py): changing one there
changes the run, and nothing else has to be touched."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.bots.blackjack import STYLES
from app.engine.bots.chess_levels import LEVELS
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
