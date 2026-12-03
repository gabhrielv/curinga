"""The Mordaça goes with a bet, a raise or a call (wave 1 spec §11.3): the table's bet after that
action is the cap until the betting round ends (Mordaça+: until the hand ends, and later rounds bet
and raise up to it). It is never played alone, never with a check or a fold, never under a cap."""

from __future__ import annotations

from typing import Any

import pytest

from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import GAG
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerState, Street
from tests.unit.engine.poker_helpers import table

RW = PokerRules(WAVE1_CATALOG)
ON = EventsMode.RANDOM


def seats(chips: list[int], chaos: dict[int, tuple[str, ...]]) -> PokerState:
    """Seat 0 is the button. Heads-up it posts the small blind and opens; three-handed seat 1
    posts the small blind, seat 2 the big one, and seat 0 opens."""
    return table(chips, button=0, chaos=chaos, rules=RW, events_mode=ON)


def act(state: PokerState, seat: int, kind: str, **kw: Any) -> PokerState:
    return RW.apply(state, Action(kind, seat, **kw)).state


def refused(state: PokerState, action: Action) -> str:
    with pytest.raises(EngineError) as exc:
        RW.apply(state, action)
    return exc.value.code


def chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)


def check_down(state: PokerState) -> PokerState:
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        seat = state.to_act
        assert seat is not None
        kind = "check" if "check" in RW.legal_actions(state, seat) else "call"
        state = act(state, seat, kind)
    return state


def test_gag_goes_with_a_call_and_caps_the_round() -> None:
    state = seats([1000, 1000, 1000], {0: (GAG,)})
    assert RW.view(state, 0)["you"]["gag"] == 0
    state = act(state, 0, "call", gag=0)
    view = RW.view(state, 1)
    assert view["cap"] == {"owner": 0, "amount": 20, "hand": False}
    assert set(RW.legal_actions(state, 1)) == {"fold", "call"}
    assert state.players[0].chaos_hand == ()
    assert [(p["id"], p["owner"]) for p in view["events"]["active"]] == [(GAG, 0)]
    # the card is staged right after the action it went with
    assert view["events"]["active"][0]["at"] == len(view["history"])


def test_gag_with_a_raise_caps_at_the_raise() -> None:
    state = act(seats([1000, 1000, 1000], {0: (GAG,)}), 0, "raise", amount=120, gag=0)
    assert RW.view(state, 1)["cap"] == {"owner": 0, "amount": 120, "hand": False}
    assert set(RW.legal_actions(state, 1)) == {"fold", "call"}
    assert refused(state, Action("raise", 1, amount=240)) == "ILLEGAL_ACTION"


def test_gag_cap_ends_with_its_street() -> None:
    state = act(seats([1000, 1000], {0: (GAG,)}), 0, "call", gag=0)
    assert set(RW.legal_actions(state, 1)) == {"fold", "check"}  # the big blind may not raise
    state = act(state, 1, "check")
    assert state.street is Street.FLOP and state.to_act == 1
    assert RW.view(state, 1)["cap"] is None
    assert "raise" in RW.legal_actions(state, 1)


def test_gag_plus_caps_later_streets() -> None:
    state = act(seats([1000, 1000], {0: (upgraded(GAG),)}), 0, "raise", amount=60, gag=0)
    assert RW.view(state, 1)["cap"] == {"owner": 0, "amount": 60, "hand": True}
    state = act(state, 1, "call")
    assert state.street is Street.FLOP and state.to_act == 1
    you = RW.view(state, 1)["you"]
    assert "raise" in you["legal"] and you["raise"]["max"] == 60
    assert refused(state, Action("raise", 1, amount=61)) == "ILLEGAL_ACTION"
    state = act(state, 1, "raise", amount=60)
    assert set(RW.legal_actions(state, 0)) == {"fold", "call"}  # the cap is the bet now


def test_gag_is_never_played_alone() -> None:
    state = seats([1000, 1000], {0: (GAG,)})
    assert RW.view(state, 0)["you"]["playable_cards"] == []
    assert "play_card" not in RW.legal_actions(state, 0)
    assert refused(state, Action("play_card", 0, index=0)) == "CARD_NOT_PLAYABLE"


@pytest.mark.parametrize("kind", ["check", "fold", "play_card", "pick_card"])
def test_gag_never_goes_with_a_check_or_a_fold(kind: str) -> None:
    with pytest.raises(EngineError) as exc:
        RW.parse_action(0, {"kind": kind, "gag": 0})
    assert exc.value.code == "ILLEGAL_ACTION"


@pytest.mark.parametrize("gag", ["0", True, 1.0, None])
def test_gag_must_be_an_index(gag: object) -> None:
    with pytest.raises(EngineError) as exc:
        RW.parse_action(0, {"kind": "call", "gag": gag})
    assert exc.value.code == "ILLEGAL_ACTION"


def test_parse_reads_the_gag() -> None:
    assert RW.parse_action(0, {"kind": "raise", "amount": 60, "gag": 1}).gag == 1
    assert RW.parse_action(0, {"kind": "call"}).gag == -1


def test_gag_needs_a_mordaca_at_that_index() -> None:
    state = seats([1000, 1000, 1000], {0: ("poker.spy_card", GAG)})
    assert RW.view(state, 0)["you"]["gag"] == 1
    assert refused(state, Action("call", 0, gag=0)) == "CARD_NOT_PLAYABLE"
    assert refused(state, Action("call", 0, gag=5)) == "CARD_NOT_PLAYABLE"
    assert refused(seats([1000, 1000], {}), Action("call", 0, gag=0)) == "CARD_NOT_PLAYABLE"


def test_gag_not_while_a_cap_holds() -> None:
    state = act(seats([1000, 1000, 1000], {0: (GAG,), 1: (GAG,)}), 0, "call", gag=0)
    assert RW.view(state, 1)["you"]["gag"] is None
    assert refused(state, Action("call", 1, gag=0)) == "CARD_NOT_PLAYABLE"


def test_one_gag_per_seat_and_hand() -> None:
    state = act(seats([1000, 1000], {0: (GAG, GAG)}), 0, "call", gag=0)
    state = act(state, 1, "check")
    state = act(state, 1, "raise", amount=40)
    assert RW.view(state, 0)["you"]["gag"] is None  # the second waits for another hand


def test_gag_off_with_chaos_off() -> None:
    state = table([1000, 1000], button=0, chaos={0: (GAG,)}, rules=RW, events_mode=EventsMode.OFF)
    assert RW.view(state, 0)["you"]["gag"] is None


def test_gag_on_a_short_all_in_call_caps_at_the_table_bet() -> None:
    state = seats([1000, 200, 1000], {1: (GAG,)})
    total = chips(state)
    state = act(state, 0, "raise", amount=600)
    state = act(state, 1, "call", gag=0)  # all of its 200
    assert RW.view(state, 2)["cap"] == {"owner": 1, "amount": 600, "hand": False}
    assert set(RW.legal_actions(state, 2)) == {"fold", "call"}
    state = act(state, 2, "call")
    assert state.street is Street.FLOP and "raise" in RW.legal_actions(state, 2)
    state = check_down(state)
    assert state.hand_no == 2 and chips(state) == total


def test_gag_that_closes_the_round_caps_nothing_after_it() -> None:
    state = seats([1000, 1000, 1000], {2: (GAG,)})
    state = act(act(state, 0, "raise", amount=60), 1, "call")
    state = act(state, 2, "call", gag=0)  # the big blind closes the round
    assert state.street is Street.FLOP
    view = RW.view(state, 1)
    assert view["cap"] is None and "raise" in RW.legal_actions(state, 1)
    assert [(p["id"], p["owner"]) for p in view["events"]["active"]] == [(GAG, 2)]


def test_gag_with_an_all_in_caps_at_it() -> None:
    state = seats([1000, 300, 1000], {1: (GAG,)})
    state = act(state, 0, "call")
    state = act(state, 1, "all_in", gag=0)
    assert RW.view(state, 2)["cap"] == {"owner": 1, "amount": 300, "hand": False}
    assert set(RW.legal_actions(state, 2)) == {"fold", "call"}


def test_the_cap_leaves_with_the_hand() -> None:
    state = act(seats([1000, 1000], {0: (upgraded(GAG),)}), 0, "call", gag=0)
    state = check_down(state)
    assert state.hand_no == 2 and state.cap is None and RW.view(state, 0)["cap"] is None
