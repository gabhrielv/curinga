"""The Coringa played before the flop (spec F2 §3.5, §4, §8): it goes with no card, and when the
flop comes the hand stops in a choosing phase where each owner still in the hand picks one of the
flop's three cards, one at a time from the button's left. Nobody bets meanwhile."""

from __future__ import annotations

import pytest

from app.engine.core.types import EngineError
from app.engine.events.modes import EventsMode
from app.engine.poker.choices import best_wild
from app.engine.poker.events import INVERTED_HAND, WILD_CARD
from app.engine.poker.state import Action, Phase, PokerState, Street
from tests.unit.engine.poker_helpers import R, act, play, rig, table

ON = EventsMode.RANDOM
BETS = ("fold", "check", "call", "raise", "all_in")


def choose(state: PokerState, seat: int, card: str) -> PokerState:
    return R.apply(state, Action("choose_wild", seat, card=card)).state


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


def choosing(state: PokerState) -> list[bool]:
    return [seat["choosing"] for seat in R.view(state, None)["seats"]]


def test_a_preflop_wild_waits_for_the_flop_and_holds_the_hand() -> None:
    # Three-handed, button 2: SB 0, BB 1, seat 2 opens; after the flop seat 0 acts first.
    held = {0: (INVERTED_HAND,), 2: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = rig(s, {0: "QC JD", 1: "KS KH", 2: "AS AH"}, board="AC 7D 2S 9H 4C")
    assert s.to_act == 2 and R.card_needs(s, 2, 0) == {}
    s = play(s, 2)  # no card: there is no board to choose from yet
    assert s.players[2].wild_pending and s.players[2].wild is None
    assert s.to_act == 2 and s.street is Street.PREFLOP  # the turn stays mine
    s = act(s, 2, "call")
    # A pending Coringa is a Coringa in the hand: no inverted hand with it.
    assert s.to_act == 0 and R.playable_indices(s, 0) == ()
    s = act(act(s, 0, "call"), 1, "check")

    assert s.phase is Phase.CHOOSING and s.street is Street.FLOP
    assert s.board == ("AC", "7D", "2S") and s.to_act is None
    assert R.pending_seats(s) == (2,)
    assert choosing(s) == [False, False, True]
    for seat in (0, 1, 2, None):
        view = R.view(s, seat)
        assert view["phase"] == "choosing" and view["to_act"] is None
        assert [x["choosing"] for x in view["seats"]] == [False, False, True]
        if view["you"] is not None:
            mine = seat == 2
            assert view["you"]["wild_choices"] == (["AC", "7D", "2S"] if mine else None)
            assert view["you"]["legal"] == (["choose_wild"] if mine else [])
    for seat in (0, 1, 2):
        for kind in BETS:
            code = refused(s, Action(kind, seat, amount=100))  # type: ignore[arg-type]
            assert code == "NOT_YOUR_TURN", (seat, kind)
    assert refused(s, Action("play_card", 0)) == "CARD_NOT_PLAYABLE"

    s = choose(s, 2, "7D")
    assert s.players[2].wild == "7D" and not s.players[2].wild_pending
    assert s.phase is Phase.BETTING and s.street is Street.FLOP and s.to_act == 0
    assert R.pending_seats(s) == (0,) and choosing(s) == [False, False, False]
    assert R.view(s, 2)["you"]["wild_choices"] is None
    assert [x["wild"] for x in R.view(s, 0)["seats"]] == [None, None, "7D"]
    assert R.view(s, 2)["you"]["hand_rank"] == "four_of_a_kind"  # A A A and the 7 as an ace


def test_two_pending_wilds_choose_one_at_a_time_from_the_button() -> None:
    # Four seats, button 0: SB 1, BB 2, seat 3 opens. From the button's left the order is
    # 1, 2, 3, 0, so seat 3 chooses before seat 0.
    held = {0: (WILD_CARD,), 3: (WILD_CARD,)}
    s = table([1000] * 4, button=0, chaos=held, events_mode=ON)
    assert s.to_act == 3
    s = act(play(s, 3), 3, "call")
    s = act(play(s, 0), 0, "call")
    s = act(act(s, 1, "call"), 2, "check")
    assert s.phase is Phase.CHOOSING and s.to_act is None
    assert R.pending_seats(s) == (3,) and choosing(s) == [False, False, False, True]
    assert R.view(s, 3)["you"]["wild_choices"] == list(s.board)
    assert R.view(s, 0)["you"]["wild_choices"] is None
    assert R.legal_actions(s, 0) == ()
    waiting = R.decision_key(s, 0)
    assert refused(s, Action("choose_wild", 0, card=s.board[0])) == "NOT_YOUR_TURN"

    s = choose(s, 3, s.board[1])
    assert s.phase is Phase.CHOOSING and s.to_act is None
    assert R.pending_seats(s) == (0,) and choosing(s) == [True, False, False, False]
    assert R.decision_key(s, 0) != waiting  # its own clock starts now
    assert R.view(s, 0)["you"]["wild_choices"] == list(s.board)
    assert R.view(s, 3)["you"]["wild_choices"] is None
    assert refused(s, Action("choose_wild", 3, card=s.board[0])) == "NOT_YOUR_TURN"

    s = choose(s, 0, s.board[2])
    assert s.phase is Phase.BETTING and s.to_act == 1  # the first seat after the button
    assert [p.wild for p in s.players] == [s.board[2], None, None, s.board[1]]


def test_a_choose_wild_off_turn_is_not_your_turn() -> None:
    """Spec F2 §8: a ``choose_wild`` with no choice due is NOT_YOUR_TURN, like a bet off turn."""
    s = table([1000, 1000, 1000], button=2, chaos={2: (WILD_CARD,)}, events_mode=ON)
    s = play(s, 2)
    assert s.players[2].wild_pending and s.phase is Phase.BETTING
    for seat in (0, 1, 2):  # before the flop nobody chooses, the owner included
        assert refused(s, Action("choose_wild", seat, card="AS")) == "NOT_YOUR_TURN"
    assert "choose_wild" not in R.legal_actions(s, 2)


def test_a_choose_wild_outside_the_flop_is_illegal() -> None:
    s = table([1000, 1000, 1000], button=2, chaos={2: (WILD_CARD,)}, events_mode=ON)
    s = rig(s, {0: "QC JD", 1: "5S 6S", 2: "AS AH"}, board="AC 7D 2S 9H 4C")
    s = act(act(act(play(s, 2), 2, "call"), 0, "call"), 1, "check")
    assert s.phase is Phase.CHOOSING and R.pending_seats(s) == (2,)
    # No card, my own card, the turn still in the deck, a card nobody holds.
    for card in ("", "AS", "9H", "KD"):
        assert refused(s, Action("choose_wild", 2, card=card)) == "ILLEGAL_ACTION", card
    assert R.parse_action(2, {"kind": "choose_wild", "card": "7D"}) == Action(
        "choose_wild", 2, card="7D"
    )
    with pytest.raises(EngineError) as exc:
        R.parse_action(2, {"kind": "choose_wild", "card": "7d"})
    assert exc.value.code == "ILLEGAL_ACTION"
    assert choose(s, 2, "AC").players[2].wild == "AC"


def test_the_wild_choice_times_out_to_the_best_card() -> None:
    """Spec F2 §4: on the timeout the engine keeps the card that gives the owner the best hand
    (ties: the first of the flop)."""
    for hole, flop, best in (("AS AH", "7D AC 2S", "2S"), ("AS KH", "7D 7C 7H", "7D")):
        s = table([1000, 1000, 1000], button=2, chaos={2: (WILD_CARD,)}, events_mode=ON)
        s = rig(s, {0: "QC JD", 1: "5S 6S", 2: hole}, board=f"{flop} 9H 4C")
        s = act(act(act(play(s, 2), 2, "call"), 0, "call"), 1, "check")
        assert s.phase is Phase.CHOOSING
        assert best_wild(hole.split(), s.board, s.board) == best
        for seat in (0, 1):
            assert refused(s, Action("timeout", seat)) == "NOT_YOUR_TURN"
        timed_out = R.apply(s, Action("timeout", 2)).state
        assert timed_out == choose(s, 2, best)
        assert timed_out.players[2].wild == best and timed_out.phase is Phase.BETTING


def test_a_folded_owner_loses_the_pending_wild_and_the_flop_plays_on() -> None:
    held = {0: (INVERTED_HAND,), 2: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = act(play(s, 2), 2, "fold")
    assert not s.players[2].wild_pending and s.players[2].wild is None
    s = act(act(s, 0, "call"), 1, "check")
    assert s.phase is Phase.BETTING and s.street is Street.FLOP and s.to_act == 0
    assert R.pending_seats(s) == (0,) and choosing(s) == [False, False, False]
    assert all(p.wild is None for p in s.players)
    # The lost Coringa still counts as played: no inverted hand in this hand (spec F2 §3.5).
    assert R.playable_indices(s, 0) == ()


def test_a_preflop_wild_is_chosen_before_an_all_in_board_runs_out() -> None:
    # Heads-up, button 0 posts the small blind and acts first. Only the 2 as seat 0's wild makes
    # its straight (7 8 9 T and the wild as a jack); the 9 or the ten as wild lose to the aces.
    def all_in() -> PokerState:
        s = table([1000, 1000], button=0, chaos={0: (WILD_CARD,)}, events_mode=ON)
        s = rig(s, {0: "7C 8C", 1: "AS AH"}, board="9D TH 2S 3C 4D")
        s = act(act(play(s, 0), 0, "all_in"), 1, "call")
        assert all(p.all_in for p in s.players)
        return s

    s = all_in()
    assert s.phase is Phase.CHOOSING and s.board == ("9D", "TH", "2S")
    assert s.to_act is None and R.pending_seats(s) == (0,) and s.last_hand is None
    assert R.view(s, 0)["you"]["wild_choices"] == ["9D", "TH", "2S"]
    assert best_wild(["7C", "8C"], s.board, s.board) == "2S"

    done = R.apply(s, Action("choose_wild", 0, card="2S"))
    last = done.state.last_hand
    assert last is not None and last.board == ("9D", "TH", "2S", "3C", "4D")
    assert "showdown" in {fact.name for fact in done.facts}
    assert last.pots[0].winners == (0,)
    shown = {h.seat: (h.category, h.wild) for h in last.shown}
    assert shown == {0: ("straight", "2S"), 1: ("pair", None)}

    other = choose(all_in(), 0, "9D").last_hand
    assert other is not None and other.pots[0].winners == (1,)


def test_two_seats_may_choose_the_same_board_card() -> None:
    # Button 2: seat 2 opens; from the button's left seat 0 chooses first, then seat 2.
    held = {0: (WILD_CARD,), 2: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = rig(s, {0: "AS AH", 1: "KS KH", 2: "QC JC"}, board="AC 7D 2S 9H 4C")
    s = act(play(s, 2), 2, "call")
    s = act(play(s, 0), 0, "call")
    s = act(s, 1, "check")
    assert R.pending_seats(s) == (0,)
    s = choose(s, 0, "7D")
    assert R.pending_seats(s) == (2,)
    s = choose(s, 2, "7D")
    assert s.players[0].wild == s.players[2].wild == "7D" and s.players[1].wild is None
    s = check_down(s)
    last = s.last_hand
    assert last is not None and last.pots[0].winners == (0,)
    shown = {h.seat: (h.category, h.wild) for h in last.shown}
    # Four aces for seat 0; seat 2's 7 makes the fifth club of its flush; seat 1 has no wild.
    assert shown == {0: ("four_of_a_kind", "7D"), 1: ("pair", None), 2: ("flush", "7D")}


def test_the_shown_hand_carries_its_wilds_value() -> None:
    # The same hand: seat 0's wild is a fourth ace, seat 2's the king of clubs of its flush.
    held = {0: (WILD_CARD,), 2: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = rig(s, {0: "AS AH", 1: "KS KH", 2: "QC JC"}, board="AC 7D 2S 9H 4C")
    s = act(play(s, 2), 2, "call")
    s = act(play(s, 0), 0, "call")
    s = choose(choose(act(s, 1, "check"), 0, "7D"), 2, "7D")
    s = check_down(s)
    shown = {h["seat"]: h for h in R.view(s, None)["last_hand"]["shown"]}
    assert shown[0]["wild"] == "7D" and shown[0]["wild_as"][0] == "A"
    assert shown[2]["wild"] == "7D" and shown[2]["wild_as"] == "KC"
    assert shown[1]["wild"] is None and shown[1]["wild_as"] is None


def test_the_pending_wild_ends_with_the_hand() -> None:
    held = {2: (WILD_CARD,)}
    s = table([1000, 1000, 1000], button=2, chaos=held, events_mode=ON)
    s = act(act(play(s, 2), 2, "raise", 100), 0, "fold")
    s = act(s, 1, "fold")  # seat 2 wins before any flop: the Coringa never gets its card
    assert s.hand_no == 2 and s.phase is Phase.BETTING
    assert all(not p.wild_pending and p.wild is None for p in s.players)
