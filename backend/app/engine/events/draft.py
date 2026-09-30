"""Draft meta-event: one random chaos card is put at stake mid-match; the winner keeps it."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.engine.core.rng import Pcg32


@dataclass(frozen=True, slots=True)
class DraftState:
    turn: int = 0  # boundary at which the stake is revealed; 0 = draft disabled
    stake: str | None = None


def plan_turn(rng: Pcg32, total_turns: int) -> int:
    """A boundary inside the middle third of a match with ``total_turns`` turns."""
    low = total_turns // 3 + 1
    high = max(low, (2 * total_turns) // 3)
    return low + rng.randbelow(high - low + 1)


def reveal(rng: Pcg32, card_ids: Sequence[str]) -> str:
    if not card_ids:
        raise ValueError("draft needs at least one card")
    return card_ids[rng.randbelow(len(card_ids))]
