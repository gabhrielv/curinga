"""Poker bots: they read only the view, play their personality, use chaos cards and are strong."""

from __future__ import annotations

import copy
import time
from dataclasses import replace
from math import comb
from typing import Any

import pytest

from app.engine.bots.poker import ROTATION, decide
from app.engine.bots.poker_equity import Opponent, equity
from app.engine.bots.poker_ranges import percentile, push_range
from app.engine.core.rng import Rng
from app.engine.events.modes import EventsMode
from app.engine.poker.events import DOUBLE_BLINDS, INVERTED_HAND, SPY_CARD, WILD_CARD
from app.engine.poker.state import Phase, PokerConfig, PokerState
from tests.unit.engine.poker_helpers import R, act, rig, table
from tests.unit.engine.poker_sim import naive, play, styled


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(bytes(16), f"bots:{n}")


def view_for(state: PokerState, seat: int, **you: Any) -> dict[str, Any]:
    view = R.view(state, seat)
    view["you"].update(you)
    return view


def test_starting_hands_rank_from_aces_to_seven_deuce() -> None:
    assert percentile(["AS", "AH"]) < percentile(["KS", "KH"]) < percentile(["7C", "2D"]) == 1.0
    assert percentile(["AS", "KS"]) < percentile(["AS", "KD"])  # suited is better
    assert push_range(3, 1) > push_range(11, 1) > push_range(11, 3)


def test_rotation_names_the_three_personalities() -> None:
    assert ROTATION == ("rock", "maniac", "fisher")


def test_a_seat_with_nothing_to_decide_gets_no_action() -> None:
    s = table([1000, 1000, 1000], button=0)
    assert decide(R.view(s, None), "rock", rng()) is None
    assert decide(R.view(s, 1), "rock", rng()) is None  # not its turn, no card to play


def test_the_same_view_and_stream_give_the_same_decision() -> None:
    s = table([1000, 1000, 1000], button=0)
    view = R.view(s, 0)
    assert all(decide(view, style, rng(3)) == decide(view, style, rng(3)) for style in ROTATION)


def test_short_stacks_push_good_hands_and_fold_bad_ones() -> None:
    s = table([1000, 1000, 150], button=2)  # seat 2 is the button with 7.5 big blinds
    strong = view_for(rig(s, {2: "AS KD"}), 2)
    weak = view_for(rig(s, {2: "7C 2D"}), 2)
    for style in ROTATION:
        assert decide(strong, style, rng()) == {"kind": "all_in"}
        assert decide(weak, style, rng()) == {"kind": "fold"}


def test_an_inverted_hand_makes_the_worst_cards_worth_playing() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = rig(s, {0: "7C 2D"})
    assert decide(R.view(s, 0), "rock", rng()) == {"kind": "fold"}
    inverted = R.view(s, 0)
    inverted["inverted"] = True
    assert decide(inverted, "rock", rng())["kind"] in ("raise", "call")  # type: ignore[index]


def test_a_spied_card_counts_as_known_in_the_simulation() -> None:
    blind = equity(["7C", "2D"], ["AS", "AH", "KD"], [Opponent(1.0)], rng(), samples=300)
    seen = equity(["7C", "2D"], ["AS", "AH", "KD"], [Opponent(1.0, ("AC",))], rng(), samples=300)
    assert seen < 0.05 < blind


def test_equity_respects_the_wild_card_and_the_inverted_order() -> None:
    board = ["AS", "AH", "AC", "KD", "2S"]
    assert equity(["AD", "3C"], board, [Opponent(1.0)], rng(), samples=200) == 1.0  # four aces
    inverted = equity(["AD", "3C"], board, [Opponent(1.0)], rng(), samples=200, inverted=True)
    assert inverted < 0.05
    river = ["7S", "6D", "2C", "KH", "QH"]
    plain = equity(["9S", "8S"], river, [Opponent(1.0)], rng(), samples=300)
    wild = equity(["9S", "8S"], river, [Opponent(1.0)], rng(), samples=300, wild="2C")
    assert wild > plain + 0.3  # the wild deuce completes the straight


def with_chaos(state: PokerState, seat: int, *cards: str) -> PokerState:
    players = list(state.players)
    players[seat] = replace(players[seat], chaos_hand=cards)
    return replace(state, players=tuple(players))


def test_bots_play_the_spy_card_at_once() -> None:
    s = with_chaos(table([1000, 1000, 1000], button=0, events_mode="random"), 0, SPY_CARD)  # type: ignore[arg-type]
    assert decide(R.view(s, 0), "rock", rng()) == {"kind": "play_card", "index": 0}


def test_wild_and_inverted_cards_wait_until_the_bot_is_behind() -> None:
    base = table([1000, 1000, 1000], button=0, events_mode=EventsMode.RANDOM)
    even = with_chaos(base, 0, WILD_CARD, INVERTED_HAND)
    assert decide(R.view(even, 0), "maniac", rng())["kind"] != "play_card"  # type: ignore[index]
    players = list(even.players)
    players[0] = replace(players[0], chips=300)
    behind = replace(even, players=tuple(players))
    assert decide(R.view(behind, 0), "maniac", rng()) == {"kind": "play_card", "index": 0}


def test_double_blinds_is_played_by_the_biggest_stack() -> None:
    s = with_chaos(table([1000, 1000, 1000], button=0, events_mode="random"), 0, DOUBLE_BLINDS)  # type: ignore[arg-type]
    players = list(s.players)
    players[0] = replace(players[0], chips=1500)
    s = replace(s, players=tuple(players))
    assert decide(R.view(s, 0), "rock", rng()) == {"kind": "play_card", "index": 0}


@pytest.mark.parametrize(
    ("style", "dropped"),
    [("rock", INVERTED_HAND), ("maniac", WILD_CARD), ("fisher", DOUBLE_BLINDS)],
)
def test_the_discard_keeps_what_the_style_uses_best(style: str, dropped: str) -> None:
    hand = [WILD_CARD, INVERTED_HAND, DOUBLE_BLINDS, SPY_CARD]
    view = {"you": {"seat": 0, "legal": ["discard_card"], "chaos_hand": hand}}
    choice = decide(view, style, rng())
    assert choice is not None and hand[choice["index"]] == dropped


def checked_to_on_the_flop(n: int) -> dict[str, Any]:
    """Heads-up: the bot on the button limped, the big blind checked twice."""
    state = R.setup(PokerConfig(seats=2), n.to_bytes(16, "big"))
    button = state.button
    state = act(state, button, "call")
    state = act(state, 1 - button, "check")
    state = act(state, 1 - button, "check")
    return R.view(state, button)


def with_stats(view: dict[str, Any], vpip: int, pfr: int) -> dict[str, Any]:
    out = copy.deepcopy(view)
    me = out["you"]["seat"]
    for seat in out["seats"]:
        if seat["seat"] != me:
            seat["stats"] = {"hands": 40, "vpip": vpip, "pfr": pfr, "showdowns": 4}
    return out


def test_the_maniac_attacks_players_whose_stats_say_they_fold_too_much() -> None:
    """Spec F2 §6.1: the Maniac reads the table. Against Rocha-like stats it bets more often
    when checked to than against random or loose stats (same cards, same random stream)."""
    noise = Rng.from_seed(bytes(16), "noise")
    bets = {"rock": 0, "random": 0, "loose": 0}
    for n in range(150):
        view = checked_to_on_the_flop(n)
        vpip = noise.randbelow(41)
        cases = {
            "rock": with_stats(view, 8, 6),
            "random": with_stats(view, vpip, noise.randbelow(vpip + 1)),
            "loose": with_stats(view, 36, 10),
        }
        for name, case in cases.items():
            choice = decide(case, "maniac", rng(n))
            bets[name] += choice is not None and choice["kind"] in ("raise", "all_in")
    assert bets["rock"] > bets["random"] and bets["rock"] > bets["loose"]


def test_the_rock_folds_more_and_the_fisher_calls_more_facing_a_bet() -> None:
    folds = {"rock": 0, "fisher": 0}
    for n in range(80):
        state = R.setup(PokerConfig(seats=2), n.to_bytes(16, "big"))
        button = state.button
        state = act(state, button, "call")
        state = act(state, 1 - button, "check")
        state = act(state, 1 - button, "raise", 40)  # the big blind leads the flop
        view = R.view(state, button)
        for style in folds:
            choice = decide(view, style, rng(n))
            folds[style] += choice == {"kind": "fold"}
    assert folds["rock"] > folds["fisher"]


def test_a_decision_takes_less_than_100_ms_at_a_full_table() -> None:
    slowest = 0.0
    for n in range(12):
        state = R.setup(PokerConfig(seats=6), n.to_bytes(16, "big"))
        while state.street.value == "preflop" and state.phase is Phase.BETTING:
            seat = state.to_act
            assert seat is not None
            state = act(state, seat, "check" if "check" in R.legal_actions(state, seat) else "call")
        if state.to_act is None:
            continue
        view = R.view(state, state.to_act)
        for style in ROTATION:
            start = time.perf_counter()
            decide(view, style, rng(n))
            slowest = max(slowest, time.perf_counter() - start)
    assert slowest < 0.1


MATCHES = 40
NEEDED = 28  # P(X >= 28) for a fair coin over 40 matches is 0.008


def test_the_threshold_is_significant() -> None:
    p = sum(comb(MATCHES, k) for k in range(NEEDED, MATCHES + 1)) / 2**MATCHES
    assert p < 0.01


@pytest.mark.parametrize("style", ROTATION)
def test_every_personality_beats_the_naive_bot(style: str) -> None:
    """Spec F2 §9: heads-up freeze-outs from 1000 chips, seats alternating."""
    wins = 0
    for i in range(MATCHES):
        players = [styled(style), naive] if i % 2 == 0 else [naive, styled(style)]
        chips = play(players, (i + 1000).to_bytes(16, "big"))
        me = i % 2
        wins += chips[me] > chips[1 - me]
    assert wins >= NEEDED
