"""Pots: side pots by layers of investment, uncalled bets, and splitting with odd chips."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from app.engine.core.types import SeatId


def side_pots(
    invested: Mapping[SeatId, int], live: Sequence[SeatId]
) -> list[tuple[int, tuple[SeatId, ...]]]:
    """Split everything invested into pots, one per all-in level of the ``live`` seats (those
    still in the hand). Folded chips feed the pots but are never eligible. Consecutive layers
    with the same eligible seats merge into one pot."""
    remaining = {seat: amount for seat, amount in invested.items() if amount > 0}
    pots: list[tuple[int, tuple[SeatId, ...]]] = []
    while remaining:
        contenders = sorted(seat for seat in remaining if seat in live)
        if not contenders:  # only folded chips left: they go to the last pot
            leftover = sum(remaining.values())
            if pots:
                amount, eligible = pots[-1]
                pots[-1] = (amount + leftover, eligible)
            break
        level = min(remaining[seat] for seat in contenders)
        amount = sum(min(value, level) for value in remaining.values())
        eligible = tuple(contenders)
        if pots and pots[-1][1] == eligible:
            pots[-1] = (pots[-1][0] + amount, eligible)
        else:
            pots.append((amount, eligible))
        remaining = {s: v - level for s, v in remaining.items() if v - level > 0}
    return pots


def uncalled(bets: Mapping[SeatId, int]) -> tuple[SeatId, int] | None:
    """The street's top bet beyond what anyone else matched: (seat, chips to give back)."""
    ranked = sorted(bets.items(), key=lambda item: item[1], reverse=True)
    if not ranked:
        return None
    top_seat, top = ranked[0]
    second = ranked[1][1] if len(ranked) > 1 else 0
    return (top_seat, top - second) if top > second else None


def split(amount: int, winners: Sequence[SeatId], button: SeatId, seats: int) -> dict[SeatId, int]:
    """Equal shares; odd chips go one by one to the winners closest to the left of the button."""
    share, odd = divmod(amount, len(winners))
    order = sorted(winners, key=lambda seat: (seat - button - 1) % seats)
    return {seat: share + (1 if i < odd else 0) for i, seat in enumerate(order)}
