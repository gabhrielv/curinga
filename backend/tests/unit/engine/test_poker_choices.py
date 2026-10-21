"""The choices bots, timeouts and the takeover make for a chaos card (spec F2 §4): the Coringa takes
the board card that makes the best hand, the Espiã looks at whoever put in the most chips."""

from __future__ import annotations

from typing import Any

import pytest

from app.engine.poker.choices import best_wild, spy_target


def seat(n: int, invested: int = 0, chips: int = 1000, in_hand: bool = True) -> dict[str, Any]:
    return {"seat": n, "in_hand": in_hand, "invested": invested, "chips": chips}


def test_best_wild_and_spy_target() -> None:
    # 7D: four aces with a 2; 2S: four aces with a 7; AC: only three aces.
    assert best_wild(["AS", "AH"], ["7D", "AC", "2S"], ["7D", "AC", "2S"]) == "2S"
    # 2C, KH and QH each make the ten-high straight; 7S and 6D only a pair: the first best wins.
    board = ["7S", "6D", "2C", "KH", "QH"]
    assert best_wild(["9S", "8S"], board, board) == "2C"
    # Every king makes the same three kings: a tie goes to the first option.
    assert best_wild(["2C", "3D"], ["KS", "KH", "KD"], ["KD", "KS", "KH"]) == "KD"
    with pytest.raises(ValueError):
        best_wild(["2C", "3D"], [], [])

    # The most chips in the hand; the spy's own and a folded seat's never count.
    seats = [seat(0, 50), seat(1, 20), seat(2, 80, in_hand=False), seat(3, 100), seat(4, 20)]
    assert spy_target(seats, 3) == 0
    # Equal chips in the hand: the bigger stack.
    assert spy_target([seat(0, 20, 500), seat(1, 20, 900), seat(2)], 2) == 1
    # Equal on both: the first seat after the spy, around the table.
    assert spy_target([seat(0, 20), seat(1, 20), seat(2, 20), seat(3)], 1) == 2
    seats = [seat(0, 20), seat(1, in_hand=False), seat(2, 20), seat(3), seat(4, in_hand=False)]
    assert spy_target(seats, 3) == 0
    with pytest.raises(ValueError):
        spy_target([seat(0, 20), seat(1, in_hand=False)], 0)
