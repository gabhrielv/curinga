"""The fast evaluator agrees with brute force over every five-card combination."""

from __future__ import annotations

from itertools import combinations

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.poker.hands import _key, compare, hand_key, new_deck

DECK = new_deck()
seven = st.lists(st.sampled_from(DECK), min_size=7, max_size=7, unique=True)


def brute(cards: list[str]) -> tuple[int, ...]:
    return max(_key(list(combo)) for combo in combinations(cards, 5))


@settings(max_examples=1500, deadline=None)
@given(cards=seven)
def test_seven_card_key_equals_the_best_five_card_key(cards: list[str]) -> None:
    assert hand_key(cards) == brute(cards)


@settings(max_examples=60, deadline=None)
@given(cards=seven, wild_at=st.integers(0, 6))
def test_a_wild_card_is_worth_the_best_card_it_could_be(cards: list[str], wild_at: int) -> None:
    wild = cards[wild_at]
    others = [c for c in cards if c != wild]
    oracle = max(brute([*others, sub]) for sub in DECK)
    assert hand_key(cards, wild) == oracle


@settings(max_examples=500, deadline=None)
@given(cards=seven)
def test_the_best_of_seven_is_never_worse_than_any_five(cards: list[str]) -> None:
    best = hand_key(cards)
    assert all(hand_key(list(c)) <= best for c in combinations(cards, 5))


@settings(max_examples=500, deadline=None)
@given(a=seven, b=seven, c=seven)
def test_comparison_is_a_total_order(a: list[str], b: list[str], c: list[str]) -> None:
    ka, kb, kc = hand_key(a), hand_key(b), hand_key(c)
    assert compare(ka, kb) == -compare(kb, ka)
    if compare(ka, kb) >= 0 and compare(kb, kc) >= 0:
        assert compare(ka, kc) >= 0
