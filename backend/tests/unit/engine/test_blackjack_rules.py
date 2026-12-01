from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.cards import hand_total
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    CURSE_WINDOW,
    CURSED_CARD,
    DRUNK_DEALER,
    MOVING_TARGET,
)
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact
from app.engine.events.catalog import ActiveEvent
from app.engine.events.draft import DraftState

R = BlackjackRules()
FILLER = ("2C",) * 60


def table(seats: int = 2, **cfg: object) -> BlackjackState:
    return R.setup(BlackjackConfig(seats=seats, **cfg), bytes(16))  # type: ignore[arg-type]


def rig(state: BlackjackState, *cards: str) -> BlackjackState:
    """Deal order: seat0, seat1, dealer, seat0, seat1, dealer, then hits."""
    return replace(state, shoe=tuple(cards) + FILLER, shoe_pos=0, curse_index=None)


def act(state: BlackjackState, kind: str, seat: int, **kw: int) -> BlackjackState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def bet_all(state: BlackjackState, amount: int = 10) -> BlackjackState:
    for seat in range(len(state.seats)):
        state = act(state, "bet", seat, amount=amount)
    return state


def with_event(state: BlackjackState, card_id: str, **params: object) -> BlackjackState:
    event = ActiveEvent(card_id, params, None, 1)
    return replace(state, scheduler=replace(state.scheduler, active=(event,)))


def test_hand_totals_respect_the_target() -> None:
    assert hand_total(["AS", "KD"], 21) == (21, True)
    assert hand_total(["AS", "AD"], 25) == (22, True)
    assert hand_total(["AS", "AD"], 21) == (12, True)
    assert hand_total(["9S", "8D", "5C"], 21) == (22, False)


def test_natural_pays_3_to_2_and_lower_hand_loses() -> None:
    s = bet_all(rig(table(), "AS", "9H", "9D", "KS", "7C", "8C"))
    assert s.phase is Phase.PLAYING and s.turn == (1, 0)
    s = act(s, "stand", 1)
    assert s.round_no == 2 and s.phase is Phase.BETTING
    assert s.last_round is not None and s.last_round.deltas == (15, -10)
    assert [seat.chips for seat in s.seats] == [1015, 990]


def test_dealer_stands_on_soft_17() -> None:
    s = bet_all(rig(table(), "TS", "TH", "AS", "7S", "8H", "6D"))
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.last_round is not None
    assert s.last_round.dealer_total == 17 and s.last_round.deltas == (0, 10)


def test_double_doubles_the_bet_and_draws_exactly_one_card() -> None:
    s = bet_all(rig(table(), "5S", "TH", "9D", "6S", "9H", "7C", "TD"))
    s = act(s, "double", 0)
    assert s.turn == (1, 0)
    s = act(s, "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (20, 10)


def test_split_aces_get_one_card_each_and_are_not_naturals() -> None:
    s = bet_all(rig(table(), "AS", "TH", "9D", "AD", "9H", "8C", "KS", "5C"))
    assert "split" in R.legal_actions(s, 0)
    s = act(s, "split", 0)
    assert s.turn == (1, 0)
    s = act(s, "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (0, 10)


def test_bust_insurance_discards_the_last_card() -> None:
    s = rig(table(), "TS", "TH", "9D", "6S", "9H", "8C", "9C")
    seats = list(s.seats)
    seats[0] = replace(seats[0], insurance_uses=1, insurance_granted=True)
    s = bet_all(replace(s, seats=tuple(seats)))
    s = act(s, "hit", 0)
    assert R.legal_actions(s, 0) == ("use_insurance", "accept_bust")
    s = act(s, "use_insurance", 0)
    assert s.seats[0].hands[0].cards == ("TS", "6S") and s.seats[0].insurance_uses == 0
    assert "hit" in R.legal_actions(s, 0)
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (-10, 10)


def test_without_insurance_a_bust_ends_the_hand() -> None:
    s = bet_all(rig(table(), "TS", "TH", "9D", "6S", "9H", "8C", "9C"))
    transition = R.apply(s, Action("hit", 0))
    assert "player_busted" in [f.name for f in transition.facts]
    assert transition.state.turn == (1, 0)


def test_cursed_card_costs_an_extra_bet_even_when_winning() -> None:
    s = replace(rig(table(), "TS", "TH", "9D", "9S", "7H", "8C"), curse_index=3)
    s = bet_all(s)
    assert s.seats[0].hands[0].cursed
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (0, 0)


def test_moving_target_changes_naturals_and_dealer_threshold() -> None:
    s = with_event(rig(table(), "TS", "5H", "TD", "9S", "5C", "5D"), MOVING_TARGET, target=19)
    assert R.target(s) == 19 and R.dealer_threshold(s) == 15
    s = bet_all(s)
    assert s.turn == (1, 0)  # seat 0 has a natural 19
    s = act(s, "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (15, -10)


def test_drunk_dealer_overrides_the_threshold() -> None:
    s = with_event(table(), DRUNK_DEALER, variant="stand_on_15", threshold=15)
    assert R.dealer_threshold(s) == 15


def test_elimination_ends_a_two_player_match() -> None:
    s = rig(table(), "TS", "TH", "9D", "9S", "6H", "9C")
    seats = list(s.seats)
    seats[1] = replace(seats[1], chips=10)
    s = bet_all(replace(s, seats=tuple(seats)))
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.phase is Phase.OVER and s.seats[1].eliminated
    outcome = R.outcome(s)
    assert outcome is not None and outcome.winners == (0,)


def test_draft_winner_gets_the_card_and_must_discard_an_old_one() -> None:
    hands = ((MOVING_TARGET, CURSED_CARD, DRUNK_DEALER), ())
    s = rig(table(total_rounds=1, initial_hands=hands), "TS", "TH", "9D", "9S", "6H", "8C")
    s = replace(s, draft=DraftState(turn=1, stake=BUST_INSURANCE))
    s = bet_all(s)
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.phase is Phase.DISCARDING and R.legal_actions(s, 0) == ("discard_card",)
    with pytest.raises(EngineError):
        act(s, "discard_card", 0, index=3)
    s = act(s, "discard_card", 0, index=0)
    assert s.phase is Phase.OVER
    assert s.seats[0].chaos_hand == (CURSED_CARD, DRUNK_DEALER, BUST_INSURANCE)
    outcome = R.outcome(s)
    assert outcome is not None and outcome.data["draft_awards"] == [[0, BUST_INSURANCE]]


def test_played_insurance_card_benefits_only_its_owner() -> None:
    s = table(events_mode=EventsMode.CHOSEN, initial_hands=((BUST_INSURANCE,), ()))
    assert R.playable_indices(s, 0) == (0,)
    s = act(s, "play_card", 0, index=0)
    assert s.scheduler.pending[0].owner == 0 and s.seats[0].chaos_hand == ()
    s = bet_all(rig(s, "TS", "TH", "9D", "9S", "9H", "8C"))
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.round_no == 2
    assert [seat.insurance_uses for seat in s.seats] == [1, 0]


def test_timeouts_and_turn_order() -> None:
    s = table()
    with pytest.raises(EngineError) as exc:
        act(s, "hit", 0)
    assert exc.value.code == "NOT_YOUR_TURN"
    s = act(s, "timeout", 0)
    assert s.seats[0].bet == 10
    with pytest.raises(EngineError):
        act(s, "bet", 1, amount=5)  # below the minimum


def test_views_hide_the_hole_card_and_other_hands() -> None:
    s = bet_all(
        rig(
            table(initial_hands=((MOVING_TARGET,), (CURSED_CARD,))),
            "TS",
            "TH",
            "9D",
            "6S",
            "9H",
            "8C",
        )
    )
    view = R.view(s, 0)
    assert view["dealer"]["cards"] == ["9D"] and view["dealer"]["hidden"] == 1
    assert view["you"]["chaos_hand"] == [MOVING_TARGET]
    assert view["seats"][1]["chaos_hand"] is None and view["seats"][1]["chaos_hand_size"] == 1
    assert "8C" not in str(view["dealer"]) and "shoe_pos" not in view


def test_parse_action_rejects_garbage() -> None:
    for bad in (
        {"kind": "cheat"},
        {"kind": "bet", "amount": "10"},
        {"kind": "bet", "amount": True},
    ):
        with pytest.raises(EngineError):
            R.parse_action(0, bad)
    assert R.parse_action(1, {"kind": "bet", "amount": 20}) == Action("bet", 1, amount=20)


def test_two_card_hand_over_the_moving_target_busts_at_the_deal() -> None:
    s = with_event(rig(table(), "TS", "5H", "9D", "TD", "9S", "5C"), MOVING_TARGET, target=19)
    s = act(s, "bet", 0, amount=10)
    transition = R.apply(s, Action("bet", 1, amount=10))
    assert Fact("player_busted", {"seat": 0}) in transition.facts
    s = transition.state
    assert s.seats[0].hands[0].stood and s.turn == (1, 0)
    assert R.legal_actions(s, 0) == ()
    s = act(s, "stand", 1)
    assert s.last_round is not None and s.last_round.deltas == (-10, -10)


def test_split_hand_over_the_target_busts_immediately() -> None:
    s = bet_all(rig(table(), "TS", "5H", "9D", "TH", "9S", "5C", "KD", "QC"))
    # Swap the target mid-round to reach the split path with two ten-value cards.
    s = with_event(s, MOVING_TARGET, target=19)
    transition = R.apply(s, Action("split", 0))
    busted = [f for f in transition.facts if f.name == "player_busted"]
    assert busted == [Fact("player_busted", {"seat": 0})] * 2
    s = transition.state
    assert all(hand.stood for hand in s.seats[0].hands) and s.turn == (1, 0)


def test_cursed_loss_clamps_the_delta_to_the_stack() -> None:
    s = replace(rig(table(), "TS", "TH", "9D", "9S", "6H", "8C"), curse_index=4)
    seats = list(s.seats)
    seats[1] = replace(seats[1], chips=10)
    s = bet_all(replace(s, seats=tuple(seats)))
    assert s.seats[1].hands[0].cursed
    transition = R.apply(act(s, "stand", 0), Action("stand", 1))
    s = transition.state
    assert s.seats[1].chips == 0
    assert s.last_round is not None and s.last_round.deltas == (10, -10)
    assert Fact("round_settled", {"seat": 1, "delta": -10}) in transition.facts


def test_unknown_action_kind_is_illegal() -> None:
    with pytest.raises(EngineError) as exc:
        R.apply(table(), Action("cheat", 0))  # type: ignore[arg-type]
    assert exc.value.code == "ILLEGAL_ACTION"


@pytest.mark.parametrize(
    "bad",
    [
        {"min_bet": 0},
        {"min_bet": -10},
        {"decks": 0},
        {"decks": 9},
        {"min_bet": 1001},
        {"starting_chips": 5},
        {"reshuffle_at": 0.0},
        {"reshuffle_at": 1.5},
        {"reshuffle_at": float("nan")},
    ],
)
def test_config_rejects_bad_numbers(bad: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        BlackjackConfig(seats=2, **bad)  # type: ignore[arg-type]


@pytest.mark.parametrize("kind", ["double", "split"])
def test_double_or_split_out_of_turn_is_not_your_turn(kind: str) -> None:
    betting = table()
    with pytest.raises(EngineError) as exc:
        act(betting, kind, 0)
    assert exc.value.code == "NOT_YOUR_TURN"
    s = bet_all(rig(table(), "5S", "8H", "9D", "6S", "8D", "7C"))
    assert s.turn == (0, 0) and kind in R.legal_actions(replace(s, turn=(1, 0)), 1)
    with pytest.raises(EngineError) as exc:
        act(s, kind, 1)
    assert exc.value.code == "NOT_YOUR_TURN"


def test_chaos_cards_cannot_be_played_in_the_last_round() -> None:
    hands = ((MOVING_TARGET,), ())
    early = table(total_rounds=2, events_mode=EventsMode.CHOSEN, initial_hands=hands)
    assert R.playable_indices(early, 0) == (0,)
    last = table(total_rounds=1, events_mode=EventsMode.CHOSEN, initial_hands=hands)
    assert R.playable_indices(last, 0) == ()
    assert "play_card" not in R.legal_actions(last, 0)
    with pytest.raises(EngineError) as exc:
        act(last, "play_card", 0, index=0)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_chaos_cards_stay_in_hand_but_are_not_playable_with_events_off() -> None:
    s = table(initial_hands=((MOVING_TARGET,), ()))
    assert s.config.events_mode is EventsMode.OFF
    assert s.seats[0].chaos_hand == (MOVING_TARGET,)
    assert R.view(s, 0)["you"]["chaos_hand"] == [MOVING_TARGET]
    assert R.playable_indices(s, 0) == () and "play_card" not in R.legal_actions(s, 0)
    with pytest.raises(EngineError) as exc:
        act(s, "play_card", 0, index=0)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_views_show_only_chaos_hand_sizes() -> None:
    s = table(initial_hands=((MOVING_TARGET,), (CURSED_CARD, DRUNK_DEALER)))
    public = R.view(s, None)
    assert [seat["chaos_hand_size"] for seat in public["seats"]] == [1, 2]
    assert all(seat["chaos_hand"] is None for seat in public["seats"])
    assert MOVING_TARGET not in str(public) and CURSED_CARD not in str(public)


def chaos_table(*hands: tuple[str, ...]) -> BlackjackState:
    return table(total_rounds=3, events_mode=EventsMode.CHOSEN, initial_hands=hands)


def test_setup_keeps_a_dedicated_secret_stream() -> None:
    assert table().secret_rng == Rng.from_seed(bytes(16), "secret").snapshot()


def test_cursed_card_position_is_drawn_from_the_secret_stream() -> None:
    s = act(chaos_table((CURSED_CARD,), ()), "play_card", 0, index=0)
    offset = Rng.from_seed(bytes(16), "secret").randbelow(CURSE_WINDOW)
    event = s.scheduler.pending[0]
    assert event.secret == {"offset": offset} and event.params == {}
    assert "secret" not in str(R.view(s, 1)) and "offset" not in str(R.view(s, 1))
    s = bet_all(rig(s, "TS", "TH", "9D", "9S", "9H", "8C"))
    events_before = s.events_rng
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.round_no == 2 and [e.card_id for e in s.scheduler.active] == [CURSED_CARD]
    assert s.curse_index == s.shoe_pos + offset
    assert s.events_rng == events_before  # the public stream drew nothing for the curse


def test_curse_fizzling_on_the_hole_card_is_a_private_fact() -> None:
    s = replace(rig(table(), "TS", "TH", "9D", "9S", "7H", "8C"), curse_index=5)
    transition = R.apply(act(s, "bet", 0, amount=10), Action("bet", 1, amount=10))
    assert Fact("curse_fizzled", {}, public=False) in transition.facts
    assert "curse_fizzled" not in transition.state.round_facts


def test_two_players_may_each_play_their_own_bust_insurance() -> None:
    s = chaos_table((BUST_INSURANCE,), (BUST_INSURANCE,))
    s = act(act(s, "play_card", 0, index=0), "play_card", 1, index=0)
    s = bet_all(rig(s, "TS", "TH", "9D", "9S", "9H", "8C"))
    s = act(act(s, "stand", 0), "stand", 1)
    assert [seat.insurance_uses for seat in s.seats] == [1, 1]


@pytest.mark.parametrize("index", [1, -1, 5])
def test_play_card_outside_the_own_hand_is_not_playable(index: int) -> None:
    with pytest.raises(EngineError) as exc:
        act(chaos_table((MOVING_TARGET,), (CURSED_CARD, DRUNK_DEALER)), "play_card", 0, index=index)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_bust_insurance_is_not_playable_once_granted() -> None:
    s = chaos_table((BUST_INSURANCE,), ())
    seats = list(s.seats)
    seats[0] = replace(seats[0], insurance_uses=1, insurance_granted=True)
    s = replace(s, seats=tuple(seats))
    assert R.playable_indices(s, 0) == ()
    with pytest.raises(EngineError) as exc:
        act(s, "play_card", 0, index=0)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def _outcome_of(s: BlackjackState) -> dict[str, Any]:
    last = R.view(s, 0)["last_round"]
    assert last is not None
    return last  # type: ignore[no-any-return]


def test_last_round_shows_the_dealer_draws_and_a_blackjack() -> None:
    # seat0 A+K (natural), seat1 9+9, dealer K+6 then draws T (busts with 26)
    s = bet_all(rig(table(), "AS", "9H", "KD", "KH", "9C", "6S", "TC"))
    s = act(s, "stand", 1)
    last = _outcome_of(s)
    assert last["round"] == 1
    assert last["dealer"] == {
        "cards": ["KD", "6S", "TC"],
        "total": 26,
        "busted": True,
        "natural": False,
        "peeked": True,
    }
    seat0, seat1 = last["seats"]
    assert seat0 == {
        "seat": 0,
        "bet": 10,
        "delta": 15,
        "bonus": 0,
        "hands": [
            {
                "cards": ["AS", "KH"],
                "bet": 10,
                "total": 21,
                "outcome": "blackjack",
                "cursed": False,
                "cursed_at": None,
                "delta": 15,
                "doubled": False,
                "toll": 0,
                "joker_values": [],
                "refund": 0,
            }
        ],
    }
    assert seat1["hands"][0]["outcome"] == "win" and seat1["delta"] == 10
    assert last["win_multiplier"] == 1
    assert (
        last["deltas"] == [15, 10] and last["dealer_total"] == 26 and last["dealer_busted"] is True
    )


def test_last_round_outcomes_for_push_and_bust() -> None:
    # seat0 T+7 = 17 (push against the dealer's 17), seat1 T+6 hits T = 26 (bust), dealer T+7
    s = bet_all(rig(table(), "TS", "TH", "TD", "7S", "6H", "7D", "TC"))
    s = act(s, "stand", 0)
    s = act(s, "hit", 1)
    seats = _outcome_of(s)["seats"]
    assert [seat["hands"][0]["outcome"] for seat in seats] == ["push", "bust"]
    assert [seat["delta"] for seat in seats] == [0, -10]


def test_last_round_reports_a_plain_loss() -> None:
    # seat0 T+6 = 16 stands, seat1 T+9 = 19, dealer T+8 = 18
    s = bet_all(rig(table(), "TS", "TH", "TD", "6S", "9H", "8D"))
    s = act(s, "stand", 0)
    s = act(s, "stand", 1)
    seats = _outcome_of(s)["seats"]
    assert [seat["hands"][0]["outcome"] for seat in seats] == ["lose", "win"]


def test_last_round_keeps_the_initial_bet_of_a_doubled_hand() -> None:
    # seat0 5+6 doubles and draws T (21), seat1 stands on 9+9, dealer T+7
    s = bet_all(rig(table(), "5S", "9H", "TD", "6S", "9C", "7D", "TC"))
    s = act(s, "double", 0)
    s = act(s, "stand", 1)
    seat0 = _outcome_of(s)["seats"][0]
    assert seat0["bet"] == 10 and seat0["delta"] == 20
    assert seat0["hands"][0]["bet"] == 20 and seat0["hands"][0]["outcome"] == "win"


def test_last_round_hand_deltas_include_the_curse() -> None:
    s = bet_all(rig(table(), "TS", "9H", "TD", "QS", "9C", "7D"))
    cursed = replace(s.seats[0].hands[0], cursed_at=0)
    s = replace(s, seats=(replace(s.seats[0], hands=(cursed,)), s.seats[1]))
    s = act(s, "stand", 0)
    s = act(s, "stand", 1)
    hand = _outcome_of(s)["seats"][0]["hands"][0]
    assert hand["cursed"] is True and hand["outcome"] == "win" and hand["delta"] == 0


def test_eliminated_seats_have_an_empty_outcome() -> None:
    s = table(3)
    s = replace(s, seats=(s.seats[0], s.seats[1], replace(s.seats[2], eliminated=True, chips=0)))
    s = rig(s, "TS", "9H", "TD", "QS", "9C", "7D")
    s = act(act(s, "bet", 0, amount=10), "bet", 1, amount=10)
    s = act(s, "stand", 0)
    s = act(s, "stand", 1)
    assert _outcome_of(s)["seats"][2] == {
        "seat": 2,
        "bet": None,
        "delta": 0,
        "bonus": 0,
        "hands": [],
    }


def test_the_dealer_natural_is_in_the_outcome() -> None:
    # seat0 T+9, seat1 T+8, dealer A+K: the round ends at the deal
    s = bet_all(rig(table(), "TS", "TH", "AD", "9S", "8H", "KD"))
    last = _outcome_of(s)
    assert last["dealer"] == {
        "cards": ["AD", "KD"],
        "total": 21,
        "busted": False,
        "natural": True,
        "peeked": True,
    }
    assert [seat["hands"][0]["outcome"] for seat in last["seats"]] == ["lose", "lose"]


# ---------------------------------------------------------------- rules_version 7


def test_a_bet_can_pass_500_up_to_the_stack() -> None:
    s = act(table(), "bet", 0, amount=600)
    assert s.seats[0].bet == 600
    view = R.view(s, 1)
    assert "max_bet" not in view
    assert view["you"]["bet_limits"] == {"min": 10, "max": 1000}
    with pytest.raises(EngineError) as exc:
        act(s, "bet", 1, amount=1001)
    assert exc.value.code == "ILLEGAL_ACTION"
    assert act(s, "bet", 1, amount=1000).seats[1].bet == 1000


def _insured_eights(*hits: str) -> BlackjackState:
    # seat0 8+8, seat1 9+9, dealer T+7, then the hits
    s = rig(table(), "8S", "9H", "TD", "8H", "9C", "7D", *hits)
    seats = list(s.seats)
    seats[0] = replace(seats[0], insurance_uses=1, insurance_granted=True)
    return bet_all(replace(s, seats=tuple(seats)))


def _no_double_or_split(s: BlackjackState) -> None:
    assert s.seats[0].hands[0].cards == ("8S", "8H") and s.turn == (0, 0)
    legal = R.legal_actions(s, 0)
    assert "double" not in legal and "split" not in legal
    assert "double" not in R.view(s, 0)["you"]["legal"]
    for kind in ("double", "split"):
        with pytest.raises(EngineError) as exc:
            act(s, kind, 0)
        assert exc.value.code == "ILLEGAL_ACTION"


def test_insurance_does_not_give_back_double_or_split() -> None:
    s = _insured_eights("TC")
    assert {"double", "split"} <= set(R.legal_actions(s, 0))
    s = act(s, "hit", 0)
    assert s.seats[0].hands[0].bust_pending
    _no_double_or_split(act(s, "use_insurance", 0))


def test_a_voluntary_insurance_use_does_not_give_back_double_or_split() -> None:
    s = act(_insured_eights("2C"), "hit", 0)
    assert not s.seats[0].hands[0].bust_pending and len(s.seats[0].hands[0].cards) == 3
    _no_double_or_split(act(s, "use_insurance", 0))


def test_the_view_says_where_the_cursed_card_is() -> None:
    # seat0 5+6 hits the cursed 9 (shoe position 6, its 3rd card)
    s = replace(rig(table(), "5S", "9H", "TD", "6S", "9C", "7D", "9D"), curse_index=6)
    s = bet_all(s)
    assert [h["cursed_at"] for h in R.view(s, 1)["seats"][0]["hands"]] == [None]
    s = act(s, "hit", 0)
    assert s.seats[0].hands[0].cursed_at == 2
    for viewer in (0, 1, None):
        assert R.view(s, viewer)["seats"][0]["hands"][0]["cursed_at"] == 2
    assert R.view(s, 0)["seats"][1]["hands"][0]["cursed_at"] is None
    s = act(act(s, "stand", 0), "stand", 1)
    hands = [seat["hands"][0] for seat in _outcome_of(s)["seats"]]
    assert [h["cursed_at"] for h in hands] == [2, None]


def test_last_round_says_which_hands_doubled() -> None:
    # seat0 5+6 doubles and draws T (21), seat1 stands on 9+9, dealer T+7
    s = bet_all(rig(table(), "5S", "9H", "TD", "6S", "9C", "7D", "TC"))
    s = act(act(s, "double", 0), "stand", 1)
    hands = [seat["hands"][0] for seat in _outcome_of(s)["seats"]]
    assert [h["doubled"] for h in hands] == [True, False]


PEEKS = {21: set("ATJQK"), 19: set("89TJQKA"), 25: set()}


@pytest.mark.parametrize("target", [21, 19, 25])
@pytest.mark.parametrize("rank", list("A23456789TJQK"))
def test_the_dealer_peeks_only_when_its_upcard_can_make_a_natural(target: int, rank: str) -> None:
    # both seats 5+6 (never done at the deal), the dealer's upcard, then a 2 in the hole
    s = rig(table(), "5S", "5H", rank + "D", "6S", "6H", "2C")
    if target != 21:
        s = with_event(s, MOVING_TARGET, target=target)
    s = bet_all(s)
    assert s.phase is Phase.PLAYING and R.target(s) == target
    peeks = rank in PEEKS[target]
    for viewer in (0, 1, None):
        assert R.view(s, viewer)["dealer"]["peeked"] is peeks
    s = act(act(s, "stand", 0), "stand", 1)
    assert _outcome_of(s)["dealer"]["peeked"] is peeks
    assert R.view(s, 0)["dealer"]["peeked"] is False  # the next round has no cards yet


def test_the_dealer_natural_peeks() -> None:
    s = bet_all(rig(table(), "TS", "TH", "AD", "9S", "8H", "KD"))
    last = _outcome_of(s)["dealer"]
    assert last["natural"] is True and last["peeked"] is True


def test_a_split_cursed_card_keeps_its_toll() -> None:
    # seat0 8+8 with the first 8 cursed, splits: 8+T = 18 and 8+9 = 17; seat1 9+9; dealer T+7
    s = replace(rig(table(), "8S", "9H", "TD", "8H", "9C", "7D", "TC", "9S"), curse_index=0)
    s = bet_all(s)
    assert s.seats[0].hands[0].cursed_at == 0
    s = act(s, "split", 0)
    assert [h.cursed_at for h in s.seats[0].hands] == [0, None]
    assert [h["cursed_at"] for h in R.view(s, 1)["seats"][0]["hands"]] == [0, None]
    s = act(act(act(s, "stand", 0), "stand", 0), "stand", 1)
    seat0 = _outcome_of(s)["seats"][0]
    assert [h["cursed_at"] for h in seat0["hands"]] == [0, None]
    assert [h["toll"] for h in seat0["hands"]] == [10, 0]
    assert [h["outcome"] for h in seat0["hands"]] == ["win", "push"]
    assert seat0["delta"] == 0  # +10 for the 18, -10 toll, 0 for the push


def test_a_split_hand_can_still_double() -> None:
    # a guard: only a card the hand asks for marks it as drawn, so each split hand, dealt its
    # second card by the split, may still double. seat0 8+8 splits into 8+3 and 8+2.
    s = act(bet_all(rig(table(), "8S", "9H", "TD", "8H", "9C", "7D", "3C", "2S")), "split", 0)
    assert [len(h.cards) for h in s.seats[0].hands] == [2, 2]
    assert "double" in R.legal_actions(s, 0)
    s = act(s, "stand", 0)
    assert s.turn == (0, 1)
    assert "double" in R.legal_actions(s, 0)


def test_the_cursed_card_on_the_second_split_hand_moves_to_its_index_0() -> None:
    s = replace(rig(table(), "8S", "9H", "TD", "8H", "9C", "7D", "TC", "9S"), curse_index=3)
    s = act(bet_all(s), "split", 0)
    assert [h.cursed_at for h in s.seats[0].hands] == [None, 0]


def test_last_round_says_the_curse_toll() -> None:
    # seat0 T+9 with the 9 cursed (shoe position 3), seat1 T+7; dealer 9+8
    s = replace(rig(table(), "TS", "TH", "9D", "9S", "7H", "8C"), curse_index=3)
    s = act(act(bet_all(s, 40), "stand", 0), "stand", 1)
    seats = _outcome_of(s)["seats"]
    assert [seat["hands"][0]["toll"] for seat in seats] == [40, 0]
    assert seats[0]["hands"][0]["delta"] == 0


def test_the_toll_is_reported_before_the_stack_clamps_the_delta() -> None:
    # seat1 with 10 chips draws the cursed 6 and loses: -10 - 10, clamped to -10
    s = replace(rig(table(), "TS", "TH", "9D", "9S", "6H", "8C"), curse_index=4)
    seats = list(s.seats)
    seats[1] = replace(seats[1], chips=10)
    s = act(act(bet_all(replace(s, seats=tuple(seats))), "stand", 0), "stand", 1)
    seat1 = _outcome_of(s)["seats"][1]
    assert seat1["hands"][0]["toll"] == 10 and seat1["delta"] == -10
