from functools import cache

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.engine.blackjack.cards import hand_total, points
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import BlackjackConfig, EventsMode, Phase
from app.engine.bots.blackjack import decide
from app.engine.bots.blackjack_strategy import dealer_outcomes, hand_value, hit_ev, stand_ev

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
