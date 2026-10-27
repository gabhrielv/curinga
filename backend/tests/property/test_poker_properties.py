"""Random No-Limit Hold'em matches: chips, raises, turns, determinism and termination."""

from __future__ import annotations

import random
from dataclasses import replace
from typing import Any

from hypothesis import event, given, settings
from hypothesis import strategies as st

from app.engine.bots.poker import ROTATION, decide
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.modes import EventsMode
from app.engine.poker.events import SPY_CARD, THREE_CARDS
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, Player, PokerConfig, PokerState, Street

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
    """Any legal bet; a Coringa played before the flop gets any of the flop's cards."""
    seat = R.pending_seats(state)[0]
    kinds = [k for k in R.legal_actions(state, seat) if k != "play_card"]
    kind = rng.choice(kinds)
    if kind == "choose_wild":
        return Action("choose_wild", seat, card=rng.choice(state.board))
    if kind == "raise":
        me = state.players[seat]
        return Action("raise", seat, amount=rng.randint(R.min_raise_to(state), me.bet + me.chips))
    return Action(kind, seat)  # type: ignore[arg-type]


def pick_with_cards(state: PokerState, rng: random.Random) -> Action:
    """Like ``pick``, but a seat holding a playable chaos card plays it half the time, with a
    valid choice for what it needs."""
    seat = R.pending_seats(state)[0]
    playable = R.playable_indices(state, seat)
    if not playable or rng.random() < 0.5:
        return pick(state, rng)
    index = rng.choice(playable)
    needs = R.card_needs(state, seat, index)
    card = rng.choice(needs["card"]) if "card" in needs else ""
    target = rng.choice(needs["target"]) if "target" in needs else -1
    return Action("play_card", seat, index=index, card=card, target=target)  # type: ignore[arg-type]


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


@settings(max_examples=25, deadline=None)
@given(config=configs, seed=st.binary(min_size=16, max_size=16), choices=st.integers(0, 2**32))
def test_chaos_cards_never_make_or_lose_chips_or_cards(
    config: PokerConfig, seed: bytes, choices: int
) -> None:
    """Spec F2 §9 (20/10): with cards played and chosen, chips are conserved, no card is ever
    dealt twice (Três cartas included), and the log replays the same match."""
    config = replace(config, events_mode=EventsMode.RANDOM)
    rng = random.Random(choices)
    state = R.setup(config, seed)
    total = chips(state)
    log: list[Action] = []
    played = chosen = 0
    held = False  # some seat held a chaos card at some point
    while state.phase is not Phase.OVER:
        action = pick_with_cards(state, rng)
        state = R.apply(state, action).state
        log.append(action)
        played += action.kind == "play_card"
        chosen += action.kind == "choose_wild"
        if state.phase is Phase.CHOOSING:  # a preflop Coringa holds the hand at the flop
            assert state.to_act is None and len(R.pending_seats(state)) == 1
        held = held or any(p.chaos_hand for p in state.players)
        assert chips(state) == total
        assert all(p.chips >= 0 for p in state.players)
        cards = [*state.board, *(card for p in state.players for card in p.hole)]
        assert len(cards) == len(set(cards)), "a card was dealt twice"
        assert len(log) < MAX_ACTIONS, "the match must end"
    assert held or state.hand_no < 3, "every seat still in gets a card at hand 3"
    assert R.apply_all(R.setup(config, seed), log) == state
    event(f"cards played: {min(played, 10)}{'+' if played > 10 else ''}")
    event(f"preflop wilds chosen: {min(chosen, 3)}{'+' if chosen > 3 else ''}")


def stack(p: Player) -> int:
    return p.chips + p.invested


@settings(max_examples=15, deadline=None)
@given(seats=st.integers(2, 6), seed=st.binary(min_size=16, max_size=16))
def test_bots_play_their_chaos_cards_only_as_the_spec_says(seats: int, seed: bytes) -> None:
    """Spec F2 §6.3, over whole bot matches with chaos on: a bot plays at most one card per turn,
    the Espiã and Três cartas only before the turn card, the Coringa and the inverted hand only
    with a stack below 60% of the biggest; chips and cards stay whole (three hole cards too)."""
    config = PokerConfig(
        seats=seats, hand_limit=30, hands_per_level=5, events_mode=EventsMode.RANDOM
    )
    state = R.setup(config, seed)
    total = chips(state)
    step = 0
    while state.phase is not Phase.OVER:
        seat = R.pending_seats(state)[0]
        rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
        payload = decide(R.view(state, seat), ROTATION[seat % len(ROTATION)], rng)
        assert payload is not None, "a pending bot always answers"
        action = R.parse_action(seat, payload)
        if action.kind == "play_card":
            me = state.players[seat]
            card = me.chaos_hand[action.index]
            now = len(state.history)
            assert not any(p.owner == seat and p.at == now for p in state.plays), "two in a turn"
            if card in (SPY_CARD, THREE_CARDS):
                assert state.street in (Street.PREFLOP, Street.FLOP), (
                    f"{card} on the {state.street}"
                )
            else:
                biggest = max(stack(p) for p in state.players if not p.eliminated)
                assert 5 * stack(me) < 3 * biggest, f"{card} played while not behind"
            event(f"bots played {card}")
        state = R.apply(state, action).state
        step += 1
        assert step < MAX_ACTIONS
        assert chips(state) == total
        cards = [*state.board, *(card for p in state.players for card in p.hole)]
        assert len(cards) == len(set(cards)), "a card was dealt twice"
