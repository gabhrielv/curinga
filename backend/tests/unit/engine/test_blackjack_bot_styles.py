"""How a run's rival bets at the 21 (F4 spec §6.3): the difficulty is there, not in more chips."""

from typing import Any

import pytest

from app.engine.bots.blackjack import STYLES, decide


def view(
    chips: int, *others: int, round_no: int = 1, low: int = 10, rounds: int = 10
) -> dict[str, Any]:
    """Seat 1 is about to bet; the first of the others is the player, at seat 0."""
    stacks = [others[0], chips, *others[1:]]
    return {
        "round": round_no,
        "total_rounds": rounds,
        "seats": [{"seat": i, "chips": c, "eliminated": c < low} for i, c in enumerate(stacks)],
        "you": {"seat": 1, "legal": ["bet"], "bet_limits": {"min": low, "max": chips}},
    }


def bet(style: str | None, *args: int, **kw: int) -> int:
    payload = decide(view(*args, **kw), style)
    assert payload is not None
    assert payload["kind"] == "bet"
    amount: int = payload["amount"]
    return amount


def test_cautious_bets_five_percent() -> None:
    for style in ("cautious", None):  # None: the bot of the rooms
        assert bet(style, 1000, 1200) == 50
        assert bet(style, 1000, 3000, round_no=10) == 50
        assert bet(style, 100, 1000) == 10
        assert bet(style, 1390, 1000) == 60


def test_watchful_overtakes_on_the_last_round() -> None:
    assert bet("watchful", 800, 1000, round_no=9) == 40
    assert bet("watchful", 800, 1000, round_no=10) == 260
    assert bet("watchful", 990, 1000, round_no=10) == 100  # never less than it takes to matter
    assert bet("watchful", 200, 1000, round_no=10) == 200  # all it has
    assert bet("watchful", 1000, 800, round_no=10) == 50
    assert bet("watchful", 1000, 1000, round_no=10) == 50  # level is not behind


def test_sharp_covers_the_gap_in_the_last_three_rounds() -> None:
    assert bet("sharp", 1000, 800, round_no=9) == 50
    assert bet("sharp", 800, 1000, round_no=7) == 80
    for round_no in (8, 9, 10):
        assert bet("sharp", 800, 1000, round_no=round_no) == 260
    assert bet("sharp", 1000, 1000, round_no=10) == 100  # level: it wants to win


def test_the_gap_is_to_the_richest_seat() -> None:
    assert bet("sharp", 800, 700, 1100, round_no=10) == 360


@pytest.mark.parametrize("style", STYLES)
def test_every_bet_is_in_tens_and_inside_the_limits(style: str) -> None:
    for chips in (55, 75, 995, 1075):
        for low in (10, 50):
            for round_no in (1, 8, 10):
                amount = bet(style, chips, 2000, round_no=round_no, low=low)
                assert low <= amount <= chips
                assert amount % 10 == 0


def test_an_unknown_style_is_refused() -> None:
    with pytest.raises(ValueError):
        decide(view(1000, 1000), "reckless")
