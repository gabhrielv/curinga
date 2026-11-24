"""The four poker cards' upgrades (wave 1 spec §5.1), played from a hand with a "+" id."""

from __future__ import annotations

import hashlib

import pytest

from app.engine.core.types import EngineError
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import INVERTED_HAND, SPY_CARD, THREE_CARDS, WILD_CARD
from app.engine.poker.hands import Category, best_five, hand_key
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState, Street
from tests.unit.engine.poker_helpers import R, act, next_hand, rig, table

ON = EventsMode.RANDOM
WILD_PLUS = upgraded(WILD_CARD)


def refused(state: PokerState, action: Action) -> str:
    with pytest.raises(EngineError) as exc:
        R.apply(state, action)
    return exc.value.code


def heads_up(chaos: dict[int, tuple[str, ...]]) -> PokerState:
    """Seat 0 is the button (it posts the small blind and opens), seat 1 the big blind."""
    return table([1000, 1000], button=0, chaos=chaos, events_mode=ON)


def to_flop(state: PokerState) -> PokerState:
    state = act(act(state, 0, "call"), 1, "check")
    assert state.street is Street.FLOP
    return state


def check_down(state: PokerState) -> PokerState:
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        state = act(state, state.to_act, "check")  # type: ignore[arg-type]
    return state


# ------------------------------------------------------------------------------- Coringa+
def test_two_wilds_make_five_of_a_kind() -> None:
    cards = ("AS", "AD", "AH", "7C", "9D", "4S", "2H")
    assert hand_key(cards, "7C", "9D")[0] == Category.FIVE_OF_A_KIND
    value = best_five(cards, "7C", "9D")
    assert value.category is Category.FIVE_OF_A_KIND
    assert {"7C", "9D"} <= set(value.best)
    assert value.wild_as is not None and value.wild2_as is not None
    assert hand_key(cards, "7C") < hand_key(cards, "7C", "9D")


def test_coringa_plus_takes_two_board_cards() -> None:
    state = rig(heads_up({1: (WILD_PLUS,)}), {0: "2C 3D", 1: "AS AD"}, "AH 7C 9D 4S 2H")
    state = to_flop(state)
    assert state.to_act == 1
    assert R.card_needs(state, 1, 0) == {
        "card": ["AH", "7C", "9D"],
        "card2": ["AH", "7C", "9D"],
    }
    for card, card2 in (("7C", "7C"), ("7C", "KH"), ("7C", "")):
        assert refused(state, Action("play_card", 1, card=card, card2=card2)) == "ILLEGAL_ACTION"
    state = R.apply(state, Action("play_card", 1, card="7C", card2="9D")).state
    me = state.players[1]
    assert (me.wild, me.wild2) == ("7C", "9D")
    assert R.view(state, 0)["seats"][1]["wild2"] == "9D"
    assert R.view(state, 1)["you"]["hand_rank"] == Category.FIVE_OF_A_KIND.label
    assert state.plays[-1].card_id == WILD_CARD and state.plays[-1].upgraded
    state = check_down(state)
    assert state.last_hand is not None
    shown = {s.seat: s for s in state.last_hand.shown}
    assert shown[1].category == Category.FIVE_OF_A_KIND.label
    assert (shown[1].wild, shown[1].wild2) == ("7C", "9D")


def test_the_base_coringa_takes_no_second_card() -> None:
    state = to_flop(rig(heads_up({1: (WILD_CARD,)}), {0: "2C 3D", 1: "AS AD"}, "AH 7C 9D 4S 2H"))
    assert R.card_needs(state, 1, 0) == {"card": ["AH", "7C", "9D"]}
    assert refused(state, Action("play_card", 1, card="7C", card2="9D")) == "ILLEGAL_ACTION"


def test_coringa_plus_before_the_flop_chooses_twice() -> None:
    state = rig(heads_up({0: (WILD_PLUS,)}), {0: "AS AD", 1: "2C 3D"}, "AH 7C 9D 4S 2H")
    state = R.apply(state, Action("play_card", 0)).state
    assert state.players[0].wild_pending == 2
    state = act(act(state, 0, "call"), 1, "check")
    assert state.phase is Phase.CHOOSING and R.legal_actions(state, 0) == ("choose_wild",)
    state = R.apply(state, Action("choose_wild", 0, card="7C")).state
    assert state.players[0].wild == "7C" and state.players[0].wild_pending == 1
    assert state.phase is Phase.CHOOSING and R.legal_actions(state, 0) == ("choose_wild",)
    assert R.view(state, 0)["you"]["wild_choices"] == ["AH", "9D"]
    assert R.view(state, 0)["seats"][0]["choosing"] is True
    assert refused(state, Action("choose_wild", 0, card="7C")) == "ILLEGAL_ACTION"
    state = R.apply(state, Action("choose_wild", 0, card="9D")).state
    assert (state.players[0].wild, state.players[0].wild2) == ("7C", "9D")
    assert state.phase is Phase.BETTING and state.players[0].wild_pending == 0


def test_the_second_wild_times_out_to_the_best_card() -> None:
    state = rig(heads_up({0: (WILD_PLUS,)}), {0: "AS AD", 1: "2C 3D"}, "AH 7C 9D 4S 2H")
    state = R.apply(state, Action("play_card", 0)).state
    state = act(act(state, 0, "call"), 1, "check")
    state = R.apply(state, Action("timeout", 0)).state
    state = R.apply(state, Action("timeout", 0)).state
    me = state.players[0]
    assert me.wild is not None and me.wild2 is not None and me.wild != me.wild2
    assert state.phase is Phase.BETTING


# --------------------------------------------------------------------------- Mão invertida+
def test_inverted_plus_turns_the_next_hand_too() -> None:
    state = heads_up({0: (upgraded(INVERTED_HAND),)})
    state = R.apply(state, Action("play_card", 0)).state
    assert state.inverted and state.inverted_next
    assert R.view(state, 1)["inverted_next"] is True
    state = next_hand(state)
    assert state.hand_no == 2 and state.inverted and not state.inverted_next
    assert R.view(state, 1)["inverted"] is True
    state = next_hand(state)
    assert state.hand_no == 3 and not state.inverted


def test_no_coringa_in_a_carried_inverted_hand() -> None:
    state = heads_up({0: (upgraded(INVERTED_HAND),), 1: (WILD_CARD, INVERTED_HAND, SPY_CARD)})
    state = next_hand(R.apply(state, Action("play_card", 0)).state)
    assert state.inverted and state.hand_no == 2
    turn = state.to_act
    assert turn is not None
    if turn == 0:  # seat 1 holds the cards: let it get the turn
        state = act(state, 0, "call")
    assert state.to_act == 1
    hand = state.players[1].chaos_hand
    assert [hand[i] for i in R.playable_indices(state, 1)] == [SPY_CARD]


def test_the_base_inverted_hand_ends_with_its_hand() -> None:
    state = R.apply(heads_up({0: (INVERTED_HAND,)}), Action("play_card", 0)).state
    assert state.inverted and not state.inverted_next
    assert not next_hand(state).inverted


# ------------------------------------------------------------------------------ Três cartas+
def test_three_cards_plus_shows_two_and_keeps_the_pick() -> None:
    state = heads_up({0: (upgraded(THREE_CARDS),)})
    pos = state.deck_pos
    state = R.apply(state, Action("play_card", 0)).state
    me = state.players[0]
    assert me.pick == state.deck[pos : pos + 2] and len(me.hole) == 2
    assert state.deck_pos == pos + 2
    assert R.view(state, 0)["you"]["pick"] == list(me.pick)
    for seat in (1, None):
        text = str(R.view(state, seat))
        assert all(card not in text for card in me.pick)
    state = R.apply(state, Action("pick_card", 0, index=1)).state
    me = state.players[0]
    assert me.hole[2] == state.deck[pos + 1] and me.pick == ()
    assert state.deck[pos] not in me.hole  # the other one is lost
    assert R.view(state, 0)["you"]["pick"] == []


def test_the_pick_is_the_only_legal_action_and_times_out_to_the_first() -> None:
    state = heads_up({0: (upgraded(THREE_CARDS), SPY_CARD)})
    state = R.apply(state, Action("play_card", 0)).state
    assert R.legal_actions(state, 0) == ("pick_card",)
    assert refused(state, Action("fold", 0)) == "ILLEGAL_ACTION"
    assert R.playable_indices(state, 0) == ()
    assert refused(state, Action("play_card", 0)) == "ILLEGAL_ACTION"
    assert refused(state, Action("pick_card", 0, index=2)) == "ILLEGAL_ACTION"
    assert refused(state, Action("pick_card", 1)) == "ILLEGAL_ACTION"
    first = state.players[0].pick[0]
    state = R.apply(state, Action("timeout", 0)).state
    assert state.players[0].hole[2] == first and state.to_act == 0
    assert "fold" in R.legal_actions(state, 0)


def test_parse_action_reads_card2_and_pick_card() -> None:
    action = R.parse_action(0, {"kind": "play_card", "index": 0, "card": "7C", "card2": "9D"})
    assert action == Action("play_card", 0, card="7C", card2="9D")
    assert R.parse_action(0, {"kind": "pick_card", "index": 1}) == Action("pick_card", 0, index=1)
    for bad in ("ZZ", 5, True):
        with pytest.raises(EngineError):
            R.parse_action(0, {"kind": "play_card", "index": 0, "card2": bad})


# ----------------------------------------------------------------------------- the deal
def test_the_deal_order_is_unchanged_with_the_catalog() -> None:
    """With ``CATALOG`` the chaos hands are dealt exactly as before the upgrades (recorded on
    main before this change: the first 8 hands of 50 seeds)."""
    dealt = []
    for n in range(50):
        state = R.setup(PokerConfig(seats=4, events_mode=ON), n.to_bytes(16, "big"))
        while state.hand_no < 8 and state.phase is Phase.BETTING:
            state = next_hand(state)
        dealt.append(tuple(p.chaos_hand for p in state.players))
    digest = hashlib.sha256(repr(dealt).encode()).hexdigest()
    assert digest == "62b8b58fa170aa055c717d92a9ef0bbc48c7ca887333760d6cc0ed7e3c8b286f"
    assert not any(card.endswith("+") for hands in dealt for hand in hands for card in hand)
