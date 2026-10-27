"""Equity by simulation: deal the unknown cards many times and count how often we win.

Opponents get hands from a *range*: a starting-hand percentile width that fits what they did in
public (spec F2 §6.1). Hands outside the range are redrawn a few times, then accepted, so the
simulation never stalls on a range the remaining deck cannot fill. Every player is evaluated with
its own wild only, and one that played Três cartas gets three cards (spec F2 §6.3).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.engine.bots.poker_ranges import percentile
from app.engine.core.rng import Rng
from app.engine.poker.hands import hand_key, new_deck

DECK = new_deck()
REDRAWS = 12


@dataclass(frozen=True, slots=True)
class Opponent:
    width: float  # plays hands with a percentile up to this (1.0 = any two cards)
    known: tuple[str, ...] = ()  # a card we saw (the spy card)
    made: int = 0  # least hand category it holds on the current board (it bet after the flop)
    cards: int = 2  # hole cards it holds: 3 after Três cartas
    wild: str | None = None  # its own wild, a board card only it plays with


def _draw(rng: Rng, deck: list[str], taken: set[str]) -> str:
    if len(taken) >= len(DECK):
        raise ValueError("the deck has no card left to deal")
    while True:
        card = deck[rng.randbelow(len(deck))]
        if card not in taken:
            taken.add(card)
            return card


def equity(
    hole: Sequence[str],
    board: Sequence[str],
    opponents: Sequence[Opponent],
    rng: Rng,
    *,
    samples: int = 300,
    wild: str | None = None,
    inverted: bool = False,
) -> float:
    """Share of the pot we expect: 1 per win, 1/k per k-way tie, averaged over ``samples``.
    ``wild`` is my own wild; each opponent plays with its own."""
    if not opponents:
        return 1.0
    used = {*hole, *board, *(c for o in opponents for c in o.known)}
    deck = [c for c in DECK if c not in used]
    total = 0.0
    for _ in range(samples):
        taken = set(used)
        hands: list[tuple[str, ...]] = []
        for opp in opponents:
            cards = list(opp.known)
            pick: list[str] = []
            for attempt in range(REDRAWS + 1):
                pick = [_draw(rng, deck, taken) for _ in range(opp.cards - len(cards))]
                hand = [*cards, *pick]
                fits = percentile(hand) <= opp.width and (
                    not opp.made or hand_key([*hand, *board], opp.wild)[0] >= opp.made
                )
                if fits or attempt == REDRAWS:
                    break
                taken.difference_update(pick)
            hands.append((*cards, *pick))
        full = [*board, *(_draw(rng, deck, taken) for _ in range(5 - len(board)))]
        mine = hand_key([*hole, *full], wild)
        theirs = [hand_key([*h, *full], opp.wild) for h, opp in zip(hands, opponents, strict=True)]
        best = min(mine, *theirs) if inverted else max(mine, *theirs)
        if mine == best:
            total += 1 / (1 + sum(1 for k in theirs if k == best))
    return total / samples
