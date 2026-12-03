"""The view fields the wave 1 cards need on the table (plan 2026-12-03-poker-wave1-table, Task 4):
what my Rede would give back now, each refund of the last hand, and the rank a Degrau counted as
(and whether it sank under a real hand of that rank)."""

from __future__ import annotations

from typing import Any

from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import Fact
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import SAFETY_NET, STEP_UP
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerState
from tests.unit.engine.poker_helpers import rig, table

RW = PokerRules(WAVE1_CATALOG)
ON = EventsMode.RANDOM


def seats(chips: list[int], chaos: dict[int, tuple[str, ...]]) -> PokerState:
    """Seat 0 is the button: heads-up it posts the small blind and opens; three-handed seat 0
    opens, seat 1 posts the small blind and seat 2 the big one."""
    return table(chips, button=0, chaos=chaos, rules=RW, events_mode=ON)


def act(
    state: PokerState, seat: int, kind: str, facts: list[Fact] | None = None, **kw: Any
) -> PokerState:
    transition = RW.apply(state, Action(kind, seat, **kw))  # type: ignore[arg-type]
    if facts is not None:
        facts.extend(transition.facts)
    return transition.state


def check_down(state: PokerState, facts: list[Fact]) -> PokerState:
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        seat = state.to_act
        assert seat is not None
        kind = "check" if "check" in RW.legal_actions(state, seat) else "call"
        state = act(state, seat, kind, facts)
    return state


def chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)


def refunds(facts: list[Fact]) -> list[dict[str, int]]:
    return [dict(f.data) for f in facts if f.name == "net_refund"]


def test_you_net_grows_with_what_i_put_in() -> None:
    state = seats([1000, 1000], {0: (SAFETY_NET,), 1: (upgraded(SAFETY_NET),)})
    assert RW.view(state, 0)["you"]["net"] == 0  # no Rede played yet
    state = act(state, 0, "play_card", index=0)
    assert RW.view(state, 0)["you"]["net"] == 5  # half of the small blind
    state = act(state, 0, "raise", amount=180)
    assert RW.view(state, 0)["you"]["net"] == 90
    assert RW.view(state, 1)["you"]["net"] == 0  # another seat's Rede is not mine
    state = act(act(state, 1, "play_card", index=0), 1, "call")
    assert RW.view(state, 1)["you"]["net"] == 135  # Rede+: three quarters of 180


def test_last_hand_lists_each_refund() -> None:
    state = seats([1000, 1000], {0: (SAFETY_NET,)})
    state = rig(state, {0: "7C 2D", 1: "AS AD"}, board="KH 9S 4C 3D 8H")
    facts: list[Fact] = []
    state = act(act(state, 0, "play_card", index=0), 0, "call", facts)
    state = check_down(state, facts)
    last = RW.view(state, 1)["last_hand"]
    assert last["refunds"] == [{"seat": 0, "amount": 10}] == refunds(facts)
    # a hand won before the showdown, or with no Rede, refunds nothing
    state = act(state, state.to_act or 0, "fold")
    assert RW.view(state, 0)["last_hand"]["refunds"] == []


def test_net_refunds_conserve_chips_with_side_pots() -> None:
    state = seats([300, 1000, 1000], {0: (SAFETY_NET,)})
    state = rig(state, {0: "7C 2D", 1: "AS AD", 2: "KS KD"}, board="QH 9S 4C 3D 8H")
    total = chips(state)
    facts: list[Fact] = []
    state = act(act(state, 0, "play_card", index=0), 0, "all_in", facts)
    state = act(act(state, 1, "call", facts), 2, "call", facts)
    state = check_down(state, facts)
    assert chips(state) == total
    last = RW.view(state, 0)["last_hand"]
    assert last["refunds"] == [{"seat": 0, "amount": 150}] == refunds(facts)
    assert last["deltas"][0] == -150  # 300 in, 150 back (the next hand's blind is already in)


def degrau(opponent: str, card: str = STEP_UP) -> dict[str, Any]:
    """Heads-up: I (seat 0) play a Degrau with a pair of aces and check down against
    ``opponent``; the last hand's shown hands by seat."""
    state = seats([1000, 1000], {0: (card,)})
    state = rig(state, {0: "AS 7D", 1: opponent}, board="AH 9C 5D 3S 2C")
    facts: list[Fact] = []
    state = act(act(state, 0, "play_card", index=0), 0, "call", facts)
    state = check_down(state, facts)
    return {s["seat"]: s for s in RW.view(state, 1)["last_hand"]["shown"]}


def test_stepped_rank_and_step_sank() -> None:
    # my Par counts as Dois pares against a king high: it stepped and holds
    shown = degrau("KH QC")
    assert shown[0]["rank"] == "pair" and shown[0]["stepped"] is True
    assert shown[0]["stepped_rank"] == "two_pair" and shown[0]["step_sank"] is False
    assert shown[1]["stepped_rank"] is None and shown[1]["step_sank"] is False
    # against real Dois pares (nines and fives) it sank: the real hand of that rank wins
    shown = degrau("9H 5S")
    assert shown[1]["rank"] == "two_pair"
    assert shown[0]["stepped_rank"] == "two_pair" and shown[0]["step_sank"] is True
    # Degrau+ counts above a real hand of that rank: it never sinks
    shown = degrau("9H 5S", upgraded(STEP_UP))
    assert shown[0]["stepped_rank"] == "two_pair" and shown[0]["step_sank"] is False
