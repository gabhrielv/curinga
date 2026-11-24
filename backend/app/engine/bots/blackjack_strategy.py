"""Expected-value strategy for 21 under any target and dealer stand threshold.

Infinite-deck approximation: every draw is A..9 with p=1/13 and a ten-value card with p=4/13.
Results are cached per (target, threshold), so every chaos variant gets an exact table.

Hands are (hard, aces): the sum with every ace as 1, and how many aces it holds. Aces count as
11 one by one while that fits the target, exactly like the engine's ``hand_total`` (under a
target of 25, A+A is 22).
"""

from __future__ import annotations

from collections.abc import Mapping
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
def dealer_outcomes_from(hard: int, aces: int, threshold: int, target: int) -> dict[int, float]:
    """Probability of each dealer final total from any start (the upcard alone, or both cards
    when Carta virada shows the hole card); key ``target + 1`` means bust."""
    total = hand_value(hard, aces, target)
    if total > target:
        return {target + 1: 1.0}
    if total >= threshold:
        return {total: 1.0}
    out: dict[int, float] = {}
    for points, p in _DRAWS:
        for final, q in dealer_outcomes_from(
            hard + points, aces + (points == 1), threshold, target
        ).items():
            out[final] = out.get(final, 0.0) + p * q
    return out


def dealer_outcomes(upcard: int, threshold: int, target: int) -> dict[int, float]:
    """Probability of each dealer final total from the upcard; key ``target + 1`` means bust."""
    return dealer_outcomes_from(upcard, int(upcard == 1), threshold, target)


def stand_ev_vs(dist: Mapping[int, float], total: int, target: int) -> float:
    """EV of standing on ``total`` against a dealer's final-total distribution."""
    if total > target:
        return -1.0
    ev = 0.0
    for final, p in dist.items():
        if final > target or final < total:
            ev += p
        elif final > total:
            ev -= p
    return ev


# The EVs below take the dealer's start as (d_hard, d_aces): the upcard, or both cards when the
# hole card is known. The upcard forms (stand_ev, hit_ev...) are the ones the bot uses blind.
@cache
def stand_ev_from(total: int, d_hard: int, d_aces: int, threshold: int, target: int) -> float:
    return stand_ev_vs(dealer_outcomes_from(d_hard, d_aces, threshold, target), total, target)


@cache
def best_ev_from(
    hard: int, aces: int, d_hard: int, d_aces: int, threshold: int, target: int
) -> float:
    """EV of playing optimally (hit or stand) from this hand."""
    total = hand_value(hard, aces, target)
    if total > target:
        return -1.0
    return max(
        stand_ev_from(total, d_hard, d_aces, threshold, target),
        hit_ev_from(hard, aces, d_hard, d_aces, threshold, target),
    )


@cache
def hit_ev_from(
    hard: int, aces: int, d_hard: int, d_aces: int, threshold: int, target: int
) -> float:
    ev = 0.0
    for points, p in _DRAWS:
        ev += p * best_ev_from(
            hard + points, aces + (points == 1), d_hard, d_aces, threshold, target
        )
    return ev


@cache
def double_ev_from(
    hard: int, aces: int, d_hard: int, d_aces: int, threshold: int, target: int
) -> float:
    ev = 0.0
    for points, p in _DRAWS:
        total = hand_value(hard + points, aces + (points == 1), target)
        ev += p * stand_ev_from(total, d_hard, d_aces, threshold, target)
    return 2 * ev


def stand_ev(player_total: int, upcard: int, threshold: int, target: int) -> float:
    return stand_ev_from(player_total, upcard, int(upcard == 1), threshold, target)


def best_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    """EV of playing optimally (hit or stand) from this hand."""
    return best_ev_from(hard, aces, upcard, int(upcard == 1), threshold, target)


def hit_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    return hit_ev_from(hard, aces, upcard, int(upcard == 1), threshold, target)


def double_ev(hard: int, aces: int, upcard: int, threshold: int, target: int) -> float:
    return double_ev_from(hard, aces, upcard, int(upcard == 1), threshold, target)


@cache
def five_card_hit_ev(
    hard: int, aces: int, cards: int, pays: int, upcard: int, threshold: int, target: int
) -> float:
    """EV of hitting a ``cards``-card hand under Regra dos cinco: a hand that reaches 5 cards at
    or under the target wins ``pays`` at once; before that, it plays on optimally."""
    ev = 0.0
    for points, p in _DRAWS:
        ev += p * _five_card_best(
            hard + points, aces + (points == 1), cards + 1, pays, upcard, threshold, target
        )
    return ev


def _five_card_best(
    hard: int, aces: int, cards: int, pays: int, upcard: int, threshold: int, target: int
) -> float:
    total = hand_value(hard, aces, target)
    if total > target:
        return -1.0
    if cards >= 5:
        return float(pays)
    stand = stand_ev(total, upcard, threshold, target)
    if total == target:  # the engine stands it
        return stand
    return max(stand, five_card_hit_ev(hard, aces, cards, pays, upcard, threshold, target))


@cache
def split_ev(card: int, upcard: int, threshold: int, target: int) -> float:
    """EV of splitting a pair of ``card`` (Divisão livre): two hands, each the card plus one
    draw, played on optimally (no resplit, no double)."""
    ev = 0.0
    for points, p in _DRAWS:
        ev += p * best_ev(card + points, int(card == 1) + (points == 1), upcard, threshold, target)
    return 2 * ev
