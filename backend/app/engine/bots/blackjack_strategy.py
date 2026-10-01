"""Expected-value strategy for 21 under any target and dealer stand threshold.

Infinite-deck approximation: every draw is A..9 with p=1/13 and a ten-value card with p=4/13.
Results are cached per (target, threshold), so every chaos variant gets an exact table.

Hands are (hard, aces): the sum with every ace as 1, and how many aces it holds. Aces count as
11 one by one while that fits the target, exactly like the engine's ``hand_total`` (under a
target of 25, A+A is 22).
"""

from __future__ import annotations

from functools import cache

_DRAWS: tuple[tuple[int, float], ...] = (
    *((points, 1 / 13) for points in range(1, 10)),
    (10, 4 / 13),
)


def hand_value(hard: int, aces: int, target: int) -> int:
    total = hard
    while aces and total + 10 <= target:
        total += 10
        aces -= 1
    return total


@cache
def dealer_outcomes(upcard: int, threshold: int, target: int) -> dict[int, float]:
    """Probability of each dealer final total; key ``target + 1`` means bust."""

    @cache
    def walk(hard: int, aces: int) -> dict[int, float]:
        total = hand_value(hard, aces, target)
        if total > target:
            return {target + 1: 1.0}
        if total >= threshold:
            return {total: 1.0}
        out: dict[int, float] = {}
        for points, p in _DRAWS:
            for final, q in walk(hard + points, aces + (points == 1)).items():
                out[final] = out.get(final, 0.0) + p * q
        return out

    return walk(upcard, int(upcard == 1))


@cache
def stand_ev(player_total: int, upcard: int, threshold: int, target: int) -> float:
    if player_total > target:
        return -1.0
    ev = 0.0
    for final, p in dealer_outcomes(upcard, threshold, target).items():
        if final > target or final < player_total:
            ev += p
        elif final > player_total:
            ev -= p
    return ev


@cache
def best_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    """EV of playing optimally (hit or stand) from this hand."""
    total = hand_value(hard, aces, target)
    if total > target:
        return -1.0
    return max(
        stand_ev(total, upcard, threshold, target), hit_ev(hard, aces, upcard, threshold, target)
    )


@cache
def hit_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    ev = 0.0
    for points, p in _DRAWS:
        ev += p * best_ev(hard + points, aces + (points == 1), upcard, threshold, target)
    return ev


@cache
def double_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    ev = 0.0
    for points, p in _DRAWS:
        total = hand_value(hard + points, aces + (points == 1), target)
        ev += p * stand_ev(total, upcard, threshold, target)
    return 2 * ev
