"""Hand evaluation: categories, tie-breaks, the wild card and five of a kind."""

from __future__ import annotations

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.poker.hands import Category, best_five, compare, hand_key, new_deck


def hand(text: str) -> list[str]:
    return text.split()


def cat(cards: str, wild: str | None = None) -> Category:
    return Category(hand_key(hand(cards), wild)[0])


@pytest.mark.parametrize(
    ("cards", "category"),
    [
        ("AS KD 9H 7C 4S 3D 2H", Category.HIGH_CARD),
        ("AS AD 9H 7C 4S 3D 2H", Category.PAIR),
        ("AS AD 9H 9C 4S 3D 2H", Category.TWO_PAIR),
        ("AS AD AH 9C 4S 3D 2H", Category.THREE_OF_A_KIND),
        ("AS 2D 3H 4C 5S 9D JH", Category.STRAIGHT),  # the wheel: the ace plays low
        ("TS JD QH KC AS 2D 3H", Category.STRAIGHT),
        ("2S 7S 9S JS KS AD AH", Category.FLUSH),
        ("AS AD AH 9C 9S 3D 2H", Category.FULL_HOUSE),
        ("AS AD AH 9C 9S 9D 2H", Category.FULL_HOUSE),  # two trips: the lower one is the pair
        ("AS AD AH AC 9S 3D 2H", Category.FOUR_OF_A_KIND),
        ("5S 6S 7S 8S 9S AD AH", Category.STRAIGHT_FLUSH),
        ("AH 2H 3H 4H 5H KD KC", Category.STRAIGHT_FLUSH),
    ],
)
def test_categories(cards: str, category: Category) -> None:
    assert cat(cards) is category


@pytest.mark.parametrize(
    ("stronger", "weaker"),
    [
        ("AS AD KH 7C 4S 3D 2H", "AS AD QH 7C 4S 3D 2H"),  # pair kicker
        ("KS KD QH QC 4S 3D 2H", "KS KD JH JC AS 3D 2H"),  # second pair beats the kicker
        ("KS KD QH QC 5S 5D 2H", "KS KD QH QC 4S 4D 3H"),  # a third pair still kicks: 5 > 4
        ("6S 2D 3H 4C 5S 9D JH", "AS 2D 3H 4C 5S 9D JH"),  # six-high straight beats the wheel
        ("AS KS 9S 7S 3S 2D 4H", "AS KS 9S 7S 2S 3D 4H"),  # flushes compare all five
        ("3S 3D 3H 2C 2S KD QH", "2S 2D 2H AC AS KD QH"),  # full house: trips first
        ("AS AD AH AC KS 3D 2H", "AS AD AH AC QS 3D 2H"),  # quads kicker
    ],
)
def test_tie_breaks(stronger: str, weaker: str) -> None:
    assert hand_key(hand(stronger)) > hand_key(hand(weaker))


def test_split_when_the_board_plays() -> None:
    board = hand("AS KS QH JD TC")
    assert compare(hand_key([*board, "2C", "3D"]), hand_key([*board, "4C", "5D"])) == 0


def test_fewer_than_five_cards_rank_what_they_have() -> None:
    assert cat("AS AD") is Category.PAIR
    assert hand_key(["AS", "KD"]) == (Category.HIGH_CARD, 14, 13)


def test_the_wild_card_makes_five_of_a_kind_above_a_straight_flush() -> None:
    assert cat("AS AD AH AC 7D 3C 2H", wild="7D") is Category.FIVE_OF_A_KIND
    assert hand_key(hand("AS AD AH AC 7D 3C 2H"), "7D") > hand_key(hand("TS JS QS KS AS 2D 3H"))


def test_the_wild_card_completes_straights_and_flushes() -> None:
    assert cat("5S 6S 7S 8S 2D KD QH", wild="2D") is Category.STRAIGHT_FLUSH
    assert cat("5S 6D 7H 8C 2D KD QH", wild="2D") is Category.STRAIGHT
    assert hand_key(hand("5S 6D 7H 8C 2D KD QH"), "2D") == (Category.STRAIGHT, 9)
    # a wild card in a flush takes the best rank the suit is missing: the ace, not a second king
    assert hand_key(hand("KS 9S 7S 4S 2D 3C 5H"), "2D") == (Category.FLUSH, 14, 13, 9, 7, 4)


def test_a_wild_card_that_is_not_among_the_cards_changes_nothing() -> None:
    cards = hand("AS AD 9H 7C 4S 3D 2H")
    assert hand_key(cards, "KH") == hand_key(cards)


def test_best_five_names_the_cards_including_the_wild_one() -> None:
    quint = best_five(hand("AS AD AH AC 7D 3C 2H"), wild="7D")
    assert quint.category is Category.FIVE_OF_A_KIND
    assert set(quint.best) == {"AS", "AD", "AH", "AC", "7D"}
    flush = best_five(hand("2S 7S 9S JS KS AD AH"))
    assert flush.category is Category.FLUSH and set(flush.best) == {"2S", "7S", "9S", "JS", "KS"}


def test_category_labels_are_the_view_names() -> None:
    assert Category.FIVE_OF_A_KIND.label == "five_of_a_kind"
    assert [c.label for c in Category][:3] == ["high_card", "pair", "two_pair"]


def test_new_deck_has_52_distinct_cards() -> None:
    assert len(set(new_deck())) == 52


def test_best_five_says_what_the_wild_stands_for() -> None:
    # Three aces and the wild: the wild is the fourth ace (its suit is only the evaluator's try).
    quads = best_five(hand("AS AH AD KC 2S 9H 7C"), wild="2S")
    assert quads.category is Category.FOUR_OF_A_KIND
    assert quads.wild_as is not None and quads.wild_as[0] == "A"
    # Four hearts and the wild: the flush needs the suit, so the wild is the ace of hearts.
    flush = best_five(hand("2H 7H 9H JH 3S KD 4C"), wild="3S")
    assert flush.category is Category.FLUSH
    assert flush.wild_as == "AH"


def test_best_five_has_no_wild_value_without_a_wild() -> None:
    assert best_five(hand("AS AH AD KC 2S 9H 7C")).wild_as is None
    # A wild that is not among the cards stands for nothing.
    assert best_five(hand("AS AH AD KC 2S 9H 7C"), wild="5D").wild_as is None


def _two_wilds_by_every_code(cards: list[str], wild: str, wild2: str) -> tuple[int, ...]:
    """The plain definition: every one of the 52 codes for the second wild."""
    others = list(cards)
    others.remove(wild2)
    return max(hand_key([*others, code], wild) for code in new_deck())


@given(st.lists(st.sampled_from(new_deck()), min_size=7, max_size=8, unique=True))
@settings(max_examples=60, deadline=None)
def test_two_wilds_search_only_the_codes_that_can_matter(cards: list[str]) -> None:
    """Coringa+: the second wild tries the rarest suit and the suits a flush could use, not all
    52 codes, and finds the same best hand."""
    wild, wild2 = cards[0], cards[1]
    assert hand_key(cards, wild, wild2) == _two_wilds_by_every_code(cards, wild, wild2)
