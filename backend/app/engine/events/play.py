"""Playing a chaos card from a hand: the card-level guard every game shares.

A game first applies its own timing rules (e.g. 21: between rounds, events on, not in the last
round), then calls these helpers. ``hand`` must be the acting seat's own hand, looked up by the
server from the authenticated seat (``owner``), never taken from the client.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, SeatId
from app.engine.events.catalog import Catalog, is_upgraded
from app.engine.events.hand import remove_at
from app.engine.events.scheduler import SchedulerState, announce_played, conflicts


def playable_indices(
    hand: Sequence[str],
    *,
    game: str,
    owner: SeatId,
    scheduler: SchedulerState,
    catalog: Catalog,
    game_state: Any,
) -> tuple[int, ...]:
    """Indexes of the cards in ``hand`` that belong to ``game``, conflict with no current event
    and pass their own ``can_play(game_state, owner)``."""
    out: list[int] = []
    for i, card_id in enumerate(hand):
        if not catalog.has(card_id):
            continue
        card = catalog.get(card_id)
        if card.game != game or conflicts(card, scheduler, owner):
            continue
        if card.can_play is not None and not card.can_play(game_state, owner):
            continue
        out.append(i)
    return tuple(out)


def card_choices(catalog: Catalog, card_id: str) -> tuple[int, ...]:
    """The choices a hand card asks for when played: an upgrade's ``choices``, else none."""
    upgrade = catalog.get(card_id).upgrade
    return upgrade.choices if is_upgraded(card_id) and upgrade is not None else ()


def play_from_hand(
    hand: Sequence[str],
    index: int,
    *,
    game: str,
    owner: SeatId,
    scheduler: SchedulerState,
    catalog: Catalog,
    game_state: Any,
    rng: Rng,
    secret_rng: Rng,
    choice: int = 0,
) -> tuple[SchedulerState, tuple[str, ...], tuple[Fact, ...]]:
    """Remove the card at ``index`` from ``hand`` and announce it for ``owner``; an upgraded
    id ("x+") plays the upgrade, with ``choice`` among its ``card_choices``.

    Returns (scheduler, hand without the card, facts). Raises ``CARD_NOT_PLAYABLE`` when the
    index is outside the hand or the card fails the guard of ``playable_indices``, and
    ``ILLEGAL_ACTION`` for a choice the card does not offer (any choice but 0 on a card that
    asks for none).
    """
    allowed = playable_indices(
        hand, game=game, owner=owner, scheduler=scheduler, catalog=catalog, game_state=game_state
    )
    if index not in allowed:
        raise EngineError("CARD_NOT_PLAYABLE", "that card cannot be played now")
    choices = card_choices(catalog, hand[index])
    if (choice not in choices) if choices else choice != 0:
        raise EngineError("ILLEGAL_ACTION", "that card does not offer that choice")
    card_id, rest = remove_at(tuple(hand), index)
    scheduler, announced = announce_played(
        scheduler,
        catalog.get(card_id),
        owner,
        rng,
        secret_rng,
        game_state,
        upgraded=is_upgraded(card_id),
        choice=choice,
    )
    return scheduler, rest, (Fact("card_played", {"seat": owner, "card_id": card_id}), announced)
