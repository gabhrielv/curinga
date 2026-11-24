"""The choices a chaos card asks for, made the way the spec makes them for whoever does not choose
(spec F2 §4): the bots, a timeout and the takeover of an absent person.

- The Coringa takes the board card that gives its owner the best hand (ties: the first option).
- The Espiã looks at the opponent who put the most chips in the hand (ties: the bigger stack, then
  the first seat after the spy).

Both read only public data and the chooser's own cards, so a bot can call them on its view.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from app.engine.poker.hands import hand_key


def best_wild(
    hole: Sequence[str], board: Sequence[str], options: Sequence[str], wild: str | None = None
) -> str:
    """The option that, as the owner's wild, gives the highest ``hand_key`` of hole and board; with
    ``wild`` already chosen, the best second wild of a Coringa+."""
    if not options:
        raise ValueError("a wild needs at least one board card to choose from")
    cards = [*hole, *board]

    def strength(option: str) -> tuple[int, ...]:
        return hand_key(cards, wild, option) if wild is not None else hand_key(cards, option)

    best = options[0]
    best_key = strength(best)
    for option in options[1:]:
        key = strength(option)
        if key > best_key:
            best, best_key = option, key
    return best


def spy_target(seats: Sequence[Mapping[str, Any]], spy: int) -> int:
    """Among the view's seats in the hand other than ``spy``: the most ``invested``, then the most
    ``chips``, then the first seat after ``spy`` around the table."""
    count = len(seats)
    candidates = [s for s in seats if s["in_hand"] and s["seat"] != spy]
    if not candidates:
        raise ValueError("nobody else is in the hand to spy on")
    chosen = min(candidates, key=lambda s: (-s["invested"], -s["chips"], (s["seat"] - spy) % count))
    return int(chosen["seat"])
