"""The Coringa only from the flop on (wave 1 spec §11.3): it is played on my own turn once the board
has cards, choosing its board card at once. Before the flop it waits in the hand; no hand ever stops
for a choice (``choose_wild`` and the choosing phase are gone)."""

from __future__ import annotations

import pytest

from app.engine.core.types import EngineError
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import WILD_CARD
from app.engine.poker.state import Action, Phase, PokerState, Street
from tests.unit.engine.poker_helpers import R, act, play, rig, table

ON = EventsMode.RANDOM


def refused(state: PokerState, action: Action) -> str:
    with pytest.raises(EngineError) as exc:
        R.apply(state, action)
    return exc.value.code


def check_down(state: PokerState) -> PokerState:
    """Everyone checks until the hand ends."""
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        state = act(state, state.to_act, "check")  # type: ignore[arg-type]
    return state


def three_handed(held: dict[int, tuple[str, ...]]) -> PokerState:
    """Button 2: SB 0, BB 1, seat 2 opens; after the flop seat 0 acts first."""
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    return rig(s, {0: "AS AH", 1: "KS KH", 2: "QC JC"}, board="AC 7D 2S 9H 4C")


def to_the_flop(s: PokerState) -> PokerState:
    s = act(act(act(s, 2, "call"), 0, "call"), 1, "check")
    assert s.street is Street.FLOP and s.to_act == 0
    return s


@pytest.mark.parametrize("card", [WILD_CARD, upgraded(WILD_CARD)])
def test_wild_is_not_playable_before_the_flop(card: str) -> None:
    s = three_handed({2: (card,)})
    you = R.view(s, 2)["you"]
    assert s.to_act == 2 and you["playable_cards"] == [] and "play_card" not in you["legal"]
    assert refused(s, Action("play_card", 2, index=0)) == "CARD_NOT_PLAYABLE"
    assert refused(s, Action("play_card", 2, index=0, card="AC")) == "CARD_NOT_PLAYABLE"


def test_wild_is_playable_from_the_flop() -> None:
    s = to_the_flop(three_handed({0: (WILD_CARD,)}))
    you = R.view(s, 0)["you"]
    assert you["playable_cards"] == [0] and you["needs"] == [{"card": ["AC", "7D", "2S"]}]
    s = play(s, 0, card="7D")
    assert s.players[0].wild == "7D" and s.to_act == 0  # a card never spends the turn
    assert refused(to_the_flop(three_handed({0: (WILD_CARD,)})), Action("play_card", 0)) == (
        "ILLEGAL_ACTION"
    )  # the board card is chosen at once


def test_choose_wild_is_an_unknown_action() -> None:
    with pytest.raises(EngineError) as exc:
        R.parse_action(2, {"kind": "choose_wild", "card": "7D"})
    assert exc.value.code == "ILLEGAL_ACTION"
    assert set(Phase) == {Phase.BETTING, Phase.HAND_END, Phase.OVER}


def test_no_seat_waits_for_a_choice_at_the_flop() -> None:
    s = to_the_flop(three_handed({2: (WILD_CARD,), 0: (WILD_CARD,)}))
    assert s.phase is Phase.BETTING and R.pending_seats(s) == (0,)
    assert all("choosing" not in seat for seat in R.view(s, None)["seats"])
    assert "wild_choices" not in R.view(s, 2)["you"]


def test_two_seats_may_choose_the_same_board_card() -> None:
    s = to_the_flop(three_handed({0: (WILD_CARD,), 2: (WILD_CARD,)}))
    s = act(play(s, 0, card="7D"), 0, "check")
    s = act(s, 1, "check")
    s = act(play(s, 2, card="7D"), 2, "check")
    assert s.players[0].wild == s.players[2].wild == "7D" and s.players[1].wild is None
    s = check_down(s)
    last = s.last_hand
    assert last is not None and last.pots[0].winners == (0,)
    shown = {h.seat: (h.category, h.wild) for h in last.shown}
    # Four aces for seat 0; seat 2's 7 makes the fifth club of its flush; seat 1 has no wild.
    assert shown == {0: ("four_of_a_kind", "7D"), 1: ("pair", None), 2: ("flush", "7D")}


def test_the_shown_hand_carries_its_wilds_value() -> None:
    s = to_the_flop(three_handed({0: (WILD_CARD,), 2: (WILD_CARD,)}))
    s = act(act(play(s, 0, card="7D"), 0, "check"), 1, "check")
    s = check_down(play(s, 2, card="7D"))
    shown = {h["seat"]: h for h in R.view(s, None)["last_hand"]["shown"]}
    assert shown[0]["wild"] == "7D" and shown[0]["wild_as"][0] == "A"
    assert shown[2]["wild"] == "7D" and shown[2]["wild_as"] == "KC"
    assert shown[1]["wild"] is None and shown[1]["wild_as"] is None


def test_an_unplayed_wild_stays_in_the_hand_for_a_later_hand() -> None:
    s = three_handed({2: (WILD_CARD,)})
    s = act(act(act(s, 2, "raise", 100), 0, "fold"), 1, "fold")
    assert s.hand_no == 2 and s.players[2].chaos_hand == (WILD_CARD,)
    assert all(p.wild is None for p in s.players)
