"""Random No-Limit Hold'em matches: chips, raises, turns, determinism and termination."""

from __future__ import annotations

import random
from typing import Any

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.core.types import EngineError
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState

R = PokerRules()
MAX_ACTIONS = 30_000
SECRET_KEYS = frozenset(
    {
        "deck",
        "deck_pos",
        "hole",
        "secret",
        "seed",
        "key",
        "deck_rng",
        "events_rng",
        "draft_rng",
        "secret_rng",
    }
)


def _keys(obj: Any) -> set[str]:
    if isinstance(obj, dict):
        return set(obj) | {key for value in obj.values() for key in _keys(value)}
    if isinstance(obj, list):
        return {key for value in obj for key in _keys(value)}
    return set()


def chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)


def pick(state: PokerState, rng: random.Random) -> Action:
    seat = R.pending_seats(state)[0]
    kinds = [k for k in R.legal_actions(state, seat) if k != "play_card"]
    kind = rng.choice(kinds)
    if kind == "raise":
        me = state.players[seat]
        return Action("raise", seat, amount=rng.randint(R.min_raise_to(state), me.bet + me.chips))
    if kind == "discard_card":
        return Action("discard_card", seat, index=0)
    return Action(kind, seat)  # type: ignore[arg-type]


def play(config: PokerConfig, seed: bytes, rng: random.Random) -> tuple[PokerState, list[Action]]:
    state = R.setup(config, seed)
    total = chips(state)
    log: list[Action] = []
    while state.phase is not Phase.OVER:
        assert R.pending_seats(state), "the action always returns to someone"
        action = pick(state, rng)
        before = state
        state = R.apply(state, action).state
        log.append(action)
        assert chips(state) == total
        assert all(p.chips >= 0 for p in state.players)
        if action.kind in ("raise", "all_in") and state.hand_no == before.hand_no:
            me = state.players[action.seat]
            raised_by = state.current_bet - before.current_bet
            assert raised_by >= before.min_raise or me.chips == 0
        assert len(log) < MAX_ACTIONS, "the match must end"
    return state, log


configs = st.builds(
    PokerConfig,
    seats=st.integers(2, 6),
    starting_chips=st.sampled_from([1000, 2000]),
    hand_limit=st.sampled_from([0, 30, 50]),
    hands_per_level=st.sampled_from([5, 10, 15]),
)


@settings(max_examples=40, deadline=None)
@given(config=configs, seed=st.binary(min_size=16, max_size=16), choices=st.integers(0, 2**32))
def test_random_matches_conserve_chips_and_end(
    config: PokerConfig, seed: bytes, choices: int
) -> None:
    state, _ = play(config, seed, random.Random(choices))
    outcome = R.outcome(state)
    assert outcome is not None
    assert sum(outcome.scores.values()) == config.seats * config.starting_chips
    if not config.hand_limit:
        assert sum(1 for p in state.players if not p.eliminated) == 1


@settings(max_examples=15, deadline=None)
@given(config=configs, seed=st.binary(min_size=16, max_size=16), choices=st.integers(0, 2**32))
def test_the_same_seed_and_log_replay_the_same_match(
    config: PokerConfig, seed: bytes, choices: int
) -> None:
    live, log = play(config, seed, random.Random(choices))
    assert R.apply_all(R.setup(config, seed), log) == live


@settings(max_examples=25, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), choices=st.integers(0, 2**32))
def test_views_never_leak_hole_cards_or_the_deck(seed: bytes, choices: int) -> None:
    rng = random.Random(choices)
    state = R.setup(PokerConfig(seats=4, hand_limit=30), seed)
    for _ in range(200):
        if state.phase is Phase.OVER:
            break
        for seat in range(4):
            view = R.view(state, seat)
            assert not _keys({k: v for k, v in view.items() if k != "you"}) & SECRET_KEYS
            assert view["you"]["hole"] == list(state.players[seat].hole)
            last = view["last_hand"]
            shown = {s["seat"] for s in last["shown"]} if last else set()
            assert shown <= {p.seat for p in state.players}
        state = R.apply(state, pick(state, rng)).state


@settings(max_examples=30, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), choices=st.integers(0, 2**32))
def test_raises_outside_the_limits_are_refused(seed: bytes, choices: int) -> None:
    rng = random.Random(choices)
    state = R.setup(PokerConfig(seats=3), seed)
    for _ in range(60):
        if state.phase is Phase.OVER:
            break
        seat = R.pending_seats(state)[0]
        me = state.players[seat]
        for bad in (R.min_raise_to(state) - 1, me.bet + me.chips + 1):
            try:
                R.apply(state, Action("raise", seat, amount=bad))
            except EngineError as exc:
                assert exc.code in ("ILLEGAL_ACTION", "NOT_YOUR_TURN")
            else:
                raise AssertionError(f"raise to {bad} was accepted")
        state = R.apply(state, pick(state, rng)).state
