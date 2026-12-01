"""Cards are 2-char strings: rank in A23456789TJQK + suit in SHDC (e.g. "AS", "TD").

The Curinga's joker ("**") is dealt by the rules, never from the shoe."""

from __future__ import annotations

from collections.abc import Sequence

RANKS = "A23456789TJQK"
SUITS = "SHDC"
JOKER = "**"  # worth 1 to 11, whichever makes the best total (wave 1 spec §4.2, Curinga)


def new_shoe(decks: int) -> tuple[str, ...]:
    return tuple(rank + suit for _ in range(decks) for suit in SUITS for rank in RANKS)


def points(card: str) -> int:
    """A card's hard value (an ace is 1); a joker alone is worth nothing until a hand counts it."""
    if card == JOKER:
        return 0
    rank = card[0]
    if rank == "A":
        return 1
    if rank in "TJQK":
        return 10
    return int(rank)


def hand_total(cards: Sequence[str], target: int) -> tuple[int, bool]:
    """Best total not above ``target`` when possible. Aces count 11 while that fits.

    Returns (total, soft) where soft means at least one ace is counted as 11, or a joker as
    more than 1: the hand can still count lower.

    A joker counts 1 to 11. With every joker and ace at 1 (``low``), each total up to the one with
    all of them high is reachable, so the best is the target or the highest under it; when even
    ``low`` busts, that is the smallest bust.
    """
    jokers = sum(1 for c in cards if c == JOKER)
    total = sum(points(c) for c in cards)
    aces = sum(1 for c in cards if c[0] == "A")
    if jokers:
        low = total + jokers
        if low > target:
            return low, False
        best = min(target, low + 10 * (jokers + aces))
        return best, best > low
    soft = False
    while aces and total + 10 <= target:
        total += 10
        aces -= 1
        soft = True
    return total, soft


def joker_values(cards: Sequence[str], target: int) -> list[int]:
    """What each joker in ``cards`` counts now, in order, each 1 to 11: with the rest of the hand
    counted as ``hand_total`` counts it, they make the hand's total. The first joker takes as much
    as fits. A hand that busts even with every joker at 1 reads 1 for each."""
    jokers = sum(1 for c in cards if c == JOKER)
    if not jokers:
        return []
    total = hand_total(cards, target)[0]
    if total > target:
        return [1] * jokers
    rest = hand_total([c for c in cards if c != JOKER], target - jokers)[0]
    left = total - rest
    values = []
    for k in range(jokers, 0, -1):
        value = max(1, min(11, left - (k - 1)))
        values.append(value)
        left -= value
    return values
