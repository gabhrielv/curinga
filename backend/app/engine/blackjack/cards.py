"""Cards are 2-char strings: rank in A23456789TJQK + suit in SHDC (e.g. "AS", "TD")."""

from __future__ import annotations

from collections.abc import Sequence

RANKS = "A23456789TJQK"
SUITS = "SHDC"


def new_shoe(decks: int) -> tuple[str, ...]:
    return tuple(rank + suit for _ in range(decks) for suit in SUITS for rank in RANKS)


def points(card: str) -> int:
    rank = card[0]
    if rank == "A":
        return 1
    if rank in "TJQK":
        return 10
    return int(rank)


def hand_total(cards: Sequence[str], target: int) -> tuple[int, bool]:
    """Best total not above ``target`` when possible. Aces count 11 while that fits.

    Returns (total, soft) where soft means at least one ace is counted as 11.
    """
    total = sum(points(c) for c in cards)
    aces = sum(1 for c in cards if c[0] == "A")
    soft = False
    while aces and total + 10 <= target:
        total += 10
        aces -= 1
        soft = True
    return total, soft
