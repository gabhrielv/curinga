"""Personal poker chaos (spec F2 §3.5, §4): cards dealt to each hand, played on the turn, acting
at once and only for whoever plays them (the inverted hand turns the whole table)."""

from __future__ import annotations

from typing import Any

import pytest

from app.engine.catalog import CATALOG
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.modes import EventsMode
from app.engine.poker.events import (
    INVERTED_HAND,
    POKER_CARDS,
    SPY_CARD,
    THREE_CARDS,
    WAVE1_POKER_CARDS,
    WILD_CARD,
)
from app.engine.poker.hands import Category, hand_key
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState, Street
from tests.unit.engine.poker_helpers import R, act, next_hand, play, rig, table

ON = EventsMode.RANDOM
ORDER = (WILD_CARD, INVERTED_HAND, SPY_CARD, THREE_CARDS)
WAVE1 = tuple(sorted(c.id for c in WAVE1_POKER_CARDS))
# The rooms' deal (rules_version 9) draws over POKER_CARDS in their order, then the first wave's by
# id, by rarity weight (common 60, rare 30, legendary 10).
DEAL = (*ORDER, *WAVE1)
WEIGHT = {
    WILD_CARD: 30,
    INVERTED_HAND: 30,
    SPY_CARD: 60,
    THREE_CARDS: 60,
    "poker.burn": 60,
    "poker.gag": 60,
    "poker.safety_net": 30,
    "poker.step_up": 10,
    "poker.swap": 60,
    "poker.xray": 30,
}


def drawn(rng: Rng) -> str:
    return DEAL[rng.weighted_index([WEIGHT[card] for card in DEAL])]


def sizes(state: PokerState) -> list[int]:
    return [len(p.chaos_hand) for p in state.players]


def check_down(state: PokerState) -> PokerState:
    """Everyone checks until the hand ends."""
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        state = act(state, state.to_act, "check")  # type: ignore[arg-type]
    return state


def strings(value: Any) -> set[str]:
    """Every key and string value anywhere in ``value``."""
    if isinstance(value, str):
        return {value}
    if isinstance(value, dict):
        return set(value) | {s for v in value.values() for s in strings(v)}
    if isinstance(value, list):
        return {s for v in value for s in strings(v)}
    return set()


def refused(state: PokerState, action: Action) -> str:
    with pytest.raises(EngineError) as exc:
        R.apply(state, action)
    return exc.value.code


# ------------------------------------------------------------------------------------- the cards
def test_the_four_cards_match_the_spec() -> None:
    assert tuple(c.id for c in POKER_CARDS) == ORDER
    assert THREE_CARDS == "poker.three_cards"
    # the rooms deal them and the first wave's six (rules_version 9)
    assert {c.id for c in CATALOG.for_game("poker")} == set(ORDER) | {
        c.id for c in WAVE1_POKER_CARDS
    }
    assert not any(c.drawn for c in POKER_CARDS)  # the table never draws one
    assert {c.id: c.rarity.value for c in POKER_CARDS} == {
        WILD_CARD: "rare",
        INVERTED_HAND: "rare",
        SPY_CARD: "common",
        THREE_CARDS: "common",
    }
    assert CATALOG.get(WILD_CARD).incompatible_with == {INVERTED_HAND}


# -------------------------------------------------------------------------------------- the deal
def test_cards_are_dealt_at_hand_3_and_every_4_up_to_2() -> None:
    s = table([1000, 0, 1000, 1000], button=0, events_mode=ON)  # seat 1 is out of the match
    seen: dict[int, list[int]] = {}
    before = s
    while s.hand_no < 11:
        seen[s.hand_no] = sizes(s)
        before = s
        s = next_hand(s)
    assert seen[1] == seen[2] == [0, 0, 0, 0]
    assert seen[3] == seen[4] == seen[5] == seen[6] == [1, 0, 1, 1]
    assert seen[7] == seen[8] == seen[9] == seen[10] == [2, 0, 2, 2]
    assert s.hand_no == 11 and sizes(s) == [2, 0, 2, 2]
    assert s.draft_rng == before.draft_rng  # full hands spend no draw
    off = table([1000, 0, 1000, 1000], button=0)
    while off.hand_no < 11:
        off = next_hand(off)
    assert sizes(off) == [0, 0, 0, 0]


def test_a_full_seat_spends_no_draw() -> None:
    held = {0: (SPY_CARD, WILD_CARD), 1: (SPY_CARD, THREE_CARDS), 2: (INVERTED_HAND,)}
    copy = Rng.from_state(R.setup(PokerConfig(seats=3, events_mode=ON), bytes(16)).draft_rng)
    s = table([1000, 1000, 1000], button=0, hand=7, chaos=held, events_mode=ON)
    card = drawn(copy)
    assert s.hand_no == 7
    assert s.players[0].chaos_hand == held[0] and s.players[1].chaos_hand == held[1]
    assert s.players[2].chaos_hand == (INVERTED_HAND, card)
    assert s.draft_rng == copy.snapshot()  # one draw spent, for seat 2 only


def test_cards_are_drawn_by_rarity_weight() -> None:
    """Commons 300 of 430 (0.698), the legendary Degrau 10 of 430 (0.023); the mockup drew
    uniformly (0.5 and 0.1)."""
    assert sorted(WEIGHT) == sorted(c.id for c in CATALOG.for_game("poker"))
    config = PokerConfig(seats=3, events_mode=ON)
    common = legendary = total = 0
    for n in range(600):
        s = next_hand(next_hand(R.setup(config, n.to_bytes(16, "big"))))
        assert s.hand_no == 3
        cards = [card for p in s.players for card in p.chaos_hand]
        common += sum(WEIGHT[card] == 60 for card in cards)
        legendary += sum(WEIGHT[card] == 10 for card in cards)
        total += len(cards)
    assert total == 1800
    assert 0.65 <= common / total <= 0.75
    assert 0.01 <= legendary / total <= 0.04


def test_cards_go_first_to_the_seat_after_the_button() -> None:
    copy = Rng.from_state(R.setup(PokerConfig(seats=5, events_mode=ON), bytes(16)).draft_rng)
    draws = [drawn(copy) for _ in range(5)]
    assert len(set(draws)) > 1  # so dealing from another seat would give other hands
    for button in range(5):
        s = table([1000] * 5, button=button, hand=3, events_mode=ON)
        assert s.button == button
        order = [(button + step) % 5 for step in range(1, 6)]
        assert [s.players[seat].chaos_hand for seat in order] == [(card,) for card in draws]


# ---------------------------------------------------------------------------------- playing them
def test_a_card_is_played_only_on_my_turn_without_spending_it() -> None:
    held = {seat: (THREE_CARDS,) for seat in range(3)}
    s = table([1000, 1000, 1000], button=1, chaos=held, events_mode=ON)  # SB 2, BB 0, 1 opens
    assert s.to_act == 1
    assert "play_card" in R.legal_actions(s, 1)
    assert all("play_card" not in R.legal_actions(s, seat) for seat in (0, 2))
    played = play(s, 1)
    assert played.to_act == 1 and played.players[1].chaos_hand == ()
    assert played.street is Street.PREFLOP and played.history == s.history


def test_a_card_is_refused_off_turn_folded_or_all_in() -> None:
    held = {seat: (THREE_CARDS,) for seat in range(4)}
    s = table([1000, 1000, 1000, 100], button=3, chaos=held, events_mode=ON)  # SB 0, BB 1
    s = act(s, 2, "fold")
    s = act(s, 3, "all_in")
    assert s.to_act == 0 and R.playable_indices(s, 0) == (0,)
    for seat, why in ((1, "off turn"), (2, "folded"), (3, "all in")):
        assert R.playable_indices(s, seat) == (), why
        assert R.view(s, seat)["you"]["playable_cards"] == [], why
        assert refused(s, Action("play_card", seat)) == "CARD_NOT_PLAYABLE", why


def test_a_card_is_played_in_the_last_hand_but_never_with_events_off() -> None:
    last = table([1000, 1000], button=0, chaos={0: (THREE_CARDS,)}, events_mode=ON, hand_limit=1)
    assert last.to_act == 0 and R.playable_indices(last, 0) == (0,)
    assert len(play(last, 0).players[0].hole) == 3
    off = table([1000, 1000], button=0, chaos={0: (THREE_CARDS,)})
    assert R.playable_indices(off, 0) == () and "play_card" not in R.legal_actions(off, 0)
    assert refused(off, Action("play_card", 0)) == "CARD_NOT_PLAYABLE"


def test_the_same_type_twice_and_two_inverted_hands_are_refused() -> None:
    # Two Espiãs: one per hand; the second waits for the next hand.
    s = table([1000, 1000], button=0, chaos={0: (SPY_CARD, SPY_CARD)}, events_mode=ON)
    s = play(s, 0)  # heads-up: the only opponent, no target to choose
    assert s.players[0].chaos_hand == (SPY_CARD,) and R.playable_indices(s, 0) == ()
    assert refused(s, Action("play_card", 0)) == "CARD_NOT_PLAYABLE"
    s = act(next_hand(s), 1, "call")  # hand 2: the button (1) limps, the big blind (0) decides
    assert s.hand_no == 2 and s.to_act == 0 and R.playable_indices(s, 0) == (0,)

    # The inverted hand belongs to the table: once per hand, whoever plays it.
    held = {0: (INVERTED_HAND,), 2: (INVERTED_HAND, SPY_CARD)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)  # SB 0, BB 1, 2 opens
    s = play(s, 2)
    assert R.playable_indices(s, 2) == (0,)  # the Espiã is another type
    s = act(s, 2, "call")
    assert s.to_act == 0 and R.playable_indices(s, 0) == ()
    assert refused(s, Action("play_card", 0)) == "CARD_NOT_PLAYABLE"

    # Two seats may each play a Coringa on the flop, even after the first one folds; with a
    # Coringa in the hand nobody plays the inverted hand.
    held = {0: (WILD_CARD,), 1: (WILD_CARD, INVERTED_HAND)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = act(act(act(s, 2, "call"), 0, "call"), 1, "check")
    assert s.street is Street.FLOP and s.to_act == 0
    s = act(play(s, 0, card=s.board[0]), 0, "fold")
    assert s.to_act == 1 and R.playable_indices(s, 1) == (0,)
    s = play(s, 1, card=s.board[1])
    assert (s.players[0].wild, s.players[1].wild) == (s.board[0], s.board[1])
    assert s.players[1].chaos_hand == (INVERTED_HAND,) and R.playable_indices(s, 1) == ()
    assert refused(s, Action("play_card", 1)) == "CARD_NOT_PLAYABLE"

    # And an inverted hand refuses the Coringa.
    held = {0: (INVERTED_HAND,), 1: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = act(play(act(s, 2, "call"), 0), 0, "call")
    s = act(act(s, 1, "check"), 0, "check")
    assert s.street is Street.FLOP and s.to_act == 1 and R.playable_indices(s, 1) == ()
    assert refused(s, Action("play_card", 1, card=s.board[0])) == "CARD_NOT_PLAYABLE"


def test_the_preflop_wild_waits_for_the_board() -> None:
    """Wave 1 spec §11.3: before the flop the Coringa is not playable (it chooses a board card
    at once, from the flop on); the other cards are."""
    s = table([1000, 1000, 1000], button=2, chaos={2: (WILD_CARD, SPY_CARD)}, events_mode=ON)
    assert s.to_act == 2 and R.playable_indices(s, 2) == (1,)
    assert R.view(s, 2)["you"]["playable_cards"] == [1]
    assert refused(s, Action("play_card", 2, index=0)) == "CARD_NOT_PLAYABLE"


def test_playing_a_card_restarts_the_turn_key() -> None:
    s = table([1000, 1000, 1000], button=1, chaos={1: (THREE_CARDS,)}, events_mode=ON)
    assert R.decision_key(play(s, 1), 1) != R.decision_key(s, 1)


def test_play_card_reads_a_card_and_a_target() -> None:
    action = R.parse_action(0, {"kind": "play_card", "index": 1, "card": "7D", "target": 2})
    assert action == Action("play_card", 0, index=1, card="7D", target=2)
    assert R.parse_action(0, {"kind": "play_card"}) == Action("play_card", 0, card="", target=-1)
    for bad in ({"card": 7}, {"card": None}, {"target": "2"}, {"target": True}, {"target": 1.0}):
        with pytest.raises(EngineError) as exc:
            R.parse_action(0, {"kind": "play_card", "index": 0, **bad})
        assert exc.value.code == "ILLEGAL_ACTION", bad
    with pytest.raises(EngineError):
        R.parse_action(0, {"kind": "discard_card", "index": 0})  # no discard in poker


def test_a_missing_or_invalid_choice_is_illegal() -> None:
    # Five seats, seat 4 out of the match: SB 1, BB 2, seat 3 opens and folds.
    s = table([1000, 1000, 1000, 1000, 0], button=0, chaos={0: (SPY_CARD,)}, events_mode=ON)
    s = act(s, 3, "fold")
    assert s.to_act == 0 and R.card_needs(s, 0, 0) == {"target": [1, 2]}
    for bad in ({}, {"target": 3}, {"target": 4}, {"target": 0}, {"target": 9}):
        assert refused(s, Action("play_card", 0, **bad)) == "ILLEGAL_ACTION", bad  # type: ignore[arg-type]
    assert play(s, 0, target=2).spies[0].target == 2

    w = table([1000, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=ON)
    w = act(act(act(w, 2, "call"), 0, "call"), 1, "check")
    assert w.street is Street.FLOP and w.to_act == 0
    assert R.card_needs(w, 0, 0) == {"card": list(w.board)}
    for card in ("", w.players[0].hole[0], "XX"):
        assert refused(w, Action("play_card", 0, card=card)) == "ILLEGAL_ACTION", card


def test_parse_action_refuses_a_card_that_is_not_a_card_code() -> None:
    """A choice reaches the action log: only "" or one of the 52 codes may get there (a NUL or a
    lone surrogate would break the stored JSON; junk would be stored as is)."""
    for card in ("\u0000", "\ud800", "A" * 3000, "ZZ", "as", "AS ", "1S"):
        for kind in ("play_card", "fold"):
            with pytest.raises(EngineError) as exc:
                R.parse_action(0, {"kind": kind, "index": 0, "card": card})
            assert exc.value.code == "ILLEGAL_ACTION", (kind, card[:8])
    for card in ("", "AS", "TD", "2C", "9H"):
        assert R.parse_action(0, {"kind": "play_card", "card": card}).card == card


def test_parse_action_refuses_a_target_out_of_seat_range() -> None:
    for target in (int("9" * 900), -int("9" * 900), -2, 6):
        for kind in ("play_card", "fold"):
            with pytest.raises(EngineError) as exc:
                R.parse_action(0, {"kind": kind, "index": 0, "target": target})
            assert exc.value.code == "ILLEGAL_ACTION", (kind, str(target)[:8])
    for target in (-1, 0, 5):
        assert R.parse_action(0, {"kind": "play_card", "target": target}).target == target


def test_a_choice_the_card_does_not_take_is_illegal() -> None:
    held = {0: (THREE_CARDS,), 1: (THREE_CARDS, INVERTED_HAND, SPY_CARD)}
    s = table([1000, 1000], button=1, chaos=held, events_mode=ON)  # heads-up: the button acts
    assert s.to_act == 1
    for index, extra in ((0, {"card": "AS"}), (1, {"target": 0}), (2, {"card": "AS"})):
        code = refused(s, Action("play_card", 1, index=index, **extra))  # type: ignore[arg-type]
        assert code == "ILLEGAL_ACTION", (held[1][index], extra)
    assert s.players[1].chaos_hand == held[1] and s.plays == () and len(s.players[1].hole) == 2
    # Off turn the card cannot go at all: that comes before any choice.
    assert refused(s, Action("play_card", 0, card="AS")) == "CARD_NOT_PLAYABLE"
    # A heads-up Espiã may name its only opponent, or leave it out.
    assert play(s, 1, index=2, target=0).spies[0].target == 0
    assert play(s, 1, index=2).spies[0].target == 0

    w = table([1000, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=ON)
    w = act(act(act(w, 2, "call"), 0, "call"), 1, "check")
    assert w.street is Street.FLOP and w.to_act == 0
    assert refused(w, Action("play_card", 0, card=w.board[0], target=1)) == "ILLEGAL_ACTION"
    assert play(w, 0, card=w.board[0]).players[0].wild == w.board[0]


# ------------------------------------------------------------------------------------ the effects
def test_the_spy_sees_which_hole_card_it_saw() -> None:
    # Seat 3 holds three cards (Três cartas): the view says which of them the spy saw.
    s = table([1000] * 4, button=0, chaos={1: (SPY_CARD,), 3: (THREE_CARDS,)}, events_mode=ON)
    s = act(play(s, 3), 3, "call")
    s = act(s, 0, "fold")
    s = play(s, 1, target=3)
    spied = R.view(s, 1)["you"]["spied"]
    assert len(s.players[3].hole) == 3
    assert spied["seat"] == 3 and s.players[3].hole[spied["index"]] == spied["card"]


def test_the_spy_sees_one_card_of_the_chosen_target() -> None:
    s = table([1000] * 4, button=0, chaos={1: (SPY_CARD,)}, events_mode=ON)  # SB 1, BB 2, 3 opens
    s = act(act(s, 3, "call"), 0, "fold")
    assert s.to_act == 1 and R.card_needs(s, 1, 0) == {"target": [2, 3]}
    k = Rng.from_state(s.secret_rng).randbelow(2)  # the secret stream picks the card
    s = play(s, 1, target=3)
    card = s.players[3].hole[k]
    spied = {"seat": 3, "card": card, "index": k, "both": False, "cards": [card]}
    assert R.view(s, 1)["you"]["spied"] == spied
    for seat in (0, 1, 2, 3, None):
        view = R.view(s, seat)
        assert view["spies"] == [{"spy": 1, "target": 3, "both": False}]
        if seat != 1 and view["you"] is not None:
            assert view["you"]["spied"] is None

    heads_up = table([1000, 1000], button=0, chaos={0: (SPY_CARD,)}, events_mode=ON)
    assert R.card_needs(heads_up, 0, 0) == {}
    heads_up = play(heads_up, 0)  # the target is optional with one opponent left
    spied = R.view(heads_up, 0)["you"]["spied"]
    assert spied["seat"] == 1 and spied["card"] in heads_up.players[1].hole


def test_the_wild_is_only_its_owners() -> None:
    s = table([1000, 1000, 1000], button=2, chaos={0: (WILD_CARD,)}, events_mode=ON)
    s = rig(s, {0: "AS AH", 1: "KS KH", 2: "QC JC"}, board="AC 7D 2S 9H 4C")
    s = act(act(act(s, 2, "call"), 0, "call"), 1, "check")
    assert s.board == ("AC", "7D", "2S") and s.to_act == 0
    s = play(s, 0, card="7D")
    assert s.players[0].wild == "7D" and s.players[1].wild is None
    assert R.view(s, 0)["you"]["hand_rank"] == "four_of_a_kind"  # A A A + the 7 as an ace
    assert R.view(s, 1)["you"]["hand_rank"] == "pair"  # the 7 is no king for seat 1
    for seat in (0, 1, 2, None):
        assert [x["wild"] for x in R.view(s, seat)["seats"]] == ["7D", None, None]
    s = check_down(s)
    last = s.last_hand
    assert last is not None and last.pots[0].winners == (0,)
    shown = {h.seat: (h.category, h.wild) for h in last.shown}
    assert shown == {0: ("four_of_a_kind", "7D"), 1: ("pair", None), 2: ("high_card", None)}
    rendered = R.view(s, None)["last_hand"]["shown"]
    assert [x["wild"] for x in rendered] == ["7D", None, None]


def test_two_seats_may_pick_the_same_board_card() -> None:
    """Spec F2 §4: each seat's wild is its own, even when two of them chose the same card."""
    held = {0: (WILD_CARD,), 1: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = rig(s, {0: "AS AH", 1: "KS KH", 2: "QC JC"}, board="AC 7D 2S 9H 4C")
    s = act(act(act(s, 2, "call"), 0, "call"), 1, "check")
    s = act(play(s, 0, card="7D"), 0, "check")
    s = act(play(s, 1, card="7D"), 1, "check")
    assert s.players[0].wild == s.players[1].wild == "7D" and s.players[2].wild is None
    s = check_down(s)
    last = s.last_hand
    assert last is not None and last.pots[0].winners == (0,)
    shown = {h.seat: (h.category, h.wild) for h in last.shown}
    # Four aces and three kings, each with the 7 as its own; seat 2 has no wild.
    assert shown == {
        0: ("four_of_a_kind", "7D"),
        1: ("three_of_a_kind", "7D"),
        2: ("high_card", None),
    }


def test_three_cards_gives_only_the_owner_a_third_hole_card() -> None:
    s = table([1000, 1000, 1000], button=1, chaos={1: (THREE_CARDS,)}, events_mode=ON)
    s = play(s, 1)
    assert [len(p.hole) for p in s.players] == [2, 3, 2]
    for seat in (0, 1, 2, None):
        assert [x["cards"] for x in R.view(s, seat)["seats"]] == [2, 3, 2]
    assert R.view(s, 1)["you"]["hole"] == list(s.players[1].hole)
    s = act(act(act(s, 1, "call"), 2, "call"), 0, "check")  # SB 2, BB 0
    for _ in range(2):  # the flop and the turn: 2, 0, 1 check
        s = act(act(act(s, 2, "check"), 0, "check"), 1, "check")
    holes = [card for p in s.players for card in p.hole]
    assert len(s.board) == 5 and len(set(holes)) == 7 and not set(s.board) & set(holes)


def test_three_cards_then_a_wild_on_the_river_reads_eight_cards_for_the_owner_only() -> None:
    s = table([1000, 1000], button=0, chaos={0: (THREE_CARDS, WILD_CARD)}, events_mode=ON)
    # The deck's top card is the third hole card, then the board.
    s = rig(s, {0: "2C 3D", 1: "AH JD"}, board="4H 5S 9C KD QH 7S")
    s = play(s, 0)
    assert s.players[0].hole == ("2C", "3D", "4H")
    s = act(act(s, 0, "call"), 1, "check")
    for _ in range(2):  # heads-up the big blind (1) acts first after the flop
        s = act(act(s, 1, "check"), 0, "check")
    s = act(s, 1, "check")
    assert s.board == ("5S", "9C", "KD", "QH", "7S") and s.to_act == 0
    s = act(play(s, 0, card="9C"), 0, "check")
    last = s.last_hand
    assert last is not None and last.pots[0].winners == (0,)
    shown = {h.seat: h for h in last.shown}
    # 3 4 5 (6) 7: the third card and the wild make a straight only seat 0 has.
    eight = ("2C", "3D", "4H", "5S", "9C", "KD", "QH", "7S")
    assert shown[0].cards == ("2C", "3D", "4H") and shown[0].wild == "9C"
    assert shown[0].category == "straight" == Category(hand_key(eight, "9C")[0]).label
    # The 9 as a ten would give seat 1 A-K-Q-J-T; it is not seat 1's wild.
    assert (shown[1].category, shown[1].wild) == ("high_card", None)


def test_the_inverted_hand_plays_from_now_for_everyone() -> None:
    s = table([100, 1000, 1000], button=0, chaos={1: (INVERTED_HAND,)}, events_mode=ON)
    s = rig(s, {0: "7C 2D", 1: "8C 3D", 2: "AS AH"}, board="KD QS 9H 5C 4S")
    s = act(act(act(s, 0, "all_in"), 1, "call"), 2, "call")
    s = act(act(s, 1, "check"), 2, "check")
    assert s.street is Street.TURN and s.to_act == 1 and not s.inverted
    s = play(s, 1)
    assert s.inverted and R.view(s, None)["inverted"] is True
    s = act(act(act(s, 1, "check"), 2, "raise", 200), 1, "call")
    s = act(act(s, 1, "check"), 2, "check")
    last = s.last_hand
    assert last is not None and last.inverted
    # K-Q-9-7-5 is the weakest of the three; K-Q-9-8-5 the weakest of the side pot.
    assert [(p.amount, p.winners) for p in last.pots] == [(300, (0,)), (400, (1,))]
    assert s.hand_no == 2 and not s.inverted and R.view(s, None)["inverted"] is False


def test_chaos_ends_with_the_hand() -> None:
    held = {0: (SPY_CARD, WILD_CARD, INVERTED_HAND), 2: (THREE_CARDS,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)  # SB 0, BB 1, 2 opens
    s = act(play(s, 2), 2, "call")
    s = act(play(s, 0, target=1), 0, "call")
    s = act(s, 1, "check")
    s = play(s, 0, index=0, card=s.board[0])
    assert s.plays and s.spies and s.players[0].wild and len(s.players[2].hole) == 3
    s = next_hand(s)
    assert s.hand_no == 2 and s.plays == () and s.spies == ()
    assert all(p.wild is None and len(p.hole) == 2 for p in s.players)
    view = R.view(s, 0)
    assert view["events"]["active"] == [] and view["spies"] == [] and view["you"]["spied"] is None
    assert s.to_act == 0
    s = play(s, 0)  # the inverted hand, now
    assert s.inverted
    s = next_hand(s)
    assert s.hand_no == 3 and not s.inverted and s.plays == ()


# --------------------------------------------------------------------------------------- the view
def test_the_view_hides_other_seats_cards_and_shows_counts() -> None:
    held = {0: (SPY_CARD,), 1: (THREE_CARDS, SPY_CARD, INVERTED_HAND, WILD_CARD)}
    s = table([1000, 1000, 1000], button=0, chaos=held, events_mode=ON)  # SB 1, BB 2, 0 opens
    s = act(s, 0, "call")
    s = play(play(s, 1), 1, target=2)  # Três cartas, then the Espiã on seat 2
    view = R.view(s, 0)
    assert view["seats"][1]["chaos_hand_size"] == 2 and view["seats"][1]["cards"] == 3
    assert [x["invested"] for x in view["seats"]] == [20, 10, 20]
    assert all(x["chaos_hand"] is None for x in view["seats"])
    hidden = {INVERTED_HAND, WILD_CARD, *s.players[1].hole, *s.players[2].hole}
    assert not strings(view) & hidden  # nor seat 1's cards, nor the card it saw
    assert view["events"]["active"] == [
        {
            "id": THREE_CARDS,
            "params": {},
            "owner": 1,
            "remaining": 1,
            "street": "preflop",
            "at": 3,
            "upgraded": False,
        },
        {
            "id": SPY_CARD,
            "params": {},
            "owner": 1,
            "remaining": 1,
            "street": "preflop",
            "at": 3,
            "upgraded": False,
        },
    ]
    assert view["spies"] == [{"spy": 1, "target": 2, "both": False}]
    assert view["you"]["needs"] == [{"target": [1, 2]}]
    mine = R.view(s, 1)["you"]
    assert mine["chaos_hand"] == [INVERTED_HAND, WILD_CARD] and mine["needs"] == [{}, {}]


def test_the_view_has_no_legacy_keys() -> None:
    """Decision 6 is done: the table reads ``seats[].wild``, ``spies`` and ``events.active``, so
    no announced event (``events.pending``), the Draft, the doubled blinds, the discard, the
    single Espiã or the table-wide wild is left anywhere in the view, a finished hand's included."""
    s = table([1000, 1000, 1000], button=0, chaos={1: (SPY_CARD,)}, events_mode=ON)
    s = play(act(s, 0, "call"), 1, target=2)  # SB 1 spies seat 2
    after = next_hand(s)
    views = [R.view(s, seat) for seat in (0, 1, None)] + [R.view(after, 0)]
    assert views[-1]["last_hand"] is not None and views[-1]["recent_hands"]
    for view in views:
        assert not {"spy", "draft", "wild_index"} & set(view)
        assert set(view["events"]) == {"active"}
        assert "doubled" not in view["blinds"]
        assert all("pending_discard" not in seat for seat in view["seats"])
        hands = [view["last_hand"], *view["recent_hands"]] if view["last_hand"] else []
        assert all("wild_index" not in hand for hand in hands)


def test_no_draft_and_no_carried_hands() -> None:
    held = {0: (SPY_CARD,), 1: (WILD_CARD, THREE_CARDS)}
    s = table([1000, 1000], button=0, chaos=held, events_mode=ON, hand_limit=1)
    s = act(s, 0, "fold")
    outcome = R.outcome(s)
    assert s.phase is Phase.OVER and outcome is not None and outcome.data == {}
    assert "discarding" not in {phase.value for phase in Phase}
    fresh = R.setup(PokerConfig(seats=4, events_mode=ON), bytes(16))
    assert all(p.chaos_hand == () for p in fresh.players)
    with pytest.raises(TypeError):
        PokerConfig(seats=2, initial_hands=((SPY_CARD,), ()))  # type: ignore[call-arg]
    with pytest.raises(TypeError):
        PokerConfig(seats=2, chosen_events=(SPY_CARD,))  # type: ignore[call-arg]
