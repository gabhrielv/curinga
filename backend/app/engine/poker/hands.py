"""Poker hand evaluation: the best five of up to eight cards, with an optional wild card.

Cards are 2-char strings, rank in ``23456789TJQKA`` and suit in ``SHDC`` (as in the 21). A hand's
strength is a ``key``: ``(category, *tiebreak values)``, and Python's tuple order is the poker
order. Keys are computed by counting ranks and suits directly (about 15 us for seven cards, fast
enough for the bots' simulations); ``best_five`` brute-forces the 21 five-card combinations only
to name the cards shown at a showdown.

A wild card (``Coringa temporário``) stands for any card, duplicates included, so five of a kind
exists and ranks above a straight flush. A flush still needs five different ranks: the wild card
completes it with a rank the suit is missing.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from enum import IntEnum
from itertools import combinations

RANKS = "23456789TJQKA"
SUITS = "SHDC"
VALUE = {rank: index + 2 for index, rank in enumerate(RANKS)}
Key = tuple[int, ...]


class Category(IntEnum):
    HIGH_CARD = 0
    PAIR = 1
    TWO_PAIR = 2
    THREE_OF_A_KIND = 3
    STRAIGHT = 4
    FLUSH = 5
    FULL_HOUSE = 6
    FOUR_OF_A_KIND = 7
    STRAIGHT_FLUSH = 8
    FIVE_OF_A_KIND = 9

    @property
    def label(self) -> str:
        """Stable lowercase name used in views and translated by the frontend."""
        return self.name.lower()


def new_deck() -> tuple[str, ...]:
    return tuple(rank + suit for suit in SUITS for rank in RANKS)


def _straight_high(values: set[int] | dict[int, int]) -> int:
    """Highest value of the best straight among ``values`` (the ace also plays low), or 0."""
    run = 0
    for value in (14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1):
        if value in values or (value == 1 and 14 in values):
            run += 1
            if run == 5:
                return value + 4
        else:
            run = 0
    return 0


def _key(cards: Sequence[str]) -> Key:
    """Key of the best five among ``cards`` (1 to 8 cards, duplicates allowed, no wild)."""
    counts: dict[int, int] = {}
    suits: dict[str, set[int]] = {}
    for card in cards:
        value = VALUE[card[0]]
        counts[value] = counts.get(value, 0) + 1
        suits.setdefault(card[1], set()).add(value)
    flush: list[int] = []
    for values in suits.values():
        if len(values) >= 5:
            high = _straight_high(values)
            if high:
                return (Category.STRAIGHT_FLUSH, high)
            flush = sorted(values, reverse=True)[:5]
    groups = sorted(counts.items(), key=lambda item: (item[1], item[0]), reverse=True)
    top, size = groups[0]
    if size >= 5:
        return (Category.FIVE_OF_A_KIND, top)
    if size == 4:
        return (Category.FOUR_OF_A_KIND, top, max((v for v in counts if v != top), default=0))
    if size == 3 and len(groups) > 1 and groups[1][1] >= 2:
        return (Category.FULL_HOUSE, top, groups[1][0])
    if flush:
        return (Category.FLUSH, *flush)
    high = _straight_high(counts)
    if high:
        return (Category.STRAIGHT, high)
    singles = sorted(counts, reverse=True)
    if size == 3:
        return (Category.THREE_OF_A_KIND, top, *[v for v in singles if v != top][:2])
    if size == 2:
        pairs = [v for v, n in groups if n == 2]
        if len(pairs) >= 2:
            kickers = [v for v in singles if v not in pairs[:2]][:1]
            return (Category.TWO_PAIR, pairs[0], pairs[1], *kickers)
        return (Category.PAIR, top, *[v for v in singles if v != top][:3])
    return (Category.HIGH_CARD, *singles[:5])


def _substitutes(others: Sequence[str]) -> list[str]:
    """Cards worth trying for a wild card: every rank, in the one suit that could make a flush
    (if any) and in the rarest suit (where the card can only count for its rank)."""
    count = {suit: sum(1 for c in others if c[1] == suit) for suit in SUITS}
    suits = [min(SUITS, key=lambda s: count[s])]
    flush_suit = max(SUITS, key=lambda s: count[s])
    if count[flush_suit] >= 4 and flush_suit not in suits:
        suits.append(flush_suit)
    return [rank + suit for suit in suits for rank in RANKS]


def hand_key(cards: Sequence[str], wild: str | None = None, wild2: str | None = None) -> Key:
    """Strength of the best five among ``cards``; ``wild`` (one of them) stands for any card, and
    so does ``wild2`` (a Coringa+'s second card). A suit counts only in a flush, so the second
    wild tries every rank in the rarest suit and in each suit that holds 3 or more of the other
    cards (with both wilds, 3 make a flush): the same best hand as all 52 codes."""
    if wild2 is not None and wild2 in cards and wild2 != wild:
        others = list(cards)
        others.remove(wild2)
        real = [c for c in others if c != wild]
        count = {suit: sum(1 for c in real if c[1] == suit) for suit in SUITS}
        suits = {min(SUITS, key=lambda s: count[s])} | {s for s in SUITS if count[s] >= 3}
        return max(
            hand_key([*others, rank + suit], wild) for suit in sorted(suits) for rank in RANKS
        )
    if wild is None or wild not in cards:
        return _key(cards)
    others = list(cards)
    others.remove(wild)
    return max(_key([*others, sub]) for sub in _substitutes(others))


@dataclass(frozen=True, slots=True)
class HandValue:
    key: Key
    best: tuple[str, ...]  # the five table cards that make the hand (the wild card as itself)
    # The card the wild stands for in ``best`` (None without a wild in it). Its rank always counts;
    # its suit only when the hand needs one (a flush), else it is the suit the evaluator tried.
    wild_as: str | None = None
    wild2_as: str | None = None  # the same for a Coringa+'s second card

    @property
    def category(self) -> Category:
        return Category(self.key[0])


def best_five(cards: Sequence[str], wild: str | None = None, wild2: str | None = None) -> HandValue:
    """The best hand and the five cards that make it (for the showdown)."""
    key = hand_key(cards, wild, wild2)
    for combo in combinations(cards, min(5, len(cards))):
        if hand_key(combo, wild, wild2) == key:
            if wild2 is None or wild2 not in combo or wild2 == wild:
                return HandValue(key, tuple(combo), _wild_value(combo, wild, key))
            others = list(combo)
            others.remove(wild2)
            for code in new_deck():  # the first code for the second wild that keeps the key
                if hand_key([*others, code], wild) == key:
                    first = _wild_value([*others, code], wild, key)
                    return HandValue(key, tuple(combo), first, code)
    raise AssertionError("unreachable: some five cards make the best hand")


def _wild_value(combo: Sequence[str], wild: str | None, key: Key) -> str | None:
    """The first card the wild may stand for in ``combo`` that gives the hand its ``key``."""
    if wild is None or wild not in combo:
        return None
    others = list(combo)
    others.remove(wild)
    return next(sub for sub in _substitutes(others) if _key([*others, sub]) == key)


def showdown_key(key: Key) -> Key:
    """A real hand's key at a showdown that has Degrau: a flag after the category (1: real)."""
    return (key[0], 1, *key[1:])


def stepped_key(key: Key, upgraded: bool) -> Key:
    """Degrau: the hand counts one category up, below a real hand of that category (flag 0), or
    above one with the upgrade (flag 2). Five of a kind has nothing above it and stays real."""
    if key[0] >= Category.FIVE_OF_A_KIND:
        return showdown_key(key)
    return (key[0] + 1, 2 if upgraded else 0, *key[1:])


def compare(a: Key, b: Key) -> int:
    """-1, 0 or 1 (a weaker, equal, stronger than b)."""
    return (a > b) - (a < b)
