from functools import cache

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.engine.blackjack.cards import hand_total, points
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import BlackjackConfig, EventsMode, Phase
from app.engine.bots.blackjack import decide
from app.engine.bots.blackjack_strategy import (
    best_ev,
    dealer_outcomes,
    dealer_outcomes_from,
    five_card_hit_ev,
    hand_value,
    hit_ev,
    split_ev,
    stand_ev,
    stand_ev_vs,
)

R = BlackjackRules()
RANKS = "A23456789T"
DRAW_P = {rank: 4 / 13 if rank == "T" else 1 / 13 for rank in RANKS}
# (target, dealer threshold): classic, moving target 19/25, drunk dealer 18/15
RULE_SETS = [(21, 17), (19, 15), (25, 21), (21, 18), (21, 15)]


def engine_dealer_outcomes(upcard: str, threshold: int, target: int) -> dict[int, float]:
    """Oracle: the dealer's final totals scored with the engine's own ``hand_total``."""

    @cache
    def walk(cards: tuple[str, ...]) -> dict[int, float]:
        total = hand_total(cards, target)[0]
        if total > target:
            return {target + 1: 1.0}
        if total >= threshold:
            return {total: 1.0}
        out: dict[int, float] = {}
        for rank, p in DRAW_P.items():
            for final, q in walk(tuple(sorted((*cards, rank)))).items():
                out[final] = out.get(final, 0.0) + p * q
        return out

    return walk((upcard,))


@pytest.mark.parametrize(("target", "threshold"), RULE_SETS)
def test_dealer_outcomes_count_aces_like_the_engine(target: int, threshold: int) -> None:
    for upcard in RANKS:
        expected = engine_dealer_outcomes(upcard, threshold, target)
        got = dealer_outcomes(points(upcard), threshold, target)
        assert set(got) == set(expected)
        assert all(got[k] == pytest.approx(v, abs=1e-12) for k, v in expected.items())


@given(
    ranks=st.lists(st.sampled_from(RANKS), min_size=1, max_size=8),
    target=st.integers(15, 31),
)
def test_hand_value_matches_the_engine(ranks: list[str], target: int) -> None:
    hard = sum(points(r) for r in ranks)
    aces = ranks.count("A")
    assert hand_value(hard, aces, target) == hand_total(ranks, target)[0]


def test_two_aces_are_22_under_target_25() -> None:
    assert hand_value(2, 2, 25) == 22
    assert hand_value(5, 2, 25) == 25


def test_classic_basic_strategy_spots() -> None:
    # hard 16 vs dealer 10 -> hit ; hard 12 vs 6 -> stand ; hard 20 -> stand
    assert hit_ev(16, 0, 10, 17, 21) > stand_ev(16, 10, 17, 21)
    assert stand_ev(12, 6, 17, 21) > hit_ev(12, 0, 6, 17, 21)
    assert stand_ev(20, 10, 17, 21) > hit_ev(20, 0, 10, 17, 21)


@pytest.mark.parametrize("match", range(40))
def test_bots_play_full_matches_with_legal_actions_only(match: int) -> None:
    cfg = BlackjackConfig(seats=4, total_rounds=10, events_mode=EventsMode.DRAFT)
    s = R.setup(cfg, match.to_bytes(16, "big"))
    steps = 0
    while s.phase is not Phase.OVER:
        steps += 1
        assert steps < 5000
        moved = False
        for seat in range(4):
            payload = decide(R.view(s, seat))
            if payload is not None:
                s = R.apply(s, R.parse_action(seat, payload)).state
                moved = True
                break
        assert moved, "no bot could move"


def test_dealer_outcomes_from_any_start() -> None:
    assert dealer_outcomes(10, 17, 21) == dealer_outcomes_from(10, 0, 17, 21)
    assert dealer_outcomes(1, 17, 21) == dealer_outcomes_from(1, 1, 17, 21)
    assert dealer_outcomes_from(17, 0, 17, 21) == {17: 1.0}  # a known 17 stands
    assert sum(dealer_outcomes_from(16, 0, 17, 21).values()) == pytest.approx(1.0)
    assert stand_ev_vs({17: 1.0}, 18, 21) == 1.0
    assert stand_ev_vs({17: 0.5, 22: 0.5}, 17, 21) == 0.5


def test_five_card_hit_ev_wins_on_any_fifth_card_that_fits() -> None:
    # 4 cards at 15 against a 4: a 5th card of 6 or less wins at once, anything else busts
    assert five_card_hit_ev(15, 0, 4, 1, 4, 17, 21) == pytest.approx(6 / 13 - 7 / 13)
    assert five_card_hit_ev(15, 0, 4, 2, 4, 17, 21) == pytest.approx(2 * 6 / 13 - 7 / 13)


def test_split_ev_is_twice_the_mean_best_of_one_card_plus_a_draw() -> None:
    draws = [(p, 1 / 13) for p in range(1, 10)] + [(10, 4 / 13)]
    expected = 2 * sum(q * best_ev(10 + p, int(p == 1), 6, 17, 21) for p, q in draws)
    assert split_ev(10, 6, 17, 21) == pytest.approx(expected)
