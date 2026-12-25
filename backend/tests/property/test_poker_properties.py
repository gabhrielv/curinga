"""Random No-Limit Hold'em matches: chips, raises, turns, determinism and termination."""

from __future__ import annotations

import random
from dataclasses import replace
from typing import Any

import pytest
from hypothesis import event, given, settings
from hypothesis import strategies as st

from app.engine.bots.poker import ROTATION, decide
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import base_id
from app.engine.events.modes import EventsMode
from app.engine.house import Duel, HouseTerms
from app.engine.poker.events import (
    BURN,
    GAG,
    INVERTED_HAND,
    SAFETY_NET,
    SPY_CARD,
    STEP_UP,
    SWAP,
    THREE_CARDS,
    WILD_CARD,
    XRAY,
)
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState, Street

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
    """Any legal bet."""
    seat = R.pending_seats(state)[0]
    kinds = [k for k in R.legal_actions(state, seat) if k != "play_card"]
    kind = rng.choice(kinds)
    if kind == "raise":
        me = state.players[seat]
        return Action("raise", seat, amount=rng.randint(R.min_raise_to(state), me.bet + me.chips))
    return Action(kind, seat)  # type: ignore[arg-type]


def pick_with_cards(state: PokerState, rng: random.Random) -> Action:
    """Like ``pick``, but a seat holding a playable chaos card plays it half the time, with a
    valid choice for what it needs (a board card, a seat to spy, which of its cards a Troca
    drops); a Mordaça goes half the time with a call, a raise or an all-in."""
    seat = R.pending_seats(state)[0]
    playable = R.playable_indices(state, seat)
    if not playable or rng.random() < 0.5:
        action = pick(state, rng)
        gag = R.gag_index(state, seat)
        if gag is not None and action.kind in ("call", "raise", "all_in") and rng.random() < 0.5:
            return replace(action, gag=gag)
        return action
    index = rng.choice(playable)
    needs = R.card_needs(state, seat, index)
    card = rng.choice(needs["card"]) if "card" in needs else ""
    card = rng.choice(needs["hole"]) if "hole" in needs else card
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
    played = wilds = 0
    held = False  # some seat held a chaos card at some point
    while state.phase is not Phase.OVER:
        action = pick_with_cards(state, rng)
        state = R.apply(state, action).state
        log.append(action)
        played += action.kind == "play_card"
        wilds += bool(action.kind == "play_card" and action.card)
        if state.phase is Phase.BETTING:  # no hand ever waits for a choice
            assert R.pending_seats(state) == (state.to_act,)
        held = held or any(p.chaos_hand for p in state.players)
        assert chips(state) == total
        assert all(p.chips >= 0 for p in state.players)
        cards = [*state.board, *(card for p in state.players for card in p.hole)]
        assert len(cards) == len(set(cards)), "a card was dealt twice"
        assert len(log) < MAX_ACTIONS, "the match must end"
    assert held or state.hand_no < 3, "every seat still in gets a card at hand 3"
    assert R.apply_all(R.setup(config, seed), log) == state
    event(f"cards played: {min(played, 10)}{'+' if played > 10 else ''}")
    event(f"wilds on the board: {min(wilds, 3)}{'+' if wilds > 3 else ''}")


@settings(max_examples=15, deadline=None)
@given(seats=st.integers(2, 6), seed=st.binary(min_size=16, max_size=16))
def test_bots_play_their_chaos_cards_only_as_the_spec_says(seats: int, seed: bytes) -> None:
    """Spec F2 §6.3 and wave 1 spec §5.2 and §11.3, over whole bot matches with chaos on: a bot
    plays at most one card per turn, the Espiã only facing a raise, Três cartas and the Troca only
    before the flop, the Coringa and the inverted hand only from the flop on, the Queima and the
    Raio-X on the flop or the turn, the Rede only facing an all-in, the Degrau on the river, and
    the Mordaça only with a call, a raise or an all-in (the reading itself is
    test_poker_bot_cards.py); chips and cards stay whole (three hole cards too)."""
    config = PokerConfig(
        seats=seats, hand_limit=30, hands_per_level=5, events_mode=EventsMode.RANDOM
    )
    state = R.setup(config, seed)
    total = chips(state)
    step = 0
    while state.phase is not Phase.OVER:
        seat = R.pending_seats(state)[0]
        rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
        view = R.view(state, seat)
        payload = decide(view, ROTATION[seat % len(ROTATION)], rng)
        assert payload is not None, "a pending bot always answers"
        action = R.parse_action(seat, payload)
        if action.kind == "play_card":
            me = state.players[seat]
            card = me.chaos_hand[action.index]
            now = len(state.history)
            assert not any(p.owner == seat and p.at == now for p in state.plays), "two in a turn"
            if card == SPY_CARD:
                raised = any(
                    a["street"] == view["street"] and a["kind"] in ("raise", "all_in")
                    for a in view["history"]
                )
                assert raised and view["you"]["to_call"] > 0, "an Espiã with no raise to face"
            elif card in (THREE_CARDS, SWAP):
                assert state.street is Street.PREFLOP, f"{card} on the {state.street}"
            elif card in (BURN, XRAY):
                assert state.street in (Street.FLOP, Street.TURN), f"{card} on the {state.street}"
            elif card == SAFETY_NET:
                to_call = view["you"]["to_call"]
                all_in = to_call >= me.chips or any(
                    s["all_in"] for s in view["seats"] if s["seat"] != seat
                )
                assert to_call > 0 and all_in, "a Rede with no all-in to face"
            elif card == STEP_UP:
                assert state.street is Street.RIVER, f"{card} on the {state.street}"
            else:
                assert card in (WILD_CARD, INVERTED_HAND), card  # never a Mordaça alone
                assert state.street is not Street.PREFLOP, f"{card} before the flop"
            event(f"bots played {card}")
        elif action.gag != -1:
            assert action.kind in ("call", "raise", "all_in")
            assert base_id(state.players[seat].chaos_hand[action.gag]) == GAG
            event("bots played poker.gag")
        state = R.apply(state, action).state
        step += 1
        assert step < MAX_ACTIONS
        assert chips(state) == total
        cards = [*state.board, *(card for p in state.players for card in p.hole)]
        assert len(cards) == len(set(cards)), "a card was dealt twice"


# ------------------------------------------------------------------ a run's fight
def pick_in_a_duel(state: PokerState, rng: random.Random) -> Action:
    """The player: asks the house now and then, plays its cards, bets at random."""
    kinds = R.legal_actions(state, 0)
    if "swap_cards" in kinds and rng.random() < 0.5:
        return Action("swap_cards", 0)
    if "take_card" in kinds:
        return Action("take_card", 0, index=rng.randrange(2))
    if "ask_card" in kinds and rng.random() < 0.2:
        pay = R.view(state, 0)["you"]["house"]["pay"][-1]
        return Action("ask_card", 0, pay=pay)
    if "pick_card" in kinds:
        return Action("pick_card", 0, index=rng.randrange(2))
    playable = [i for i in R.playable_indices(state, 0) if "card2" not in R.card_needs(state, 0, i)]
    if playable and rng.random() < 0.5:
        index = rng.choice(playable)
        needs = R.card_needs(state, 0, index)
        choice = {"card": rng.choice(needs.get("card") or needs.get("hole") or [""])}
        target = rng.choice(needs.get("target") or [-1])
        return Action("play_card", 0, index=index, target=target, **choice)  # type: ignore[arg-type]
    bets = [k for k in kinds if k in ("check", "call", "raise", "all_in")]
    kind = rng.choice(bets) if rng.random() < 0.8 else "fold"
    me = state.players[0]
    low, high = R.min_raise_to(state), me.bet + me.chips
    cap = R.cap_amount(state)
    amount = rng.randint(low, high if cap is None else min(cap, high)) if kind == "raise" else 0
    return Action(kind, 0, amount=amount)  # type: ignore[arg-type]


@pytest.mark.parametrize("block", range(6))
def test_every_duel_ends_with_every_chip_accounted_for(block: int) -> None:
    """60 fights with one foe and with two, every personality and every boss's rule."""
    for n in range(block * 10, block * 10 + 10):
        rng = random.Random(n)
        foes, cards = 1 + n % 2, rng.randrange(4)
        terms = HouseTerms(
            debt=rng.randrange(50) * 1000,
            limit=50_000,
            base=1000,
            swaps=rng.randrange(2),
            returns=rng.randrange(2),
            gifts=rng.randrange(2),
            fresh_times=rng.choice((1, 2)),
            purse=rng.choice((None, 6000)),
        )
        config = PokerConfig(
            seats=1 + foes,
            hands_per_level=rng.choice((5, 10)),
            events_mode=EventsMode.RANDOM,
            duel=Duel(0, terms, cards, rng.randint(0, cards), foe_deals=rng.random() < 0.5),
            seat_chips=(1000, *rng.choice(((1000,), (2000,), (1250,))) * foes),
            peek_every=rng.choice((0, 3)),
            gift_on_ask=rng.random() < 0.5,
        )
        state = R.setup(config, n.to_bytes(16, "big"))
        total, bots = chips(state), Rng.from_seed(n.to_bytes(16, "big"), "bots")
        for _ in range(MAX_ACTIONS):
            if state.phase is Phase.OVER:
                break
            seat = R.pending_seats(state)[0]
            if seat == 0:
                action = pick_in_a_duel(state, rng)
            else:
                payload = decide(R.view(state, seat), ROTATION[(n // 2 + seat) % 3], bots)
                assert payload is not None
                action = R.parse_action(seat, payload)
            assert action.kind in R.legal_actions(state, seat)
            state = R.apply(state, action).state
            assert chips(state) == total
            assert all(len(p.chaos_hand) <= 3 for p in state.players)
            assert state.house is not None
            assert 0 <= state.house.debt <= 50_000
        outcome = R.outcome(state)
        assert outcome is not None
        assert (0 in outcome.winners) == (state.players[0].chips == total)
        assert state.house is not None
        if 0 in outcome.winners:
            assert state.house.steps == 10
