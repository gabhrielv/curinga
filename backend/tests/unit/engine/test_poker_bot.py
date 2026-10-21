"""Poker bots: they read only the view, play their personality, use chaos cards and are strong."""

from __future__ import annotations

import copy
import time
from math import comb
from typing import Any

import pytest

from app.engine.bots.poker import ROTATION, decide
from app.engine.bots.poker_equity import Opponent, equity
from app.engine.bots.poker_ranges import percentile, push_range
from app.engine.core.rng import Rng
from app.engine.events.modes import EventsMode
from app.engine.poker.choices import best_wild, spy_target
from app.engine.poker.events import INVERTED_HAND, SPY_CARD, WILD_CARD
from app.engine.poker.state import Phase, PokerConfig, PokerState
from tests.unit.engine.poker_helpers import R, act, rig, table
from tests.unit.engine.poker_helpers import play as play_card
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


def test_bots_play_the_spy_card_at_once() -> None:
    s = table([1000, 1000], button=0, chaos={0: (SPY_CARD,)}, events_mode=EventsMode.RANDOM)
    assert decide(R.view(s, 0), "rock", rng()) == {"kind": "play_card", "index": 0}


def test_wild_and_inverted_cards_wait_until_the_bot_is_behind() -> None:
    held = {0: (WILD_CARD, INVERTED_HAND)}
    even = table([1000, 1000, 1000], button=0, chaos=held, events_mode=EventsMode.RANDOM)
    assert decide(R.view(even, 0), "maniac", rng())["kind"] != "play_card"  # type: ignore[index]
    behind = table([300, 1000, 1000], button=0, chaos=held, events_mode=EventsMode.RANDOM)
    # Before the flop the Coringa goes with no card: its card is chosen when the flop comes.
    assert decide(R.view(behind, 0), "maniac", rng()) == {"kind": "play_card", "index": 0}
    alone = {0: (INVERTED_HAND,)}
    inverted = table([300, 1000, 1000], button=0, chaos=alone, events_mode=EventsMode.RANDOM)
    assert decide(R.view(inverted, 0), "maniac", rng()) == {"kind": "play_card", "index": 0}


def flop_with_wild_behind(hole: str = "AS AH", flop: str = "7D AC 2S") -> PokerState:
    """Seat 0, short (300 against 1000s), holds a Coringa and acts first on the flop."""
    s = table([300, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=EventsMode.RANDOM)
    s = rig(s, {0: hole}, board=flop)
    s = act(act(act(s, 2, "call"), 0, "call"), 1, "check")
    assert s.street.value == "flop" and s.to_act == 0
    return s


def test_a_bot_sends_the_choice_its_card_needs() -> None:
    # Three-handed, seat 0 opens: the small blind put in 10, the big blind 20.
    s = table([1000, 1000, 1000], button=0, chaos={0: (SPY_CARD,)}, events_mode=EventsMode.RANDOM)
    view = R.view(s, 0)
    assert view["you"]["needs"] == [{"target": [1, 2]}] and spy_target(view["seats"], 0) == 2
    assert decide(view, "rock", rng()) == {"kind": "play_card", "index": 0, "target": 2}
    view = R.view(flop_with_wild_behind(), 0)
    assert best_wild(["AS", "AH"], ["7D", "AC", "2S"], view["you"]["needs"][0]["card"]) == "2S"
    assert decide(view, "rock", rng()) == {"kind": "play_card", "index": 0, "card": "2S"}


def test_a_bot_answers_its_wild_choice() -> None:
    """A Coringa it played before the flop: when the flop comes, the bot keeps the flop card that
    makes its best hand (spec F2 §4), whatever its personality."""
    s = table([300, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=EventsMode.RANDOM)
    s = rig(s, {0: "AS AH", 1: "QC JD", 2: "5S 6S"}, board="7D AC 2S")
    s = act(s, 2, "call")
    assert decide(R.view(s, 0), "rock", rng()) == {"kind": "play_card", "index": 0}
    s = act(act(play_card(s, 0), 0, "call"), 1, "check")
    assert s.phase is Phase.CHOOSING
    view = R.view(s, 0)
    assert view["you"]["legal"] == ["choose_wild"]
    assert view["you"]["wild_choices"] == ["7D", "AC", "2S"]
    assert best_wild(["AS", "AH"], view["board"], view["you"]["wild_choices"]) == "2S"
    for style in ROTATION:
        assert decide(view, style, rng()) == {"kind": "choose_wild", "card": "2S"}
    for seat in (1, 2):  # nobody else has anything to decide meanwhile
        assert decide(R.view(s, seat), "rock", rng()) is None


def test_the_bot_reads_its_own_wild_and_never_the_old_keys() -> None:
    for state in (
        table([1000, 1000, 1000], button=0),
        play_card(flop_with_wild_behind(), 0, card="2S"),
    ):
        view = R.view(state, state.to_act)  # type: ignore[arg-type]
        del view["wild_index"], view["blinds"]["doubled"]
        for style in ROTATION:
            assert decide(view, style, rng()) is not None
    # T 9 8 7 and my own wild deuce make a straight: the rock bets it. Without the wild it is a
    # draw, and the rock checks.
    view = R.view(play_card(flop_with_wild_behind("TS 9S", "8S 7D 2H"), 0, card="2H"), 0)
    assert view["seats"][0]["wild"] == "2H" and view["you"]["to_call"] == 0
    choice = decide(view, "rock", rng())
    assert choice is not None and choice["kind"] in ("raise", "all_in")
    view["seats"][0]["wild"] = None
    assert decide(view, "rock", rng()) == {"kind": "check"}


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
