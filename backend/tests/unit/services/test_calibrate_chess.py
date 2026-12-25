"""The script that says how strong a level is (scripts/calibrate_chess.py)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.bots.chess_levels import LEVELS
from app.services.bots import BotRunner
from scripts.calibrate_chess import Pair, apart, game, pairs, told


def test_points_say_how_far_apart_two_players_are() -> None:
    assert apart(0.5) == 0
    assert apart(0.76) == pytest.approx(200, abs=5) and apart(0.24) == pytest.approx(-200, abs=5)
    assert apart(0) == pytest.approx(-apart(1)) and apart(1) < 1000  # nobody is infinitely better


def test_every_level_meets_the_one_below_and_the_first_one_the_next() -> None:
    assert pairs(None, None) == [
        Pair("beginner", "casual"),
        Pair("casual", "beginner"),
        Pair("club", "casual"),
        Pair("strong", "club"),
    ]
    assert pairs("club", "1320") == [Pair("club", 1320)]
    assert pairs("casual", None) == [Pair("casual", "beginner")]
    with pytest.raises(SystemExit):
        pairs("club", "nobody")


async def test_a_game_is_played_to_its_end_as_on_the_server(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name, level in LEVELS.items():
        monkeypatch.setitem(LEVELS, name, replace(level, budget=40, card_budget=400))
    runner = BotRunner(0)
    points = [(await game(Pair("club", "beginner"), n, runner)).points for n in range(2)]
    assert set(points) <= {0, 0.5, 1}


def test_what_it_says() -> None:
    line = told(Pair("beginner", "casual"), [0.0, 0.0, 0.0, 1.0], [0.1, 0.2])
    assert line.startswith("beginner against casual: 25% of 4 games, about 190 points below")
