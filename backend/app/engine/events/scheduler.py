"""Event scheduler: triggers -> announce (1 turn ahead) -> activate -> expire.

Pure functions over an immutable ``SchedulerState``. The caller owns the live RNG.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, SeatId
from app.engine.events.catalog import (
    RARITY_WEIGHT,
    ActiveEvent,
    Catalog,
    ChaosCardDef,
    WhenPlayed,
)

MAX_ACTIVE = 2


@dataclass(frozen=True, slots=True)
class SchedulerState:
    pool: tuple[str, ...]  # card ids the scheduler may draw; empty = no random events
    turn: int = 0  # boundaries processed so far
    active: tuple[ActiveEvent, ...] = ()
    # Announced events. Instants activate at the next boundary; slot events leave in FIFO order.
    pending: tuple[ActiveEvent, ...] = ()


@dataclass(frozen=True, slots=True)
class BoundaryResult:
    state: SchedulerState
    activated: tuple[ActiveEvent, ...]
    expired: tuple[ActiveEvent, ...]
    facts: tuple[Fact, ...]


def _conflicts(card: ChaosCardDef, state: SchedulerState, owner: SeatId | None) -> bool:
    """A card conflicts with any current (active or announced) event it is incompatible with,
    and with another copy of itself. Exception: an ``owner_benefits`` instant card grants only
    its owner, so different owners may each queue their own copy (a table-wide copy drawn by
    the scheduler, ``owner=None``, already covers everyone)."""
    current = (*state.active, *state.pending)
    if card.incompatible_with & {e.card_id for e in current}:
        return True
    copies = [e for e in current if e.card_id == card.id]
    if not copies:
        return False
    per_owner = card.duration == 0 and card.when_played is WhenPlayed.OWNER_BENEFITS
    distinct_owners = owner is not None and all(
        e.owner is not None and e.owner != owner for e in copies
    )
    return not (per_owner and distinct_owners)


def _announce(card: ChaosCardDef, owner: SeatId | None, rng: Rng) -> ActiveEvent:
    params = dict(card.resolve(rng)) if card.resolve else {}
    return ActiveEvent(card_id=card.id, params=params, owner=owner, remaining=card.duration)


def boundary(
    state: SchedulerState, facts: Sequence[Fact], catalog: Catalog, rng: Rng
) -> BoundaryResult:
    """Process one event-turn boundary.

    1. expire active events whose duration ended;
    2. activate pending events in FIFO order while there is room; instant events never need
       room, so they never wait behind a queued event;
    3. evaluate triggers of the pool and announce at most one drawn event.
    """
    turn = state.turn + 1
    out: list[Fact] = []

    kept: list[ActiveEvent] = []
    expired: list[ActiveEvent] = []
    for event in state.active:
        left = event.remaining - 1
        if left <= 0:
            expired.append(event)
            out.append(Fact("event_expired", {"card_id": event.card_id}))
        else:
            kept.append(replace(event, remaining=left))

    activated: list[ActiveEvent] = []
    pending: list[ActiveEvent] = []  # slot events still waiting, in FIFO order
    for event in state.pending:
        instant = catalog.get(event.card_id).duration == 0
        if not instant:
            if pending or len(kept) >= MAX_ACTIVE:
                pending.append(event)
                continue
            kept.append(event)
        activated.append(event)
        out.append(Fact("event_activated", {"card_id": event.card_id, "owner": event.owner}))

    next_state = SchedulerState(
        pool=state.pool, turn=turn, active=tuple(kept), pending=tuple(pending)
    )

    fired = [
        catalog.get(card_id)
        for card_id in state.pool
        if catalog.get(card_id).trigger.fires(turn, facts)
    ]
    candidates = [card for card in fired if not _conflicts(card, next_state, None)]
    if candidates:
        pick = candidates[rng.weighted_index([RARITY_WEIGHT[c.rarity] for c in candidates])]
        event = _announce(pick, None, rng)
        next_state = replace(next_state, pending=(*next_state.pending, event))
        out.append(
            Fact(
                "event_announced", {"card_id": pick.id, "params": dict(event.params), "owner": None}
            )
        )

    return BoundaryResult(next_state, tuple(activated), tuple(expired), tuple(out))


def announce_played(
    state: SchedulerState, card: ChaosCardDef, owner: SeatId, rng: Rng
) -> tuple[SchedulerState, Fact]:
    """A player plays a chaos card from their hand: it is announced now and activates
    at the next boundary like any other event."""
    if _conflicts(card, state, owner):
        raise EngineError("CARD_NOT_PLAYABLE", f"{card.id} conflicts with a current event")
    event = _announce(card, owner, rng)
    fact = Fact(
        "event_announced", {"card_id": card.id, "params": dict(event.params), "owner": owner}
    )
    return replace(state, pending=(*state.pending, event)), fact
