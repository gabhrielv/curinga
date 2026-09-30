"""A player's hand of chaos cards (max 3). A 4th card always enters; an old one must go."""

from __future__ import annotations

from app.engine.core.types import EngineError

HAND_LIMIT = 3


def award(hand: tuple[str, ...], card_id: str) -> tuple[tuple[str, ...], bool]:
    """Returns the new hand and whether the owner must now discard one of the old cards."""
    new_hand = (*hand, card_id)
    return new_hand, len(new_hand) > HAND_LIMIT


def discard_old(hand: tuple[str, ...], index: int) -> tuple[str, ...]:
    """Discard one of the cards held before the newest one (the newest is protected)."""
    if len(hand) <= HAND_LIMIT:
        raise EngineError("ILLEGAL_ACTION", "no discard pending")
    if not 0 <= index < len(hand) - 1:
        raise EngineError("ILLEGAL_ACTION", "can only discard one of the older cards")
    return hand[:index] + hand[index + 1 :]


def remove_at(hand: tuple[str, ...], index: int) -> tuple[str, tuple[str, ...]]:
    """Remove the card at ``index`` to play it. Returns (card_id, new_hand)."""
    if not 0 <= index < len(hand):
        raise EngineError("CARD_NOT_PLAYABLE", "no such card in hand")
    return hand[index], hand[:index] + hand[index + 1 :]
