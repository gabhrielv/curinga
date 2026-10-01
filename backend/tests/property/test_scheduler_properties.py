from hypothesis import example, given, settings
from hypothesis import strategies as st

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import (
    ActiveEvent,
    Catalog,
    ChaosCardDef,
    Rarity,
    Trigger,
    WhenPlayed,
)
from app.engine.events.scheduler import MAX_ACTIVE, SchedulerState, announce_played, boundary

# (duration, every-n trigger or 0 for "never", when_played). Long durations and frequent
# triggers fill both slots quickly, so queued instants behind waiting slot events get exercised.
card_specs = st.lists(
    st.tuples(st.integers(0, 6), st.integers(0, 2), st.sampled_from(list(WhenPlayed))),
    min_size=1,
    max_size=5,
)
# ("boundary", _, _) or ("play", card index, owner seat)
steps = st.lists(
    st.tuples(st.sampled_from(["boundary", "play"]), st.integers(0, 4), st.integers(0, 3)),
    max_size=60,
)


def among(event: ActiveEvent, events: tuple[ActiveEvent, ...]) -> bool:
    """Identity, not equality: a card re-announced at the same boundary equals the old copy."""
    return any(event is other for other in events)


def build(specs: list[tuple[int, int, WhenPlayed]]) -> Catalog:
    return Catalog(
        ChaosCardDef(
            id=f"c{i}",
            game="t",
            rarity=Rarity.COMMON,
            trigger=Trigger("every_n_turns", n=n) if n else Trigger("never"),
            duration=duration,
            when_played=when_played,
        )
        for i, (duration, n, when_played) in enumerate(specs)
    )


SLOT = (3, 1, WhenPlayed.SYMMETRIC)
GRANT = (0, 0, WhenPlayed.OWNER_BENEFITS)


@settings(max_examples=200, deadline=None)
@given(specs=card_specs, plan=steps, seed=st.binary(min_size=16, max_size=16))
@example(  # both slots taken and a slot event waiting when the instant is played
    specs=[SLOT, SLOT, SLOT, GRANT],
    plan=[("boundary", 0, 0)] * 3 + [("play", 3, 0), ("boundary", 0, 0)],
    seed=bytes(16),
)
def test_queue_rules_hold_at_every_boundary(
    specs: list[tuple[int, int, WhenPlayed]],
    plan: list[tuple[str, int, int]],
    seed: bytes,
) -> None:
    catalog = build(specs)
    cards = catalog.all()
    rng = Rng.from_seed(seed, "events")
    state = SchedulerState(pool=tuple(card.id for card in cards))

    def instant(event: ActiveEvent) -> bool:
        return catalog.get(event.card_id).duration == 0

    for kind, index, owner in plan:
        if kind == "play":
            try:
                state, _ = announce_played(state, cards[index % len(cards)], owner, rng)
            except EngineError as exc:
                assert exc.code == "CARD_NOT_PLAYABLE"
            continue
        result = boundary(state, [], catalog, rng)
        after = result.state
        # Events whose last turn just ended expire; the others lose one turn and stay.
        survivors = [e for e in state.active if e.remaining > 1]
        assert list(result.expired) == [e for e in state.active if e.remaining <= 1]
        assert len(after.active) <= MAX_ACTIVE
        assert not any(instant(e) for e in after.active)
        # Nothing activates at the boundary that announced it.
        assert all(among(e, state.pending) for e in result.activated)
        # Every instant announced before a boundary activates at that boundary.
        assert [e for e in state.pending if instant(e)] == [
            e for e in result.activated if instant(e)
        ]
        # Slot events leave the queue in announcement order; the rest keep their order.
        waiting = [e for e in state.pending if not instant(e)]
        left = [e for e in result.activated if not instant(e)]
        assert left == waiting[: len(left)]
        # Every waiting slot event that fits in the freed slots activates now.
        assert len(left) == min(len(waiting), MAX_ACTIVE - len(survivors))
        assert [(e.card_id, e.remaining) for e in after.active] == [
            (e.card_id, e.remaining - 1) for e in survivors
        ] + [(e.card_id, e.remaining) for e in left]
        kept = [e for e in after.pending if among(e, state.pending)]
        assert kept == waiting[len(left) :]
        # At most one new table-wide announcement per boundary, queued last.
        new = after.pending[len(kept) :]
        assert len(new) <= 1 and all(e.owner is None for e in new)
        state = after
