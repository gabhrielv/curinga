"""The chaos clock: every card draws through one random trigger whose chance ramps up."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import BlackjackConfig, EventsMode
from app.engine.catalog import CATALOG
from app.engine.core.rng import Rng
from app.engine.events.catalog import Catalog, ChaosCardDef, Rarity, Trigger, WhenPlayed
from app.engine.events.scheduler import SchedulerState, announce_played, boundary, clock_hits


def card(i: int, duration: int = 1) -> ChaosCardDef:
    return ChaosCardDef(
        id=f"r{i}",
        game="t",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=duration,
        when_played=WhenPlayed.SYMMETRIC,
    )


# Twelve cards: some card is always free to announce, so every clock hit becomes an announcement.
POOL = Catalog(card(i) for i in range(12))
IDS = tuple(c.id for c in POOL.all())


def seed(n: int) -> bytes:
    return n.to_bytes(16, "big")


def test_the_clock_starts_at_ten_percent_and_always_hits_on_the_tenth_quiet_boundary() -> None:
    hits = [clock_hits(Rng.from_seed(seed(n), "events"), 0) for n in range(4000)]
    assert 0.08 < sum(hits) / len(hits) < 0.12
    assert all(clock_hits(Rng.from_seed(seed(n), "events"), 9) for n in range(200))
    assert all(clock_hits(Rng.from_seed(seed(n), "events"), 30) for n in range(200))


def test_a_drawn_announcement_resets_the_clock_and_a_quiet_boundary_advances_it() -> None:
    state = SchedulerState(pool=IDS, quiet=9)  # the 10th boundary: certain to hit
    result = boundary(state, [], POOL, Rng.from_seed(seed(1), "events"))
    assert len(result.state.pending) == 1 and result.state.quiet == 0
    quiet = SchedulerState(pool=IDS, quiet=3)
    for n in range(100):
        out = boundary(quiet, [], POOL, Rng.from_seed(seed(n), "events")).state
        assert out.quiet == (0 if out.pending else 4)


def test_without_draw_the_boundary_rolls_nothing_but_still_activates_and_expires() -> None:
    played, _ = announce_played(
        SchedulerState(pool=IDS), POOL.get("r0"), 0, Rng.from_seed(seed(2), "events")
    )
    state = SchedulerState(pool=IDS, pending=played.pending, quiet=9)
    rng = Rng.from_seed(seed(3), "events")
    before = rng.snapshot()
    result = boundary(state, [], POOL, rng, draw=False)
    assert rng.snapshot() == before  # not a single draw from the public stream
    assert [e.card_id for e in result.activated] == ["r0"] and result.state.pending == ()
    assert result.state.quiet == 9
    later = boundary(result.state, [], POOL, rng, draw=False)
    assert [e.card_id for e in later.expired] == ["r0"]


def test_a_card_played_from_a_hand_neither_resets_the_clock_nor_uses_the_draw() -> None:
    state = SchedulerState(pool=IDS, quiet=9)
    played, _ = announce_played(state, POOL.get("r0"), 1, Rng.from_seed(seed(4), "events"))
    assert played.quiet == 9
    result = boundary(played, [], POOL, Rng.from_seed(seed(5), "events"))
    drawn = [e for e in result.state.pending if e.owner is None]
    assert len(drawn) == 1 and result.state.quiet == 0  # the clock still drew its own card


def test_an_empty_pool_never_rolls() -> None:
    rng = Rng.from_seed(seed(6), "events")
    before = rng.snapshot()
    result = boundary(SchedulerState(pool=()), [], POOL, rng)
    assert rng.snapshot() == before and result.state.quiet == 1


@pytest.mark.parametrize(
    ("turns", "mean", "low", "high"),
    [
        (10, 2.2, 1, 3),  # 21 · 10 rounds
        (15, 3.6, 2, 5),
        (20, 4.9, 4, 6),
        (30, 7.7, 6, 9),  # poker · 30 hands
        (50, 13.1, 11, 15),
    ],
)
def test_announcements_per_match_follow_the_spec_table(
    turns: int, mean: float, low: int, high: int
) -> None:
    """Spec F2 §5: one boundary per turn, none drawn at the start of the last turn."""
    counts: list[int] = []
    for n in range(2000):
        rng = Rng.from_seed(seed(n), "events")
        state = SchedulerState(pool=IDS)
        announced = 0
        for turn in range(1, turns + 1):
            result = boundary(state, [], POOL, rng, draw=turn < turns)
            announced += sum(1 for f in result.facts if f.name == "event_announced")
            state = result.state
        counts.append(announced)
    counts.sort()
    assert abs(sum(counts) / len(counts) - mean) < 0.15
    assert counts[len(counts) // 10] >= low and counts[(9 * len(counts)) // 10] <= high


def test_a_slower_clock_after_a_grace_never_draws_early_then_climbs_by_five_percent() -> None:
    """Spec F3 §4.1: chess draws nothing at boundaries 1 to 5, then 5% more per quiet one."""
    rng = Rng.from_seed(seed(7), "events")
    before = rng.snapshot()
    state = SchedulerState(pool=IDS, clock_steps=20, grace=5)
    for _ in range(5):
        state = boundary(state, [], POOL, rng).state
    assert rng.snapshot() == before  # no roll at all inside the grace
    assert state.turn == 5 and state.quiet == 0 and state.pending == ()
    hits = [clock_hits(Rng.from_seed(seed(n), "events"), 0, 20) for n in range(4000)]
    assert 0.035 < sum(hits) / len(hits) < 0.065
    assert not all(clock_hits(Rng.from_seed(seed(n), "events"), 18, 20) for n in range(400))
    assert all(clock_hits(Rng.from_seed(seed(n), "events"), 19, 20) for n in range(200))


@pytest.mark.parametrize(
    ("turns", "mean", "low", "high"),
    [(20, 2.6, 2, 4), (40, 6.3, 5, 8), (60, 10.1, 8, 12)],
)
def test_announcements_per_chess_match_follow_the_spec(
    turns: int, mean: float, low: int, high: int
) -> None:
    """Spec F3 §2, decision 4: about 6 announcements in 40 full moves."""
    counts: list[int] = []
    for n in range(2000):
        rng = Rng.from_seed(seed(n), "events")
        state = SchedulerState(pool=IDS, clock_steps=20, grace=5)
        announced = 0
        for _ in range(turns):
            result = boundary(state, [], POOL, rng)
            announced += sum(1 for f in result.facts if f.name == "event_announced")
            state = result.state
        counts.append(announced)
    counts.sort()
    assert abs(sum(counts) / len(counts) - mean) < 0.15
    assert counts[len(counts) // 10] >= low and counts[(9 * len(counts)) // 10] <= high


def test_the_defaults_keep_the_21_and_poker_clock() -> None:
    state = SchedulerState(pool=IDS)
    assert (state.clock_steps, state.grace) == (10, 0)


def test_every_21_card_now_uses_the_random_trigger() -> None:
    assert {c.trigger.kind for c in CATALOG.for_game("blackjack")} == {"random"}


def test_the_21_never_announces_at_the_start_of_its_last_round() -> None:
    rules = BlackjackRules()
    one = BlackjackConfig(seats=2, total_rounds=1, events_mode=EventsMode.RANDOM)
    for n in range(200):
        state = rules.setup(one, seed(n))
        assert state.scheduler.pending == () and state.scheduler.quiet == 0
    two = replace(one, total_rounds=2)
    rolled = [rules.setup(two, seed(n)).scheduler for n in range(400)]
    assert all(s.quiet == (0 if s.pending else 1) for s in rolled)
    assert 0.05 < sum(1 for s in rolled if s.pending) / len(rolled) < 0.16
