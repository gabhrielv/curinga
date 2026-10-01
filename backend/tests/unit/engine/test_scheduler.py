import pytest

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact
from app.engine.events.catalog import (
    ActiveEvent,
    Catalog,
    ChaosCardDef,
    Rarity,
    Trigger,
    WhenPlayed,
)
from app.engine.events.scheduler import MAX_ACTIVE, SchedulerState, announce_played, boundary


def card(
    card_id: str,
    n: int = 1,
    duration: int = 2,
    when_played: WhenPlayed = WhenPlayed.SYMMETRIC,
    **kw: object,
) -> ChaosCardDef:
    return ChaosCardDef(
        id=card_id,
        game="t",
        rarity=Rarity.COMMON,
        duration=duration,
        when_played=when_played,
        **{"trigger": Trigger("every_n_turns", n=n), **kw},  # type: ignore[arg-type]
    )


def rng() -> Rng:
    return Rng.from_seed(b"s" * 16, "events")


def test_announce_then_activate_next_boundary_then_expire() -> None:
    catalog = Catalog([card("a", n=1, duration=2)])
    r = rng()
    first = boundary(SchedulerState(pool=("a",)), [], catalog, r)
    assert [e.card_id for e in first.state.pending] == ["a"] and not first.state.active
    assert [f.name for f in first.facts] == ["event_announced"]
    second = boundary(first.state, [], catalog, r)
    assert [e.card_id for e in second.activated] == ["a"]
    assert second.state.active[0].remaining == 2
    third = boundary(second.state, [], catalog, r)
    assert third.state.active[0].remaining == 1
    fourth = boundary(third.state, [], catalog, r)
    assert [e.card_id for e in fourth.expired] == ["a"]


def test_never_more_than_two_active_and_queue_waits() -> None:
    catalog = Catalog([card(c, n=1, duration=5) for c in "abc"])
    state = SchedulerState(pool=("a", "b", "c"))
    r = rng()
    for _ in range(8):
        state = boundary(state, [], catalog, r).state
        assert len(state.active) <= MAX_ACTIVE
    assert len(state.active) == MAX_ACTIVE and len(state.pending) == 1


def test_instant_events_activate_without_taking_a_slot() -> None:
    catalog = Catalog([card("long", n=1, duration=9), card("zap", n=1, duration=0)])
    state = SchedulerState(pool=(), active=(), pending=())
    r = rng()
    state, _ = announce_played(state, catalog.get("zap"), owner=0, rng=r)
    result = boundary(state, [], catalog, r)
    assert [e.card_id for e in result.activated] == ["zap"]
    assert result.state.active == ()


def test_incompatible_or_duplicate_cards_are_not_announced_or_played() -> None:
    a = card("a", n=1, duration=5, incompatible_with=frozenset({"b"}))
    b = card("b", n=1, duration=5, incompatible_with=frozenset({"a"}))
    catalog = Catalog([a, b])
    r = rng()
    state = boundary(SchedulerState(pool=("a", "b")), [], catalog, r).state
    announced = state.pending[0].card_id
    other = "b" if announced == "a" else "a"
    with pytest.raises(EngineError) as exc:
        announce_played(state, catalog.get(other), owner=1, rng=r)
    assert exc.value.code == "CARD_NOT_PLAYABLE"
    with pytest.raises(EngineError):
        announce_played(state, catalog.get(announced), owner=1, rng=r)


def test_on_fact_trigger_uses_facts_of_the_finished_turn() -> None:
    bust = ChaosCardDef(
        id="d",
        game="t",
        rarity=Rarity.COMMON,
        trigger=Trigger("on_fact", fact="player_busted"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
    )
    catalog = Catalog([bust])
    quiet = boundary(SchedulerState(pool=("d",)), [], catalog, rng())
    assert not quiet.state.pending
    loud = boundary(SchedulerState(pool=("d",)), [Fact("player_busted")], catalog, rng())
    assert loud.state.pending[0].card_id == "d"


def test_instant_events_skip_the_queue_while_slot_events_stay_fifo() -> None:
    catalog = Catalog([*(card(c, duration=5) for c in "abcd"), card("zap", duration=0)])

    def ev(card_id: str) -> ActiveEvent:
        return ActiveEvent(card_id, {}, None, catalog.get(card_id).duration)

    full = SchedulerState(pool=(), active=(ev("a"), ev("b")), pending=(ev("c"), ev("zap")))
    result = boundary(full, [], catalog, rng())
    assert [e.card_id for e in result.activated] == ["zap"]
    assert [e.card_id for e in result.state.pending] == ["c"]

    one_slot = SchedulerState(pool=(), active=(ev("a"),), pending=(ev("c"), ev("zap"), ev("d")))
    result = boundary(one_slot, [], catalog, rng())
    assert [e.card_id for e in result.activated] == ["c", "zap"]
    assert [e.card_id for e in result.state.active] == ["a", "c"]
    assert [e.card_id for e in result.state.pending] == ["d"]


def owners(events: tuple[ActiveEvent, ...]) -> list[tuple[str, int | None]]:
    return [(e.card_id, e.owner) for e in events]


def test_each_owner_may_play_their_own_owner_benefits_instant_card() -> None:
    grant = card("grant", duration=0, when_played=WhenPlayed.OWNER_BENEFITS)
    catalog = Catalog([grant])
    state, _ = announce_played(SchedulerState(pool=()), grant, owner=0, rng=rng())
    state, _ = announce_played(state, grant, owner=1, rng=rng())
    assert owners(state.pending) == [("grant", 0), ("grant", 1)]
    with pytest.raises(EngineError) as exc:
        announce_played(state, grant, owner=1, rng=rng())  # one copy per owner
    assert exc.value.code == "CARD_NOT_PLAYABLE"
    assert owners(boundary(state, [], catalog, rng()).activated) == [("grant", 0), ("grant", 1)]


@pytest.mark.parametrize(
    ("duration", "when_played"),
    [(0, WhenPlayed.SYMMETRIC), (2, WhenPlayed.OWNER_BENEFITS), (2, WhenPlayed.SYMMETRIC)],
)
def test_other_cards_block_duplicates_from_any_owner(
    duration: int, when_played: WhenPlayed
) -> None:
    other = card("other", duration=duration, when_played=when_played)
    state, _ = announce_played(SchedulerState(pool=()), other, owner=0, rng=rng())
    with pytest.raises(EngineError) as exc:
        announce_played(state, other, owner=1, rng=rng())
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_a_table_wide_copy_blocks_owned_copies() -> None:
    grant = card("grant", n=1, duration=0, when_played=WhenPlayed.OWNER_BENEFITS)
    drawn = boundary(SchedulerState(pool=("grant",)), [], Catalog([grant]), rng()).state
    assert owners(drawn.pending) == [("grant", None)]  # drawn by the scheduler: everyone gains
    with pytest.raises(EngineError) as exc:
        announce_played(drawn, grant, owner=0, rng=rng())
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def secret_rng() -> Rng:
    return Rng.from_seed(b"s" * 16, "secret")


def test_hidden_values_come_from_the_secret_stream_and_stay_out_of_public_data() -> None:
    hidden = card(
        "hidden",
        resolve=lambda r: {"shown": r.randbelow(100)},
        resolve_secret=lambda r: {"offset": r.randbelow(1000)},
    )
    public = rng()
    state, fact = announce_played(
        SchedulerState(pool=()), hidden, owner=0, rng=public, secret_rng=secret_rng()
    )
    event = state.pending[0]
    assert event.secret == {"offset": secret_rng().randbelow(1000)}
    assert "offset" not in event.params and "offset" not in str(fact.data)
    only_public = rng()
    only_public.randbelow(100)
    assert public.snapshot() == only_public.snapshot()  # hidden draws never touch it


def test_boundary_draws_hidden_values_from_the_secret_stream() -> None:
    hidden = card("hidden", n=1, resolve_secret=lambda r: {"offset": r.randbelow(1000)})
    result = boundary(SchedulerState(pool=("hidden",)), [], Catalog([hidden]), rng(), secret_rng())
    assert result.state.pending[0].secret == {"offset": secret_rng().randbelow(1000)}
    assert all("offset" not in str(f.data) for f in result.facts)


def test_a_card_with_hidden_values_needs_the_secret_stream() -> None:
    hidden = card("hidden", n=1, resolve_secret=lambda r: {"offset": 1})
    with pytest.raises(ValueError, match="secret stream"):
        announce_played(SchedulerState(pool=()), hidden, owner=0, rng=rng())
    with pytest.raises(ValueError, match="secret stream"):
        boundary(SchedulerState(pool=("hidden",)), [], Catalog([hidden]), rng())


def test_private_facts_never_fire_triggers() -> None:
    bust = card("d", duration=1, trigger=Trigger("on_fact", fact="player_busted"))
    private = Fact("player_busted", public=False)
    assert not boundary(
        SchedulerState(pool=("d",)), [private], Catalog([bust]), rng()
    ).state.pending
