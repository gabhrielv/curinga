"""Poker bots: they read only the view, play their personality, use chaos cards and are strong."""

from __future__ import annotations

import copy
import time
from itertools import combinations
from math import comb
from typing import Any

import pytest

from app.engine.bots.poker import ROTATION, decide, samples_for
from app.engine.bots.poker_equity import Opponent, equity
from app.engine.bots.poker_ranges import percentile, push_range
from app.engine.core.rng import Rng
from app.engine.events.modes import EventsMode
from app.engine.poker.choices import best_wild, spy_target
from app.engine.poker.events import INVERTED_HAND, SPY_CARD, THREE_CARDS, WILD_CARD
from app.engine.poker.hands import Category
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


# A card that may go goes 4 times in 10 (spec F2 §6.3): over 40 streams all of them miss with a
# chance of 0.6 ** 40, about 1e-9.
STREAMS = 40


def card_plays(
    view: dict[str, Any], style: str = "rock", streams: int = STREAMS
) -> list[dict[str, Any]]:
    """The ``play_card`` decisions of this bot on this view, over many of its random streams."""
    out = []
    for n in range(streams):
        choice = decide(view, style, rng(n))
        if choice is not None and choice["kind"] == "play_card":
            out.append(choice)
    return out


def plays_only(view: dict[str, Any], payload: dict[str, Any]) -> bool:
    """Some stream plays a card and every one that does sends ``payload``."""
    plays = card_plays(view)
    return bool(plays) and all(p == payload for p in plays)


def to_seat_0_on(state: PokerState, street: str) -> PokerState:
    """Everyone checks or calls until seat 0 acts on ``street``."""
    while not (state.street.value == street and state.to_act == 0):
        seat = state.to_act
        assert seat is not None
        state = act(state, seat, "check" if "check" in R.legal_actions(state, seat) else "call")
    return state


def seat_0_to_act_on(
    street: str, chips: tuple[int, ...] = (1000, 1000, 1000), held: tuple[str, ...] = ()
) -> PokerState:
    """Three-handed, seat 0 on the button holds these chaos cards and acts on ``street``."""
    s = table(list(chips), button=0, chaos={0: held}, events_mode=EventsMode.RANDOM)
    return to_seat_0_on(s, street)


def test_starting_hands_rank_from_aces_to_seven_deuce() -> None:
    assert percentile(["AS", "AH"]) < percentile(["KS", "KH"]) < percentile(["7C", "2D"]) == 1.0
    assert percentile(["AS", "KS"]) < percentile(["AS", "KD"])  # suited is better
    assert push_range(3, 1) > push_range(11, 1) > push_range(11, 3)


def test_preflop_strength_reads_the_best_two_of_three() -> None:
    """Três cartas: three hole cards are as strong as their best two (spec F2 §6.3)."""
    deal = Rng.from_seed(bytes(16), "triples")
    deck = [r + s for s in "SHDC" for r in "23456789TJQKA"]
    triples = [["7C", "2D", "7S"], ["2D", "AS", "KS"], ["9H", "4C", "9D"]]
    for _ in range(200):
        a, b, c = (deck.pop(deal.randbelow(len(deck))) for _ in range(3))
        deck += [a, b, c]
        triples.append([a, b, c])
    for hand in triples:
        assert percentile(hand) == min(percentile(two) for two in combinations(hand, 2))
    assert percentile(["7C", "2D", "7S"]) == percentile(["7C", "7S"]) < 0.2


def test_an_opponent_that_the_deck_cannot_supply_raises() -> None:
    """45 cards are unseen: an opponent asked to hold 60 must fail loudly, not loop forever."""
    deck = [r + s for s in "SHDC" for r in "23456789TJQKA"]
    with pytest.raises(ValueError, match="deck"):
        equity(deck[5:7], deck[:5], [Opponent(1.0, cards=60)], rng(), samples=1)


def test_a_bot_reads_its_own_third_card_before_the_flop() -> None:
    s = table([1000, 1000, 1000], button=0)
    assert decide(R.view(rig(s, {0: "7C 2D"}), 0), "rock", rng()) == {"kind": "fold"}
    sevens = decide(R.view(rig(s, {0: "7C 2D 7S"}), 0), "rock", rng())
    assert sevens is not None and sevens["kind"] in ("raise", "call", "all_in")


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


RIVER = ["2C", "7D", "9H", "JS", "QD"]
KINGS = ("KS", "KH")


def test_my_wild_never_reaches_an_opponent() -> None:
    """My wild deuce makes my pair of aces; given to the kings as well it would make them three
    kings. Each player plays only with its own wild (spec F2 §4)."""
    kings = [Opponent(1.0, KINGS)]
    assert equity(["AH", "3S"], RIVER, kings, rng(), samples=50, wild="2C") == 1.0


def test_equity_deals_three_cards_to_an_opponent_with_three_cards() -> None:
    """An opponent that played Três cartas gets a third card, and it plays with its own wild."""
    aces = ["AH", "AC"]
    assert equity(aces, RIVER, [Opponent(1.0, KINGS)], rng(), samples=300) == 1.0
    # A third card beats the aces 21 times in 43: a king, a card pairing the board or a ten.
    three = equity(aces, RIVER, [Opponent(1.0, KINGS, cards=3)], rng(), samples=300)
    assert 0.35 < three < 0.67
    # Its own wild queen turns the kings into three kings.
    assert equity(aces, RIVER, [Opponent(1.0, KINGS, wild="QD")], rng(), samples=50) == 0.0
    # The hands it bet with are read with its own wild too: three of a kind is easy with it.
    trips = Opponent(1.0, made=Category.THREE_OF_A_KIND, wild="QD")
    assert equity(aces, RIVER, [trips], rng(), samples=300) < 0.1


def checked_to_on_the_river(n: int) -> dict[str, Any]:
    """Heads-up: everyone checked down to the river; the big blind acts first on it."""
    state = R.setup(PokerConfig(seats=2), n.to_bytes(16, "big"))
    button = state.button
    state = act(act(state, button, "call"), 1 - button, "check")
    for _ in range(2):
        state = act(act(state, 1 - button, "check"), button, "check")
    assert state.street.value == "river" and state.to_act == 1 - button
    return R.view(state, 1 - button)


def test_a_bot_reads_each_opponents_third_card_and_wild_from_the_view() -> None:
    """Spec F2 §6.3: another player's Três cartas and Coringa enter the bot's simulation, so it
    bets less for value into them (same deals, same streams)."""
    bets = {"plain": 0, "three cards": 0, "wild": 0}
    for n in range(60):
        view = checked_to_on_the_river(n)
        opponent = view["seats"][1 - view["you"]["seat"]]
        cases = {"plain": {}, "three cards": {"cards": 3}, "wild": {"wild": view["board"][0]}}
        for name, seen in cases.items():
            case = copy.deepcopy(view)
            case["seats"][opponent["seat"]].update(seen)
            choice = decide(case, "rock", rng(n))
            bets[name] += choice is not None and choice["kind"] in ("raise", "all_in")
    assert bets["three cards"] < bets["plain"] - 4
    assert bets["wild"] < bets["plain"] - 10


def test_equity_respects_the_wild_card_and_the_inverted_order() -> None:
    board = ["AS", "AH", "AC", "KD", "2S"]
    assert equity(["AD", "3C"], board, [Opponent(1.0)], rng(), samples=200) == 1.0  # four aces
    inverted = equity(["AD", "3C"], board, [Opponent(1.0)], rng(), samples=200, inverted=True)
    assert inverted < 0.05
    river = ["7S", "6D", "2C", "KH", "QH"]
    plain = equity(["9S", "8S"], river, [Opponent(1.0)], rng(), samples=300)
    wild = equity(["9S", "8S"], river, [Opponent(1.0)], rng(), samples=300, wild="2C")
    assert wild > plain + 0.3  # the wild deuce completes the straight


@pytest.mark.parametrize(
    ("street", "may"), [("preflop", True), ("flop", True), ("turn", False), ("river", False)]
)
def test_a_bot_plays_spy_or_three_cards_preflop_or_on_the_flop_only(street: str, may: bool) -> None:
    """Spec F2 §6.3: the Espiã and Três cartas go before the turn card, behind in chips or not."""
    for chips in ((1000, 1000, 1000), (300, 1000, 1000)):
        for card in (SPY_CARD, THREE_CARDS):
            view = R.view(seat_0_to_act_on(street, chips, (card,)), 0)
            assert view["you"]["playable_cards"] == [0]
            if not may:
                assert card_plays(view) == []
                continue
            payload: dict[str, Any] = {"kind": "play_card", "index": 0}
            if card == SPY_CARD:  # both opponents are in the hand: the one with the most chips in
                payload["target"] = spy_target(view["seats"], 0)
            assert plays_only(view, payload)


@pytest.mark.parametrize("card", [WILD_CARD, INVERTED_HAND])
def test_a_bot_plays_wild_or_inverted_only_below_60_percent_of_the_biggest_stack(
    card: str,
) -> None:
    """A stack is the chips behind plus those put in this hand. The small blind of (599, 1000,
    1000) has 990 behind: the stack, not the chips behind, is what counts."""

    def view_with(chips: tuple[int, ...]) -> dict[str, Any]:
        view = R.view(seat_0_to_act_on("preflop", chips, (card,)), 0)
        assert view["you"]["playable_cards"] == [0]
        return view

    def plays(chips: tuple[int, ...]) -> bool:
        return plays_only(view_with(chips), {"kind": "play_card", "index": 0})

    assert plays((599, 1000, 1000))
    for not_behind in (
        (600, 1000, 1000),  # exactly 60% is not below
        (500, 830, 700),  # below the average, not below 60% of 830 (498)
        (1000, 400, 400),  # the biggest stack is never behind
    ):
        assert card_plays(view_with(not_behind)) == []
    assert plays((497, 830, 700))


@pytest.mark.parametrize("street", ["preflop", "flop", "turn", "river"])
def test_a_bot_behind_plays_its_coringa_and_the_inverted_hand_on_any_street(street: str) -> None:
    for card in (WILD_CARD, INVERTED_HAND):
        view = R.view(seat_0_to_act_on(street, (300, 1000, 1000), (card,)), 0)
        payload: dict[str, Any] = {"kind": "play_card", "index": 0}
        if card == WILD_CARD and street != "preflop":
            payload["card"] = best_wild(view["you"]["hole"], view["board"], view["board"])
        assert plays_only(view, payload)


@pytest.mark.parametrize(
    ("chips", "held"),
    [
        ((1000, 1000, 1000), (SPY_CARD,)),
        ((1000, 1000, 1000), (THREE_CARDS,)),
        ((300, 1000, 1000), (WILD_CARD,)),
        ((300, 1000, 1000), (INVERTED_HAND,)),
        ((1000, 1000, 1000), (SPY_CARD, THREE_CARDS)),  # one roll per turn, not one per card
    ],
)
def test_a_bot_plays_about_four_times_in_ten_when_it_may(
    chips: tuple[int, ...], held: tuple[str, ...]
) -> None:
    view = R.view(seat_0_to_act_on("preflop", chips, held), 0)
    rate = len(card_plays(view, streams=2000)) / 2000
    assert 0.37 <= rate <= 0.43


def test_a_bot_plays_at_most_one_card_per_turn() -> None:
    """Behind, with an Espiã and a Coringa: once the Espiã is played the turn is still the bot's,
    and the Coringa waits for its next turn (spec F2 §6.3)."""
    s = seat_0_to_act_on("preflop", (300, 1000, 1000), (SPY_CARD, WILD_CARD))
    s = play_card(s, 0, index=0, target=spy_target(R.view(s, 0)["seats"], 0))
    view = R.view(s, 0)
    assert s.to_act == 0 and view["you"]["playable_cards"] == [0]  # the Coringa could go
    [spy] = view["events"]["active"]
    assert (spy["owner"], spy["at"]) == (0, len(view["history"]))
    assert card_plays(view) == []
    # Only my own card counts (a view as if another seat's card were played at this point).
    theirs = copy.deepcopy(view)
    theirs["events"]["active"][0]["owner"] = 1
    assert plays_only(theirs, {"kind": "play_card", "index": 0})
    # On its next turn, the flop, the Coringa may go.
    later = R.view(to_seat_0_on(act(s, 0, "call"), "flop"), 0)
    card = best_wild(later["you"]["hole"], later["board"], later["board"])
    assert plays_only(later, {"kind": "play_card", "index": 0, "card": card})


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
    assert plays_only(view, {"kind": "play_card", "index": 0, "target": 2})
    view = R.view(flop_with_wild_behind(), 0)
    assert best_wild(["AS", "AH"], ["7D", "AC", "2S"], view["you"]["needs"][0]["card"]) == "2S"
    assert plays_only(view, {"kind": "play_card", "index": 0, "card": "2S"})


def test_a_bot_plays_the_spy_card_heads_up_without_a_target() -> None:
    """With one opponent there is nothing to choose: the card goes with no ``target``."""
    s = table([1000, 1000], button=0, chaos={0: (SPY_CARD,)}, events_mode=EventsMode.RANDOM)
    view = R.view(s, 0)
    assert view["you"]["playable_cards"] == [0]
    assert plays_only(view, {"kind": "play_card", "index": 0})


def test_a_bot_answers_its_wild_choice() -> None:
    """A Coringa it played before the flop: when the flop comes, the bot keeps the flop card that
    makes its best hand (spec F2 §4), whatever its personality."""
    s = table([300, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=EventsMode.RANDOM)
    s = rig(s, {0: "AS AH", 1: "QC JD", 2: "5S 6S"}, board="7D AC 2S")
    s = act(s, 2, "call")
    assert plays_only(R.view(s, 0), {"kind": "play_card", "index": 0})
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


def test_the_bot_reads_its_own_wild() -> None:
    for state in (
        table([1000, 1000, 1000], button=0),
        play_card(flop_with_wild_behind(), 0, card="2S"),
    ):
        view = R.view(state, state.to_act)  # type: ignore[arg-type]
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


def test_a_decision_takes_less_than_100_ms_against_three_cards_and_wilds() -> None:
    """Five opponents, some with a Três cartas hand and a Coringa of their own: the slowest case."""
    opponents = [
        Opponent(1.0, cards=3, wild="2S"),
        Opponent(1.0, cards=3),
        Opponent(1.0, wild="7D"),
        Opponent(0.5, cards=3, wild="AC", made=2),
        Opponent(1.0),
    ]
    slowest = 0.0
    for n in range(12):
        start = time.perf_counter()
        equity(
            ["AS", "KD"],
            ["7D", "AC", "2S"],
            opponents,
            rng(n),
            samples=samples_for(opponents),
            wild="7D",
        )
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


# ---------------------------------------------------------------- the wave 1 cards (Task 10)
from app.engine.bots.poker import MANIAC, ROCK, equity_card, known_next  # noqa: E402
from app.engine.catalog import WAVE1_CATALOG  # noqa: E402
from app.engine.events.catalog import upgraded  # noqa: E402
from app.engine.poker.events import BURN, SAFETY_NET, STEP_UP, SWAP, XRAY  # noqa: E402
from app.engine.poker.hands import hand_key  # noqa: E402
from app.engine.poker.rules import PokerRules  # noqa: E402
from app.engine.poker.state import Action  # noqa: E402

RW = PokerRules(WAVE1_CATALOG)


def wave_table(
    chips: list[int], held: tuple[str, ...], holes: dict[int, str] | None = None, board: str = ""
) -> PokerState:
    """Seat 0 on the button holds these cards; three-handed unless ``chips`` says otherwise."""
    s = table(chips, button=0, chaos={0: held}, rules=RW, events_mode=EventsMode.RANDOM)
    return rig(s, holes or {}, board) if holes or board else s


def wave_act(state: PokerState, seat: int, kind: str, **kw: Any) -> PokerState:
    return RW.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def wave_to_seat_0_on(state: PokerState, street: str) -> PokerState:
    while not (state.street.value == street and state.to_act == 0):
        seat = state.to_act
        assert seat is not None
        kind = "check" if "check" in RW.legal_actions(state, seat) else "call"
        state = wave_act(state, seat, kind)
    return state


def wave_plays(view: dict[str, Any], style: str = "rock") -> list[dict[str, Any]]:
    return card_plays(view, style)


def test_bot_swaps_its_weakest_card_with_a_weak_hand() -> None:
    weak = RW.view(wave_table([1000, 1000, 1000], (SWAP,), {0: "7C 2D", 1: "9H 8H", 2: "KC QC"}), 0)
    assert weak["you"]["needs"] == [{"hole": ["7C", "2D"]}]
    plays = wave_plays(weak)
    assert plays and all(p == {"kind": "play_card", "index": 0, "card": "2D"} for p in plays)
    strong = RW.view(
        wave_table([1000, 1000, 1000], (SWAP,), {0: "AS AD", 1: "9H 8H", 2: "KC QC"}), 0
    )
    assert wave_plays(strong) == []
    plus = RW.view(
        wave_table([1000, 1000, 1000], (upgraded(SWAP),), {0: "7C 2D", 1: "9H 8H", 2: "KC QC"}), 0
    )
    assert all(p == {"kind": "play_card", "index": 0} for p in wave_plays(plus))


@pytest.mark.parametrize(
    ("card", "street", "eq", "facing_all_in", "plays"),
    [
        (BURN, "flop", 0.3, False, True),
        (BURN, "turn", 0.39, False, True),
        (BURN, "flop", 0.45, False, False),
        (BURN, "preflop", 0.1, False, False),
        (XRAY, "flop", 0.45, False, True),
        (XRAY, "turn", 0.36, False, True),
        (XRAY, "flop", 0.6, False, False),
        (XRAY, "river", 0.45, False, False),
        (SAFETY_NET, "turn", 0.4, True, True),
        (SAFETY_NET, "turn", 0.4, False, False),
        (SAFETY_NET, "flop", 0.6, True, False),
        (STEP_UP, "river", 0.4, False, True),
        (STEP_UP, "turn", 0.4, False, False),
        (STEP_UP, "river", 0.6, False, False),
    ],
)
def test_bot_plays_its_equity_cards_in_their_windows(
    card: str, street: str, eq: float, facing_all_in: bool, plays: bool
) -> None:
    assert equity_card(card, street, eq, facing_all_in) is plays


def test_bot_burns_a_board_that_helps_the_others() -> None:
    state = wave_table(
        [1000, 1000, 1000], (BURN,), {0: "7C 2D", 1: "9H 8H", 2: "6C 5C"}, "AS KH QD JC TS"
    )
    view = RW.view(wave_to_seat_0_on(state, "flop"), 0)
    assert view["street"] == "flop" and view["you"]["playable_cards"] == [0]
    assert wave_plays(view) and all(
        p == {"kind": "play_card", "index": 0} for p in wave_plays(view)
    )


def test_bot_picks_the_better_of_the_two() -> None:
    state = wave_table(
        [1000, 1000], (upgraded("poker.three_cards"),), {0: "AS AD", 1: "KC QC"}, "2C AH"
    )
    state = wave_act(state, 0, "play_card")
    view = RW.view(state, 0)
    assert view["you"]["pick"] == ["2C", "AH"] and view["you"]["legal"] == ["pick_card"]
    for style in ROTATION:
        assert decide(view, style, rng()) == {"kind": "pick_card", "index": 1}


def test_bot_gives_a_coringa_plus_its_two_best_cards() -> None:
    state = table(
        [300, 1000, 1000],
        button=2,
        chaos={0: (upgraded(WILD_CARD),)},
        rules=RW,
        events_mode=EventsMode.RANDOM,
    )
    state = rig(state, {0: "AS AH", 1: "QC JD", 2: "5S 6S"}, board="7D AC 2S")
    state = wave_act(wave_act(wave_act(state, 2, "call"), 0, "call"), 1, "check")
    view = RW.view(state, 0)
    assert view["you"]["needs"][0] == {"card": ["7D", "AC", "2S"], "card2": ["7D", "AC", "2S"]}
    first = best_wild(["AS", "AH"], view["board"], ["7D", "AC", "2S"])
    second = best_wild(
        ["AS", "AH"], view["board"], [c for c in ["7D", "AC", "2S"] if c != first], first
    )
    plays = wave_plays(view)
    assert plays and all(
        p == {"kind": "play_card", "index": 0, "card": first, "card2": second} for p in plays
    )
    state = wave_act(state, 0, "play_card", card=first, card2=second)
    assert hand_key(["AS", "AH", *view["board"]], first, second)[0] == Category.FIVE_OF_A_KIND


def test_bot_answers_both_choices_of_a_preflop_coringa_plus() -> None:
    state = table(
        [1000, 1000],
        button=0,
        chaos={0: (upgraded(WILD_CARD),)},
        rules=RW,
        events_mode=EventsMode.RANDOM,
    )
    state = rig(state, {0: "AS AH", 1: "QC JD", 2: "5S 6S"}, board="7D AC 2S")
    state = wave_act(wave_act(wave_act(state, 0, "play_card"), 0, "call"), 1, "check")
    for _ in range(2):
        view = RW.view(state, 0)
        assert view["you"]["legal"] == ["choose_wild"]
        payload = decide(view, "rock", rng())
        assert payload is not None and payload["card"] in view["you"]["wild_choices"]
        state = RW.apply(state, RW.parse_action(0, payload)).state
    assert state.players[0].wild and state.players[0].wild2


def test_bot_uses_the_xray_card_in_its_equity() -> None:
    mine, board = ["AS", "AD"], ["KH", "7C", "2D"]
    blind = equity(mine, board, [Opponent(1.0)], rng(), samples=300)
    seen = equity(mine, board, [Opponent(1.0)], rng(), samples=300, known_next=("AH", "AC"))
    assert seen > 0.97 > blind  # four aces on the turn and the river
    view = {"you": {"xray": [{"card": "AH", "coming": True}, {"card": "9S", "coming": False}]}}
    assert known_next(view) == ("AH",)


def test_a_decision_takes_less_than_100_ms_against_two_wilds() -> None:
    """A Coringa+ (two wilds) on each side, with three opponents: the slowest case of the wave."""
    opponents = [Opponent(1.0, wild="7D", wild2="2S"), Opponent(1.0), Opponent(1.0, cards=3)]
    slowest = 0.0
    for n in range(6):
        start = time.perf_counter()
        equity(
            ["AS", "KD"],
            ["7D", "AC", "2S"],
            opponents,
            rng(n),
            samples=samples_for(opponents, mine_wild2=True),
            wild="AC",
            wild2="7D",
        )
        slowest = max(slowest, time.perf_counter() - start)
    assert slowest < 0.1


def test_the_styles_used_by_the_wave_cards_exist() -> None:
    assert ROCK.name == "rock" and MANIAC.name == "maniac"


# ------------------------------------------------------------- Mordaça (wave 1 spec §11.3)
from app.engine.bots import poker as poker_bot  # noqa: E402
from app.engine.poker.events import GAG  # noqa: E402


def gag_view(to_call: bool = True) -> dict[str, Any]:
    """Seat 0 opens a three-handed table with a Mordaça: 20 to call, or the flop checked to it."""
    state = wave_table([1000, 1000, 1000], (GAG,), {0: "9C 9D", 1: "KH 2S", 2: "7C 3D"})
    if not to_call:
        state = wave_act(wave_act(wave_act(state, 0, "call"), 1, "call"), 2, "check")
        while state.to_act != 0:
            state = wave_act(state, state.to_act or 0, "check")
    view = RW.view(state, 0)
    assert view["you"]["gag"] == (0 if to_call or "raise" in view["you"]["legal"] else None)
    return view


def test_bot_gags_a_call_with_a_good_hand_that_is_not_the_best(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(poker_bot, "_equity", lambda *_a, **_k: 0.55)
    view = gag_view()
    seen = 0
    for style in ROTATION:
        for n in range(6):
            payload = decide(view, style, rng(n))
            assert payload is not None
            if payload["kind"] in ("call", "raise", "all_in"):
                assert payload["gag"] == 0, payload
                seen += 1
            else:
                assert "gag" not in payload
    assert seen


def test_bot_keeps_the_gag_with_the_best_hand_and_with_a_weak_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    view = gag_view()
    for eq in (0.9, 0.2):
        monkeypatch.setattr(poker_bot, "_equity", lambda *_a, _eq=eq, **_k: _eq)
        for style in ROTATION:
            payload = decide(view, style, rng(1))
            assert payload is not None and "gag" not in payload


def test_bot_never_gags_a_check(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(poker_bot, "_equity", lambda *_a, **_k: 0.55)
    view = gag_view(to_call=False)
    for style in ROTATION:
        for n in range(6):
            payload = decide(view, style, rng(n))
            assert payload is not None
            if payload["kind"] in ("check", "fold"):
                assert "gag" not in payload
