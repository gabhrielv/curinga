"""No-Limit Hold'em rules: blinds, order, raises, all-ins, pots, showdown and the match."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.core.types import EngineError
from app.engine.events.modes import EventsMode
from app.engine.poker.state import Action, Phase, PokerConfig, Street, blinds_at
from tests.unit.engine.poker_helpers import R, act, rig, table, total_chips


def test_blind_levels_follow_the_table_then_double() -> None:
    assert [blinds_at(i) for i in range(4)] == [(10, 20), (15, 30), (25, 50), (50, 100)]
    assert blinds_at(12) == (1000, 2000)
    assert blinds_at(13) == (2000, 4000) and blinds_at(14) == (4000, 8000)


def test_three_handed_blinds_sit_left_of_the_button_and_the_next_seat_opens() -> None:
    s = table([1000, 1000, 1000], button=0)
    assert (s.sb_seat, s.bb_seat, s.to_act) == (1, 2, 0)
    assert [p.bet for p in s.players] == [0, 10, 20] and s.current_bet == 20
    assert [h.kind for h in s.history] == ["small_blind", "big_blind"]


def test_heads_up_the_button_posts_the_small_blind_and_acts_first_only_preflop() -> None:
    s = table([1000, 1000], button=1)
    assert (s.sb_seat, s.bb_seat, s.to_act) == (1, 0, 1)
    s = act(s, 1, "call")
    assert s.to_act == 0  # the big blind still has the option
    s = act(s, 0, "check")
    assert s.street is Street.FLOP and len(s.board) == 3 and s.to_act == 0  # BB first postflop


def test_the_level_rises_on_the_hand_after_the_last_of_the_level() -> None:
    s = table([1000, 1000], button=0, hands_per_level=1)
    assert s.blinds == (10, 20)
    s = act(s, s.to_act, "fold")  # type: ignore[arg-type]
    assert s.hand_no == 2 and s.blinds == (15, 30)


def test_a_short_big_blind_goes_all_in_but_the_call_stays_a_full_big_blind() -> None:
    s = table([1000, 1000, 15], button=0)
    assert s.players[2].bet == 15 and s.players[2].all_in
    # Tournament standard (spec F2 §3.3): the others still call the full big blind.
    assert s.current_bet == 20 and s.min_raise == 20 and R.min_raise_to(s) == 40
    you = R.view(s, 0)["you"]
    assert you["to_call"] == 20 and you["raise"]["min"] == 40


def test_a_small_blind_already_covering_a_short_all_in_big_blind_has_nothing_to_decide() -> None:
    s = table([1000, 1000, 5], button=0)  # the big blind posts its last 5
    s = rig(s, {1: "AS AD", 2: "2C 3D"}, board="KS 7H 9C 4D 8S")
    s = act(s, 0, "fold")  # the small blind's 10 already covers the big blind's whole stake
    assert s.hand_no == 2  # the hand ran out without waiting on anyone
    assert s.last_hand is not None and s.last_hand.hand_no == 1 and len(s.last_hand.board) == 5
    assert s.last_hand.deltas == (0, 5, -5)  # it wins the 5 it could; the other 5 came back
    assert total_chips(s) == 2005


def test_another_seat_acting_never_turns_my_off_turn_card_play_stale() -> None:
    s = table([1000, 1000, 1000], button=0)  # seat 0 opens; seat 2 waits
    waiting = R.decision_key(s, 2)
    s = act(s, 0, "raise", 60)
    assert s.to_act == 1
    assert R.decision_key(s, 2) == waiting  # only my own hand or seat would change what I may do
    assert R.decision_key(s, 1) != R.decision_key(
        table([1000, 1000, 1000], button=0), 1
    )  # the new actor's did


def test_blinds_that_put_everyone_all_in_play_the_hand_out_without_a_decision() -> None:
    s = table([10, 20], button=0)  # the button posts its last 10, the big blind its last 20
    assert s.last_hand is not None and len(s.last_hand.board) == 5
    assert s.last_hand.hand_no == 1 and {h.seat for h in s.last_hand.shown} == {0, 1}
    assert s.phase is Phase.OVER or s.hand_no == 2  # never stuck waiting on nobody
    assert sum(p.chips for p in s.players) + sum(p.invested for p in s.players) == 30


def test_the_minimum_raise_is_the_last_raise_and_at_least_a_big_blind() -> None:
    s = table([1000, 1000, 1000], button=0)
    with pytest.raises(EngineError):
        act(s, 0, "raise", 39)
    s = act(s, 0, "raise", 60)  # a raise of 40
    assert s.min_raise == 40 and R.min_raise_to(s) == 100
    with pytest.raises(EngineError):
        act(s, 1, "raise", 99)
    s = act(s, 1, "raise", 100)
    assert s.current_bet == 100 and s.to_act == 2


def test_an_all_in_smaller_than_a_full_raise_does_not_reopen_the_action() -> None:
    s = table([1000, 1000, 1000, 170], button=3)  # seats 0/1 blinds, 2 opens, 3 is short
    s = act(s, 2, "raise", 100)  # a raise of 80: min re-raise to 180
    s = act(s, 3, "all_in")  # to 170: short of a full raise
    assert s.current_bet == 170 and s.min_raise == 80
    s = act(s, 0, "call")
    s = act(s, 1, "call")
    assert s.to_act == 2
    assert set(R.legal_actions(s, 2)) == {"fold", "call"}  # seat 2 already acted: no re-raise
    with pytest.raises(EngineError):
        act(s, 2, "raise", 400)


def test_short_all_ins_that_add_up_to_a_full_raise_reopen_the_action() -> None:
    """Tournament rule (TDA): a seat that already acted may raise again once the short all-ins it
    faces add up to at least a full raise; a single short all-in still does not reopen it (RF-2)."""
    s = table([2000, 150, 200, 2000], button=0)
    s = act(s, 3, "raise", 100)  # a raise of 80
    s = act(s, 0, "call")
    s = act(s, 1, "all_in")  # 150: 50 more, short of a full raise
    assert s.to_act == 2
    s = act(s, 2, "all_in")  # 200: 50 more again, 100 in all since seat 3 and the button acted
    assert s.to_act == 3
    assert {"raise", "all_in"} <= set(R.legal_actions(s, 3))
    assert R.min_raise_to(s) == 280  # still a full raise over the last full raise
    s = act(s, 3, "call")
    assert s.to_act == 0 and "raise" in R.legal_actions(s, 0)  # the caller faces 100 too


def test_a_full_raise_reopens_the_action() -> None:
    s = table([1000, 1000, 1000, 400], button=3)
    s = act(s, 2, "raise", 100)
    s = act(s, 3, "all_in")  # to 400: a full raise of 300
    s = act(s, 0, "call")
    s = act(s, 1, "fold")
    assert "raise" in R.legal_actions(s, 2)


def test_nobody_raises_when_nobody_is_left_to_answer() -> None:
    s = table([1000, 1000, 1000, 400], button=3)
    s = act(s, 2, "raise", 100)
    s = act(s, 3, "all_in")
    s = act(s, 0, "fold")
    s = act(s, 1, "fold")
    assert R.legal_actions(s, 2) == ("fold", "call")  # seat 3 is all-in: only call or fold


def test_side_pots_layer_by_investment() -> None:
    s = table([100, 200, 300], button=0)  # 1 SB, 2 BB, 0 opens
    s = rig(s, {0: "AS AH", 1: "KS KH", 2: "QS QH"}, board="2C 7D 9C 3H 4S")
    s = act(s, 0, "all_in")
    s = act(s, 1, "all_in")
    s = act(s, 2, "call")  # 200: everyone else is all-in
    last = s.last_hand
    assert last is not None
    assert [(p.amount, p.winners, p.eligible) for p in last.pots] == [
        (300, (0,), (0, 1, 2)),
        (200, (1,), (1, 2)),
    ]
    assert last.deltas == (200, 0, -200) and last.eliminated == ()
    assert s.hand_no == 2  # the next hand is already dealt


def test_the_part_of_a_bet_nobody_called_goes_back_to_the_bettor() -> None:
    s = table([1000, 300], button=0)
    s = rig(s, {0: "KS KH", 1: "AS AH"}, board="2C 7D 9C 3H 4S")
    s = act(s, 0, "raise", 500)
    s = act(s, 1, "call")  # all-in for 300: 200 of the raise is uncalled
    last = s.last_hand
    assert last is not None and [p.amount for p in last.pots] == [600]
    assert last.deltas == (-300, 300)


def test_a_split_pot_gives_odd_chips_left_of_the_button_first() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = rig(s, {0: "2C 3D", 1: "2H 3S", 2: "4C 5D"}, board="AS KS QH JD TC")
    s = act(s, 0, "call")
    s = act(s, 1, "call")
    s = act(s, 2, "check")
    s = act(s, 1, "raise", 25)  # flop: SB bets 25, others call: pot 135
    s = act(s, 2, "call")
    s = act(s, 0, "call")
    for _ in range(2):
        s = act(s, 1, "check")
        s = act(s, 2, "check")
        s = act(s, 0, "check")
    last = s.last_hand
    assert last is not None and last.pots[0].amount == 135
    assert last.pots[0].winners == (0, 1, 2)  # the board plays: a three-way split
    assert last.deltas == (0, 0, 0)  # 45 each: no odd chip here


def test_odd_chips_go_to_the_first_winner_left_of_the_button() -> None:
    s = table([1000, 1000, 1000, 1000], button=3)  # 0 SB, 1 BB, 2 opens
    s = rig(s, {0: "9H 8H", 1: "QC JD", 2: "QD JC", 3: "4H 5S"}, board="AS KD 7H 4C 2S")
    s = act(s, 2, "call")
    s = act(s, 3, "call")
    s = act(s, 0, "call")
    s = act(s, 1, "check")  # pot 80
    s = act(s, 0, "raise", 25)  # flop: a 25 bet
    s = act(s, 1, "call")
    s = act(s, 2, "call")
    s = act(s, 3, "fold")  # pot 155
    for _ in range(2):
        for seat in (0, 1, 2):
            s = act(s, seat, "check")
    last = s.last_hand
    assert last is not None and last.pots[0].amount == 155 and last.pots[0].winners == (1, 2)
    assert last.deltas == (-45, 33, 32, -20)  # 155 = 78 + 77: seat 1 sits first left of the button
    # What each winner took, aligned with the winners: a client never redoes the odd-chip rule.
    assert last.pots[0].shares == (78, 77)
    assert R.view(s, None)["last_hand"]["pots"][0]["shares"] == [78, 77]


def test_when_everyone_folds_the_last_seat_wins_without_showing() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = act(s, 0, "fold")
    s = act(s, 1, "fold")
    last = s.last_hand
    assert last is not None and last.shown == () and last.deltas == (0, -10, 10)
    assert last.pots[0].shares == (last.pots[0].amount,)
    assert s.hand_no == 2


def test_all_in_before_the_flop_runs_the_board_out_and_shows_both_hands() -> None:
    s = table([1000, 1000], button=0)
    s = rig(s, {0: "AS AH", 1: "KS KH"}, board="2C 7D 9C 3H 4S")
    s = act(s, 0, "all_in")
    s = act(s, 1, "call")
    last = s.last_hand
    assert last is not None and last.board == ("2C", "7D", "9C", "3H", "4S")
    assert [(h.seat, h.category) for h in last.shown] == [(0, "pair"), (1, "pair")]
    assert s.phase is Phase.OVER and R.outcome(s) is not None
    assert R.outcome(s).winners == (0,)  # type: ignore[union-attr]


def test_a_call_for_less_than_the_bet_is_an_all_in_call() -> None:
    s = table([1000, 300], button=0)
    s = act(s, 0, "raise", 500)
    s = act(s, 1, "call")
    assert s.phase is Phase.OVER or s.hand_no == 2
    assert total_chips(s) == 1300


def test_timeouts_check_when_they_can_and_fold_otherwise() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = R.apply(s, Action("timeout", 0)).state
    assert s.players[0].folded
    s = R.apply(s, Action("timeout", 1)).state  # facing the big blind: a fold
    assert s.hand_no == 2 and s.last_hand is not None and s.last_hand.deltas == (0, -10, 10)
    bb = s.bb_seat
    assert bb is not None
    s = act(s, s.to_act, "call")  # type: ignore[arg-type]
    s = act(s, s.to_act, "call")  # type: ignore[arg-type]
    assert s.to_act == bb
    s = R.apply(s, Action("timeout", bb)).state  # nothing to call: a check
    assert s.street is Street.FLOP and not s.players[bb].folded


def test_a_timeout_marks_its_line_of_the_public_history() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = R.apply(s, Action("timeout", 0)).state  # facing the big blind: a fold
    assert (s.history[-1].seat, s.history[-1].kind, s.history[-1].timed_out) == (0, "fold", True)
    s = act(s, 1, "call")
    assert s.history[-1].timed_out is False
    view = R.view(s, None)
    assert [line["timed_out"] for line in view["history"]] == [False, False, True, False]


def test_a_timeout_that_checks_is_marked_too() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = act(s, 0, "call")
    s = act(s, 1, "call")
    bb = s.bb_seat
    assert bb is not None
    s = R.apply(s, Action("timeout", bb)).state  # nothing to call: a check
    assert (s.history[-1].seat, s.history[-1].kind, s.history[-1].timed_out) == (bb, "check", True)


def test_a_client_cannot_mark_its_own_action_as_a_timeout() -> None:
    assert R.parse_action(0, {"kind": "fold", "timed_out": True}).timed_out is False


def test_the_last_three_finished_hands_stay_public_oldest_first() -> None:
    s = table([1000, 1000], button=0)
    finished = []
    for _ in range(4):
        finished.append(s.hand_no)
        s = act(s, s.to_act, "fold")  # type: ignore[arg-type]
    assert [h.hand_no for h in s.recent_hands] == finished[-3:]
    assert s.recent_hands[-1] is s.last_hand
    view = R.view(s, 0)
    assert [h["hand"] for h in view["recent_hands"]] == finished[-3:]
    assert view["recent_hands"][-1] == view["last_hand"]


def test_acting_out_of_turn_or_checking_a_bet_is_refused() -> None:
    s = table([1000, 1000, 1000], button=0)
    with pytest.raises(EngineError) as turn:
        act(s, 1, "call")
    assert turn.value.code == "NOT_YOUR_TURN"
    with pytest.raises(EngineError) as check:
        act(s, 0, "check")
    assert check.value.code == "ILLEGAL_ACTION"


def test_the_button_moves_to_the_next_seat_still_in_the_match() -> None:
    s = table([1000, 0, 1000, 1000], button=0)
    assert (s.sb_seat, s.bb_seat) == (2, 3)
    s = act(s, 0, "fold")
    s = act(s, 2, "fold")
    assert s.hand_no == 2 and s.button == 2 and (s.sb_seat, s.bb_seat) == (3, 0)


def test_busting_eliminates_and_the_last_player_standing_wins() -> None:
    s = table([1000, 500], button=0)
    s = rig(s, {0: "AS AH", 1: "KS KH"}, board="2C 7D 9C 3H 4S")
    s = act(s, 0, "all_in")
    s = act(s, 1, "call")
    assert s.players[1].eliminated and s.phase is Phase.OVER
    assert R.outcome(s).scores == {0: 1500, 1: 0}  # type: ignore[union-attr]


def test_the_hand_limit_ends_the_match_and_ties_win_together() -> None:
    s = table([1000, 1000], button=0, hand_limit=2)
    s = act(s, 0, "fold")  # SB loses 10
    assert s.hand_no == 2
    s = act(s, 1, "fold")  # seat 1 is now the button/SB and loses 10
    assert s.phase is Phase.OVER
    assert R.outcome(s).winners == (0, 1)  # type: ignore[union-attr]


def test_public_stats_count_vpip_pfr_and_showdowns() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = act(s, 0, "raise", 60)
    s = act(s, 1, "call")
    s = act(s, 2, "fold")
    stats = [p.stats for p in s.players]
    assert [(x.hands, x.vpip, x.pfr) for x in stats] == [(1, 1, 1), (1, 1, 0), (1, 0, 0)]
    for _ in range(3):
        s = act(s, 1, "check")
        s = act(s, 0, "check")
    assert [p.stats.showdowns for p in s.players] == [1, 1, 0]
    assert s.players[2].stats.hands == 2  # dealt into the next hand


def test_views_show_only_my_cards() -> None:
    s = table([1000, 1000, 1000], button=0)
    mine = R.view(s, 0)
    assert mine["you"]["hole"] == list(s.players[0].hole)
    assert all("hole" not in seat for seat in mine["seats"])
    assert [seat["cards"] for seat in mine["seats"]] == [2, 2, 2]
    assert R.view(s, None)["you"] is None


def test_my_view_names_my_hand_and_the_raise_limits() -> None:
    s = rig(table([1000, 1000, 1000], button=0), {0: "AS AH"})
    you = R.view(s, 0)["you"]
    assert you["hand_rank"] == "pair" and you["to_call"] == 20
    assert you["raise"] == {"min": 40, "max": 1000}
    assert you["legal"] == ["fold", "call", "raise", "all_in"]


def test_config_rejects_bad_tables() -> None:
    for bad in (
        {"seats": 1},
        {"seats": 7},
        {"seats": 2, "hand_limit": -1},
        {"seats": 2, "starting_chips": 30},
        {"seats": 2, "events_mode": EventsMode.CHOSEN},  # poker chaos is only on or off
        {"seats": 2, "events_mode": EventsMode.DRAFT},
    ):
        with pytest.raises(ValueError):
            PokerConfig(**bad)  # type: ignore[arg-type]


def test_deltas_of_a_hand_always_sum_to_zero() -> None:
    s = table([1000, 1000, 1000], button=0)
    s = act(s, 0, "raise", 100)
    s = act(s, 1, "fold")
    s = act(s, 2, "fold")
    assert s.last_hand is not None and sum(s.last_hand.deltas) == 0
    assert replace(s.last_hand, deltas=()).hand_no == 1
