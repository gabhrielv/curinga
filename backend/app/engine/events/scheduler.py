"""Event scheduler: triggers -> announce (1 turn ahead) -> activate -> expire.

Pure functions over an immutable ``SchedulerState``. The caller owns the live RNG.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Any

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
CLOCK_STEPS = 10  # 21 and poker: the chaos clock's chance grows by 1/10 per quiet boundary


@dataclass(frozen=True, slots=True)
class SchedulerState:
    pool: tuple[str, ...]  # card ids the scheduler may draw; empty = no random events
    turn: int = 0  # boundaries processed so far
    active: tuple[ActiveEvent, ...] = ()
    # Announced events. Instants activate at the next boundary; slot events leave in FIFO order.
    pending: tuple[ActiveEvent, ...] = ()
    quiet: int = 0  # boundaries since the last drawn announcement (or the start)
    clock_steps: int = CLOCK_STEPS  # the chance grows by 1/clock_steps per quiet boundary
    grace: int = 0  # the first ``grace`` boundaries never draw (chess keeps its opening clean)


@dataclass(frozen=True, slots=True)
class BoundaryResult:
    state: SchedulerState
    activated: tuple[ActiveEvent, ...]
    expired: tuple[ActiveEvent, ...]
    facts: tuple[Fact, ...]


def conflicts(card: ChaosCardDef, state: SchedulerState, owner: SeatId | None) -> bool:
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


def clock_hits(rng: Rng, quiet: int, steps: int = CLOCK_STEPS) -> bool:
    """The chaos clock: chance ``min(1, k / steps)`` at the k-th boundary since the last drawn
    announcement (with 10 steps: 10%, 20%... 100% at the 10th). One draw from the public stream
    per call."""
    k = quiet + 1
    return rng.randbelow(steps) < min(k, steps)


def _announce(
    card: ChaosCardDef,
    owner: SeatId | None,
    rng: Rng,
    secret_rng: Rng | None,
    game_state: Any = None,
    *,
    upgraded: bool = False,
    choice: int = 0,
) -> ActiveEvent:
    """Public params come from ``rng`` (everything it yields is published); hidden values come
    only from ``secret_rng``. A card may also read the game it is announced in (``resolve_on``).

    An upgraded card takes its upgrade's duration and resolvers where it sets them; with
    ``choices``, the player's ``choice`` gives the params in place of ``resolve``."""
    upgrade = card.upgrade if upgraded else None
    if upgraded and upgrade is None:
        raise ValueError(f"{card.id} has no upgrade")
    resolve = card.resolve
    resolve_on = card.resolve_on
    if upgrade is not None:
        resolve = upgrade.resolve or resolve
        resolve_on = upgrade.resolve_on or resolve_on
    if upgrade is not None and upgrade.choose is not None:
        params = dict(upgrade.choose(choice))
    else:
        params = dict(resolve(rng)) if resolve else {}
    if resolve_on is not None:
        if game_state is None:
            raise ValueError(f"{card.id} reads the game: pass the game state")
        params.update(resolve_on(rng, game_state))
    secret: dict[str, Any] = {}
    if card.resolve_secret is not None:
        if secret_rng is None:
            raise ValueError(f"{card.id} draws hidden values: pass the secret stream")
        secret = dict(card.resolve_secret(secret_rng))
    return ActiveEvent(
        card_id=card.id,
        params=params,
        owner=owner,
        remaining=card.duration_for(upgraded),
        secret=secret,
        upgraded=upgraded,
    )


def boundary(
    state: SchedulerState,
    facts: Sequence[Fact],
    catalog: Catalog,
    rng: Rng,
    secret_rng: Rng | None = None,
    *,
    draw: bool = True,
    game_state: Any = None,
) -> BoundaryResult:
    """Process one event-turn boundary.

    1. expire active events whose duration ended;
    2. activate pending events in FIFO order while there is room; instant events never need
       room, so they never wait behind a queued event; an event on hold waits one more;
    3. unless ``draw`` is False (no turn left for an announcement to reach) or the boundary is
       inside the state's ``grace``, evaluate the triggers of the pool against the finished
       turn's public facts, roll the chaos clock for the ``random`` cards, and announce at most
       one drawn event. Without a draw the clock does not advance.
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
        if event.hold:  # it waits one more boundary (chess: black's card)
            pending.append(replace(event, hold=event.hold - 1))
            continue
        instant = catalog.get(event.card_id).duration == 0
        if not instant:
            if pending or len(kept) >= MAX_ACTIVE:
                pending.append(event)
                continue
            kept.append(event)
        activated.append(event)
        out.append(Fact("event_activated", {"card_id": event.card_id, "owner": event.owner}))

    next_state = replace(state, turn=turn, active=tuple(kept), pending=tuple(pending))
    if not draw or turn <= state.grace:
        return BoundaryResult(next_state, tuple(activated), tuple(expired), tuple(out))

    cards = [catalog.get(card_id) for card_id in state.pool]
    fired = [card for card in cards if card.trigger.fires(turn, facts)]
    random_cards = [card for card in cards if card.trigger.kind == "random"]
    if random_cards and clock_hits(rng, state.quiet, state.clock_steps):
        fired += random_cards
    candidates = [card for card in fired if not conflicts(card, next_state, None)]
    if candidates:
        pick = candidates[rng.weighted_index([RARITY_WEIGHT[c.rarity] for c in candidates])]
        event = _announce(pick, None, rng, secret_rng, game_state)
        next_state = replace(next_state, pending=(*next_state.pending, event), quiet=0)
        out.append(
            Fact(
                "event_announced",
                {
                    "card_id": pick.id,
                    "params": dict(event.params),
                    "owner": None,
                    "upgraded": False,
                },
            )
        )
    else:
        next_state = replace(next_state, quiet=state.quiet + 1)

    return BoundaryResult(next_state, tuple(activated), tuple(expired), tuple(out))


def announce_played(
    state: SchedulerState,
    card: ChaosCardDef,
    owner: SeatId,
    rng: Rng,
    secret_rng: Rng | None = None,
    game_state: Any = None,
    *,
    upgraded: bool = False,
    choice: int = 0,
) -> tuple[SchedulerState, Fact]:
    """A player plays a chaos card from their hand: it is announced now and activates
    at the next boundary like any other event. ``upgraded`` plays its upgrade (``choice`` is
    the player's pick when the upgrade has ``choices``).

    Checks only conflicts with current events. Games call it through
    ``app.engine.events.play.play_from_hand``, which also checks the hand, the game and
    ``can_play``."""
    if conflicts(card, state, owner):
        raise EngineError("CARD_NOT_PLAYABLE", f"{card.id} conflicts with a current event")
    event = _announce(card, owner, rng, secret_rng, game_state, upgraded=upgraded, choice=choice)
    fact = Fact(
        "event_announced",
        {
            "card_id": card.id,
            "params": dict(event.params),
            "owner": owner,
            "upgraded": upgraded,
        },
    )
    return replace(state, pending=(*state.pending, event)), fact
