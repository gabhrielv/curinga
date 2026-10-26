"""Starting-hand strength: every two-card hand ranked by the Chen formula.

``percentile(cards)`` is 0.0 for the best hands (aces) and 1.0 for the worst (7-2 offsuit): the
share of the 1326 possible hands that are at least as good. A personality "plays 18% of hands"
by playing those with a percentile up to 0.18. Three hole cards (Três cartas) are as strong as
their best two.
"""

from __future__ import annotations

from collections.abc import Sequence
from functools import cache
from itertools import combinations

from app.engine.poker.hands import RANKS, VALUE

_HIGH = {14: 20, 13: 16, 12: 14, 11: 12}  # Chen points, doubled to stay in integers
_GAP = {0: 0, 1: 2, 2: 4, 3: 8}


def chen2(high: int, low: int, suited: bool) -> int:
    """Twice the Chen score of a starting hand (values 2..14, high >= low)."""
    score = _HIGH.get(high, high)
    if high == low:
        return max(10, 2 * score)
    gap = high - low - 1
    score += 4 if suited else 0
    score -= _GAP.get(gap, 10)
    if gap <= 1 and high < 12:
        score += 2
    return score


def _classes() -> list[tuple[int, int, bool, int]]:
    """(high, low, suited, combos) for the 169 kinds of starting hand."""
    values = [VALUE[r] for r in RANKS]
    out = []
    for high in values:
        for low in values:
            if low > high:
                continue
            if high == low:
                out.append((high, low, False, 6))
            else:
                out.append((high, low, True, 4))
                out.append((high, low, False, 12))
    return out


@cache
def _table() -> dict[tuple[int, int, bool], float]:
    ranked = sorted(_classes(), key=lambda c: (chen2(c[0], c[1], c[2]), c[0], c[1]), reverse=True)
    table: dict[tuple[int, int, bool], float] = {}
    seen = 0
    for high, low, suited, combos in ranked:
        seen += combos
        table[(high, low, suited)] = seen / 1326
    return table


def percentile(cards: Sequence[str]) -> float:
    if len(cards) > 2:
        return min(percentile(two) for two in combinations(cards, 2))
    a, b = VALUE[cards[0][0]], VALUE[cards[1][0]]
    high, low = max(a, b), min(a, b)
    return _table()[(high, low, high != low and cards[0][1] == cards[1][1])]


# Share of hands to shove when short, by effective stack in big blinds and by how many
# opponents are still to act (spec F2 §6.1: push-or-fold under ~12 big blinds).
_PUSH: tuple[tuple[int, tuple[float, float, float]], ...] = (
    (4, (0.85, 0.60, 0.45)),
    (7, (0.65, 0.40, 0.28)),
    (10, (0.50, 0.30, 0.20)),
    (12, (0.40, 0.24, 0.15)),
)
SHORT_STACK_BB = 12


def push_range(stack_bb: float, opponents_left: int) -> float:
    column = min(max(opponents_left, 1), 3) - 1
    for limit, shares in _PUSH:
        if stack_bb <= limit:
            return shares[column]
    return _PUSH[-1][1][column]
