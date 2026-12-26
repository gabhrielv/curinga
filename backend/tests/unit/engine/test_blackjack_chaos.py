"""The 21's chaos cards on their owner's own turn (wave 1 spec §11.2)."""

from collections import Counter
from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.cards import JOKER, hand_total, joker_values, new_shoe, points
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    CURSE_WINDOW,
    CURSED_CARD,
    DRUNK_DEALER,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
)
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import (
    Action,
    BlackjackConfig,
    BlackjackState,
    EventsMode,
    Phase,
)
from app.engine.catalog import CATALOG
from app.engine.core.types import EngineError

R = BlackjackRules()
FILLER = ("2C",) * 60


def table(
    *hands: tuple[str, ...], seed: bytes = bytes(16), rounds: int = 10, **cfg: Any
) -> BlackjackState:
    """Round 1 with these chaos cards in hand, one entry per seat."""
    cfg.setdefault("events_mode", EventsMode.RANDOM)
    config = BlackjackConfig(seats=len(hands), total_rounds=rounds, initial_hands=hands, **cfg)
    return R.setup(config, seed)


def rig(state: BlackjackState, cards: str) -> BlackjackState:
    """Deal order: each seat, dealer, each seat, dealer, then what is drawn."""
    return replace(state, shoe=tuple(cards.split()) + FILLER, shoe_pos=0, curse_index=None)


def act(state: BlackjackState, kind: str, seat: int = 0, **kw: int) -> BlackjackState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def play(state: BlackjackState, seat: int = 0, index: int = 0, **kw: int) -> BlackjackState:
    return act(state, "play_card", seat, index=index, **kw)


def bets(state: BlackjackState, amount: int = 50) -> BlackjackState:
    for seat in state.seats:
        if not seat.eliminated:
            state = act(state, "bet", seat.seat, amount=amount)
    return state


def dealt(cards: str, *hands: tuple[str, ...], **cfg: Any) -> BlackjackState:
    return bets(rig(table(*hands, **cfg), cards))


def results(state: BlackjackState) -> list[tuple[str, int, int]]:
    """(outcome, total, delta) of every hand of the settled round, in seat order."""
    assert state.last_round is not None
    return [(h.outcome, h.total, h.delta) for s in state.last_round.seats for h in s.hands]


def refused(state: BlackjackState, code: str, seat: int = 0, **kw: int) -> None:
    with pytest.raises(EngineError) as error:
        play(state, seat, **kw)
    assert error.value.code == code


def quick_round(state: BlackjackState) -> BlackjackState:
    """Everyone bets the minimum and stands."""
    round_no = state.round_no
    state = bets(state, 10)
    while state.phase is Phase.PLAYING and state.round_no == round_no:
        assert state.turn is not None
        state = act(state, "stand", state.turn[0])
    return state


# ------------------------------------------------------------------ the cards dealt to each hand
def test_a_card_comes_at_round_2_then_every_3_rounds_up_to_2() -> None:
    state = table((), (GALA_ROUND, GALA_ROUND), seed=b"\x05" * 16)
    sizes = {state.round_no: [len(s.chaos_hand) for s in state.seats]}
    while state.phase is not Phase.OVER and state.round_no < 9:
        state = quick_round(state)
        sizes[state.round_no] = [len(s.chaos_hand) for s in state.seats]
    assert sizes == {
        1: [0, 2],
        2: [1, 2],
        3: [1, 2],
        4: [1, 2],
        5: [2, 2],
        6: [2, 2],
        7: [2, 2],
        8: [2, 2],
        9: [2, 2],
    }


def test_the_deal_draws_by_rarity_from_the_rooms_cards() -> None:
    def second_round_cards(**cfg: Any) -> Counter[str]:
        out: Counter[str] = Counter()
        for n in range(300):
            state = quick_round(table((), (), seed=n.to_bytes(16, "big"), rounds=2, **cfg))
            out.update(card for s in state.seats for card in s.chaos_hand)
        return out

    every = second_round_cards()
    assert set(every) == {c.id for c in CATALOG.for_game("blackjack")}
    assert 60 <= every[CURSED_CARD] <= 110  # 14% of 600: it is common now
    assert 25 <= every[MOVING_TARGET] <= 62  # 7%: rare now
    chosen = second_round_cards(
        events_mode=EventsMode.CHOSEN, chosen_events=(GALA_ROUND, DRUNK_DEALER)
    )
    assert set(chosen) == {GALA_ROUND, DRUNK_DEALER}
    assert not second_round_cards(events_mode=EventsMode.OFF)


def test_the_draft_still_reveals_in_the_middle_third() -> None:
    state = table((), (), events_mode=EventsMode.DRAFT)
    while state.draft.stake is None:
        state = quick_round(state)
    assert 4 <= state.round_no <= 6


# ------------------------------------------------------------------------------------- timing
def test_cards_are_playable_only_on_my_turn() -> None:
    state = rig(table((DRUNK_DEALER,), (DRUNK_DEALER,)), "TS 9H 9D 6S 8C 8D")
    assert R.legal_actions(state, 0) == ("bet",)
    refused(state, "CARD_NOT_PLAYABLE", choice=15)
    state = bets(state)
    assert "play_card" in R.legal_actions(state, 0) and R.playable_indices(state, 0) == (0,)
    assert R.legal_actions(state, 1) == () and R.playable_indices(state, 1) == ()
    refused(state, "CARD_NOT_PLAYABLE", seat=1, choice=15)
    state = act(state, "stand")
    assert R.playable_indices(state, 0) == () and R.playable_indices(state, 1) == (0,)


def test_the_last_round_plays_cards_too_and_no_card_is_announced() -> None:
    state = dealt("TS 9D 6S 8D", (DRUNK_DEALER,), rounds=1)
    state = play(state, choice=15)
    view = R.view(state, 0)
    assert view["dealer_threshold"] == 15 and "pending" not in view["events"]


def test_with_chaos_off_a_kept_card_is_not_playable() -> None:
    state = dealt("TS 9D 6S 8D", (DRUNK_DEALER,), events_mode=EventsMode.OFF)
    assert R.playable_indices(state, 0) == ()


def test_playing_a_card_keeps_my_turn_and_shows_in_the_view() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (DRUNK_DEALER,), ()), choice=18)
    assert state.turn == (0, 0) and "hit" in R.legal_actions(state, 0)
    for seat in (0, 1, None):
        view = R.view(state, seat)
        assert view["plays"] == [
            {
                "id": DRUNK_DEALER,
                "owner": 0,
                "hand": None,
                "params": {"variant": "hit_to_18", "threshold": 18},
                "upgraded": False,
            }
        ]
        assert [e["owner"] for e in view["events"]["active"]] == [0]


def test_two_of_a_type_never_go_in_one_round() -> None:
    state = dealt("TS 9H 9D 6S 8C 8D", (CURSED_CARD, CURSED_CARD, DRUNK_DEALER), ())
    state = play(state)
    assert R.playable_indices(state, 0) == (1,)  # only the drunk dealer is left
    refused(state, "CARD_NOT_PLAYABLE", index=0)


def test_a_choice_the_card_does_not_offer_is_illegal() -> None:
    state = dealt("TS 9H 9D 6S 8C 8D", (MOVING_TARGET, CURSED_CARD), ())
    assert R.view(state, 0)["you"]["needs"] == [{"choice": [19, 25]}, {}]
    refused(state, "ILLEGAL_ACTION")
    refused(state, "ILLEGAL_ACTION", choice=21)
    refused(state, "ILLEGAL_ACTION", choice=19, hand=0)
    refused(state, "ILLEGAL_ACTION", index=1, choice=19)


# ------------------------------------------------------------------- Limite móvel, for the table
def test_limit_19_busts_stood_hands_and_fells_a_blackjack() -> None:
    # seat 0 has a blackjack, seat 1 stands on 20, seat 2 on 19; seat 3 plays the limit
    state = dealt("AS TH 9S 5D 7D KS QH TD 6H TC", (), (), (), (MOVING_TARGET,))
    state = act(act(state, "stand", 1), "stand", 2)
    state = play(state, 3, choice=19)
    hands = [s.hands[0] for s in state.seats]
    assert [h.busted for h in hands] == [False, True, False, False]
    view = R.view(state, 3)
    assert [s["hands"][0]["total"] for s in view["seats"]] == [11, 20, 19, 11]
    assert (view["target"], view["dealer_threshold"]) == (19, 15)
    state = act(state, "stand", 3)  # the dealer's 17 stands
    assert results(state) == [
        ("lose", 11, -50),
        ("bust", 20, -50),
        ("win", 19, 50),
        ("lose", 11, -50),
    ]


def test_limit_19_busts_my_own_stood_split_hand_and_a_hand_still_to_play() -> None:
    # 8 8 split into 8 T and 8 3; seat 1 waits with a 20
    state = dealt("8S TH 9D 8D QH 8C TC 3C", (MOVING_TARGET,), ())
    state = act(state, "split")
    assert state.turn == (0, 0)
    state = act(state, "stand")  # 18
    assert state.turn == (0, 1)
    state = play(state, choice=19)
    assert [h.busted for h in state.seats[0].hands] == [False, False]
    assert state.seats[1].hands[0].busted and state.turn == (0, 1)


def test_limit_19_is_offered_only_while_my_hand_survives_it() -> None:
    def choices(cards: str) -> list[int]:
        state = dealt(cards, (MOVING_TARGET,), ())
        needs: list[dict[str, list[int]]] = R.view(state, 0)["you"]["needs"]
        return needs[0]["choice"]

    assert choices("TS 9H 9D 9S 8C 8D") == [19, 25]  # 19
    assert choices("TS 9H 9D KS 8C 8D") == [25]  # 20
    assert choices("AS 9H 9D 9S 8C 8D") == [19, 25]  # Ace + 9 counts 10


def test_my_hand_on_the_new_limit_stands_and_the_turn_passes() -> None:
    state = play(dealt("TS 9H 9D 9S 8C 8D", (MOVING_TARGET,), ()), choice=19)
    assert state.seats[0].hands[0].stood and state.turn == (1, 0)


def test_limit_25_pays_a_made_blackjack_even_money_and_reopens_nothing() -> None:
    # seat 0's blackjack, seat 1 busted with 23, seat 2 plays the limit; the dealer stands on 21
    state = dealt("AS TH 9S 6D KS 6H 5D TC 7C 3C 2D", (), (), (MOVING_TARGET,))
    state = act(state, "hit", 1)
    state = play(state, 2, choice=25)
    view = R.view(state, 2)
    assert (view["target"], view["dealer_threshold"]) == (25, 21)
    assert state.turn == (2, 0) and state.seats[1].hands[0].busted
    assert view["seats"][1]["hands"][0]["busted"] is True
    state = act(state, "stand", 2)  # the dealer draws 16, 19, 21
    assert results(state) == [("push", 21, 0), ("bust", 23, -50), ("lose", 14, -50)]


def test_limit_25_blackjack_wins_one_to_one() -> None:
    state = dealt("AS 9S 6D KS 5D TC KC", (), (MOVING_TARGET,))
    state = act(play(state, 1, choice=25), "stand", 1)  # the dealer busts with 26
    assert results(state) == [("win", 21, 50), ("win", 14, 50)]


def test_two_dealt_cards_on_the_limit_are_no_natural_for_the_dealer() -> None:
    state = dealt("TS 9H 9D 8S 8C TC", (MOVING_TARGET,), ())
    state = act(play(state, choice=19), "stand")
    state = act(state, "stand", 1)
    assert state.last_round is not None and not state.last_round.dealer_natural
    assert results(state) == [("lose", 18, -50), ("lose", 17, -50)]


def test_one_limit_a_round_for_the_table_and_it_ends_with_the_round() -> None:
    state = dealt("TS 9H 9D 6S 8C 8D", (MOVING_TARGET,), (MOVING_TARGET,))
    state = act(play(state, choice=25), "stand")
    assert R.playable_indices(state, 1) == ()
    state = act(state, "stand", 1)
    assert R.target(state) == 21 and state.plays == () and state.active == ()
    assert state.last_round is not None
    assert [p.card_id for p in state.last_round.plays] == [MOVING_TARGET]


def test_the_last_round_says_the_limit_and_the_stand_it_was_played_by() -> None:
    # seat 1 plays the limit on 19: the hand is done, and the round ends in the same view
    state = dealt("TS TH 6D 9S 9D 8D", (), (MOVING_TARGET,))
    state = play(act(state, "stand"), 1, choice=19)
    last = R.view(state, 0)["last_round"]
    assert state.round_no == 2 and (last["target"], last["dealer_threshold"]) == (19, 15)
    plain = act(act(dealt("TS TH 6D 9S 9D 8D", (), ()), "stand"), "stand", 1)
    last = R.view(plain, 0)["last_round"]
    assert (last["target"], last["dealer_threshold"]) == (21, 17)


# ----------------------------------------------------------------- Dealer bêbado, the curse
def test_one_drunk_dealer_a_round_and_its_stand_wins_over_the_limits() -> None:
    state = dealt("TS 9H 9D 5S 8C 6D", (DRUNK_DEALER, MOVING_TARGET), (DRUNK_DEALER,))
    state = play(play(state, choice=15), choice=25)
    assert (R.target(state), R.dealer_threshold(state)) == (25, 15)
    state = act(state, "stand")
    assert R.playable_indices(state, 1) == ()
    state = act(state, "stand", 1)
    assert state.last_round is not None and state.last_round.dealer_total == 15


def test_a_curse_sits_in_the_next_15_cards_and_lasts_3_rounds_with_this_one() -> None:
    offsets = set()
    for n in range(200):
        state = dealt("TS 9D 6S 8D", (CURSED_CARD,), seed=n.to_bytes(16, "big"))
        pos = state.shoe_pos
        state = play(state)
        assert state.curse_index is not None
        offsets.add(state.curse_index - pos)
    assert offsets == set(range(CURSE_WINDOW))
    state = act(state, "stand")
    left = {}
    while state.round_no <= 4:
        left[state.round_no] = [e.remaining for e in state.active]
        state = quick_round(state)
    assert left == {2: [2], 3: [1], 4: []}


def test_only_one_curse_at_a_time_across_rounds() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (CURSED_CARD,), (CURSED_CARD,)))
    state = act(state, "stand")
    playable = {1: 0 in R.playable_indices(state, 1)}
    state = act(state, "stand", 1)
    while state.round_no <= 4:
        round_no = state.round_no
        state = bets(rig(state, "TS 9H 9D 6S 8C 8D"))
        state = act(state, "stand")
        playable[round_no] = 0 in R.playable_indices(state, 1)
        state = act(state, "stand", 1)
    assert playable == {1: False, 2: False, 3: False, 4: True}


def test_the_curse_never_tells_where_it_sits() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (CURSED_CARD,), ()))
    for seat in (0, 1, None):
        view = R.view(state, seat)
        assert view["events"]["active"][0]["params"] == {} and view["plays"][0]["params"] == {}


# ------------------------------------------------------------------------- the upgraded ones
def test_the_collective_upgrades() -> None:
    state = dealt("TS 9H 9D 6S 8C 8D", (MOVING_TARGET + "+", DRUNK_DEALER + "+"), ())
    needs = R.view(state, 0)["you"]["needs"]
    assert needs[0]["choice"] == [19, 20, 21, 22, 23, 24, 25]
    state = play(play(state, index=1, choice=18), choice=22)
    assert R.target(state) == 22
    state = act(act(state, "stand"), "stand", 1)
    assert state.round_no == 2
    assert (R.target(state), R.dealer_threshold(state)) == (21, 18)  # the drunk dealer stays


# -------------------------------------------------------------------------- Rodada de gala
def test_gala_doubles_only_the_chosen_hand_even_one_that_stood() -> None:
    # 8 8 splits into 8 T and 8 K; both beat the dealer's 17
    state = act(dealt("8S 9D 8D 8C TC KC", (GALA_ROUND,)), "split")
    state = act(state, "stand")
    assert R.view(state, 0)["you"]["needs"] == [{"hand": [0, 1]}]
    refused(state, "ILLEGAL_ACTION")  # two hands: it must say which
    refused(state, "ILLEGAL_ACTION", hand=2)
    state = play(state, hand=0)
    assert state.turn == (0, 1) and state.plays[0].hand == 0
    assert [h["gala"] for h in R.view(state, None)["seats"][0]["hands"]] == [2, 1]
    state = act(state, "stand")
    assert results(state) == [("win", 18, 100), ("win", 18, 50)]
    assert state.last_round is not None
    assert [h.multiplier for h in state.last_round.seats[0].hands] == [2, 1]


def test_gala_never_makes_a_loss_or_a_push_bigger() -> None:
    lose = act(play(dealt("TS 9D 7D TC", (GALA_ROUND,))), "stand")
    assert results(lose) == [("lose", 17, -50)]
    push = act(play(dealt("TS 9D 9S TC", (GALA_ROUND,))), "stand")
    assert results(push) == [("push", 19, 0)]


def test_one_hand_that_can_take_it_needs_no_question() -> None:
    state = dealt("TS 9D 9S 8C", (GALA_ROUND,))
    assert R.view(state, 0)["you"]["needs"] == [{}]
    assert play(state).plays[0].hand == 0 and play(state, hand=0).plays[0].hand == 0


# ------------------------------------------------------------------------- Regra dos cinco
def test_five_cards_win_at_once_only_on_the_chosen_hand() -> None:
    # 2 3 + 2 4 3 = 14 in five cards beats the dealer's 20
    state = play(dealt("2S KD 3D QC 2D 4C 3C", (FIVE_CARD_RULE,)))
    state = act(act(act(state, "hit"), "hit"), "hit")
    assert results(state) == [("five_card", 14, 50)]
    without = dealt("2S KD 3D QC 2D 4C 3C", ())
    without = act(act(act(without, "hit"), "hit"), "hit")
    assert without.phase is Phase.PLAYING


def test_gala_doubles_a_five_card_win_too() -> None:
    state = dealt("2S KD 3D QC 2D 4C 3C", (FIVE_CARD_RULE, GALA_ROUND))
    state = play(play(state))
    state = act(act(act(state, "hit"), "hit"), "hit")
    assert results(state) == [("five_card", 14, 100)]


def test_five_cannot_go_to_a_hand_that_already_holds_five() -> None:
    state = dealt("2S KD 3D QC 2D 4C 3C", (FIVE_CARD_RULE,))
    state = act(act(state, "hit"), "hit")
    assert R.playable_indices(state, 0) == (0,)
    assert R.playable_indices(act(state, "hit"), 0) == ()


# --------------------------------------------------------------------------------- Curinga
def test_the_next_card_of_the_hand_is_a_joker_from_no_shoe() -> None:
    state = play(dealt("TS 9D 6D 8C", (JOKER_CARD,)))
    pos = state.shoe_pos
    assert R.view(state, None)["seats"][0]["hands"][0]["jokers_due"] == 1
    state = act(state, "hit")  # 16 and a joker: 21, the hand stands
    assert state.last_round is not None and state.shoe_pos == pos
    hand = state.last_round.seats[0].hands[0]
    assert (hand.cards, hand.total, hand.outcome) == (("TS", "6D", JOKER), 21, "win")


def test_the_joker_never_takes_the_cursed_card() -> None:
    state = play(play(dealt("2S 9H 9D 2D 8C 8D", (JOKER_CARD, CURSED_CARD), ())))
    state = act(replace(state, curse_index=state.shoe_pos), "hit")
    assert not state.seats[0].hands[0].cursed and state.curse_index == state.shoe_pos


def test_a_split_keeps_the_marks_on_the_first_hand() -> None:
    state = play(play(dealt("8S 9D 8D 8C TC", (GALA_ROUND, JOKER_CARD))))
    state = act(state, "split")
    hands = state.seats[0].hands
    assert hands[0].cards == ("8S", JOKER) and hands[1].cards == ("8D", "TC")
    assert [h.gala for h in hands] == [2, 1] and [h.jokers_due for h in hands] == [0, 0]


# ---------------------------------------------------------------------------- Carta virada
def test_face_up_shows_the_hole_only_to_its_owner() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (FACE_UP,), ()))
    mine, other, watcher = (R.view(state, seat)["dealer"] for seat in (0, 1, None))
    assert mine["cards"] == ["9D", "8D"] and mine["hole_shown"] == "you"
    for dealer in (other, watcher):
        assert dealer["cards"] == ["9D"] and dealer["hidden"] == 1
        assert dealer["hole_shown"] is None
    assert "8D" not in str(R.view(state, 1)["plays"])


# -------------------------------------------------------------------------- Bandeira branca
def test_the_flag_gives_half_the_bet_back_and_ends_the_hand() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (WHITE_FLAG,), (), min_bet=5))
    assert state.seats[0].hands[0].surrendered and state.turn == (1, 0)
    assert R.view(state, 1)["seats"][0]["hands"][0]["refund"] == 25
    state = act(state, "stand", 1)
    assert results(state)[0] == ("surrender", 16, -25)


def test_the_flag_is_only_for_my_first_two_cards() -> None:
    state = act(dealt("2S 9D 3D 8C 2D", (WHITE_FLAG,)), "hit")
    assert R.playable_indices(state, 0) == ()
    split = act(dealt("8S 9D 8D 8C TC 3C", (WHITE_FLAG,)), "split")
    assert R.playable_indices(split, 0) == ()


def test_the_flag_from_the_last_seat_settles_with_the_play_in_last_round() -> None:
    state = play(dealt("TS 9D 6S 8D", (WHITE_FLAG,)))
    assert state.phase is Phase.BETTING and state.round_no == 2
    view = R.view(state, 0)
    assert view["plays"] == []
    assert [(p["id"], p["owner"], p["hand"]) for p in view["last_round"]["plays"]] == [
        (WHITE_FLAG, 0, 0)
    ]


# --------------------------------------------------------------------------- Divisão livre
def test_free_split_splits_any_two_cards_and_opens_split_up_to_4_hands() -> None:
    state = dealt("8S 9D TD 8C 3C 4C 5C 6C 7C 2D", (FREE_SPLIT,))
    assert "split" not in R.legal_actions(state, 0)
    state = play(state)
    assert [h.cards for h in state.seats[0].hands] == [("8S", "3C"), ("TD", "4C")]
    assert state.turn == (0, 0)
    state = act(act(state, "split"), "split")
    assert len(state.seats[0].hands) == 4 and "split" not in R.legal_actions(state, 0)
    assert R.view(state, None)["plays"][0]["hand"] == 0


def test_free_split_needs_the_chips_and_the_first_two_cards() -> None:
    poor = bets(rig(table((FREE_SPLIT,)), "8S 9D TD 8C"), 600)
    assert R.playable_indices(poor, 0) == ()
    drew = act(dealt("2S 9D 3D 8C 2D", (FREE_SPLIT,)), "hit")
    assert R.playable_indices(drew, 0) == ()


# ------------------------------------------------------------------------ Seguro de estouro
def test_a_bust_waits_only_for_a_seat_holding_the_insurance() -> None:
    state = act(dealt("TS 9H 9D 6S 8C 8D KC", (BUST_INSURANCE,), ()), "hit")
    assert state.turn == (0, 0) and state.seats[0].hands[0].bust_pending
    assert R.legal_actions(state, 0) == ("play_card", "accept_bust")
    assert R.playable_indices(state, 0) == (0,)
    bare = act(dealt("TS 9H 9D 6S 8C 8D KC", (GALA_ROUND,), ()), "hit")
    assert bare.turn == (1, 0) and bare.seats[0].hands[0].busted


def test_the_insurance_is_playable_only_on_a_bust() -> None:
    state = dealt("TS 9D 2S 8C 3C", (BUST_INSURANCE,))
    assert R.playable_indices(state, 0) == ()
    state = act(state, "hit")
    assert R.playable_indices(state, 0) == () and "use_insurance" not in R.legal_actions(state, 0)


def test_the_insurance_drops_the_last_card_and_the_hand_plays_on() -> None:
    state = act(dealt("TS 9D 6S 8D KC 3C", (BUST_INSURANCE, GALA_ROUND)), "hit")
    assert R.playable_indices(state, 0) == (0,)  # nothing else on a bust
    state = play(state)
    hand = state.seats[0].hands[0]
    assert hand.cards == ("TS", "6S") and not hand.bust_pending and state.turn == (0, 0)
    assert "double" not in R.legal_actions(state, 0)
    assert state.seats[0].chaos_hand == (GALA_ROUND,)
    state = act(act(state, "hit"), "stand")
    assert results(state) == [("win", 19, 50)]


def test_a_second_insurance_waits_for_the_next_round() -> None:
    state = act(dealt("TS 9D 6S 8D KC QC", (BUST_INSURANCE, BUST_INSURANCE)), "hit")
    state = act(play(state), "hit")
    assert results(state) == [("bust", 26, -50)]


def test_a_doubled_hand_saved_by_the_insurance_stands() -> None:
    state = act(dealt("TS 9D 2S 8D KC", (BUST_INSURANCE,)), "double")
    assert results(play(state)) == [("lose", 12, -100)]


def test_a_limit_bust_is_never_offered_the_insurance() -> None:
    state = dealt("TS TH 9D 6S KH 8D", (MOVING_TARGET,), (BUST_INSURANCE,))
    state = act(play(state, choice=19), "stand")
    assert results(state)[1] == ("bust", 20, -50)


def test_timeout_on_a_bust_accepts_it() -> None:
    state = act(dealt("TS 9D 6S 8D KC", (BUST_INSURANCE,)), "hit")
    state = act(state, "timeout")
    assert results(state) == [("bust", 26, -50)]
    assert state.seats[0].chaos_hand[0] == BUST_INSURANCE


# --------------------------------------------------------------------------- the upgrades
def test_gala_and_five_upgraded() -> None:
    state = dealt("2S KD 3D QC 2D 4C 3C", (FIVE_CARD_RULE + "+", GALA_ROUND + "+"))
    state = play(play(state))
    state = act(act(act(state, "hit"), "hit"), "hit")
    assert results(state) == [("five_card", 14, 300)]  # 2:1, three times over


def test_the_view_says_which_rules_in_play_came_from_an_upgraded_card() -> None:
    cards = (DRUNK_DEALER + "+", CURSED_CARD)
    state = play(play(dealt("TS 9H 9D 6S 8C 8D", cards, ()), choice=15))
    active = R.view(state, 1)["events"]["active"]
    assert [(e["id"], e["upgraded"]) for e in active] == [
        (DRUNK_DEALER, True),
        (CURSED_CARD, False),
    ]


def test_joker_upgraded_gives_the_next_two() -> None:
    state = play(dealt("2S 9D 2D 8C", (JOKER_CARD + "+",)))
    state = act(state, "hit")
    assert state.seats[0].hands[0].cards == ("2S", "2D", JOKER)
    assert state.seats[0].hands[0].jokers_due == 1


def test_flag_upgraded_after_a_hit() -> None:
    state = act(dealt("2S 9D 3D 8C 2D", (WHITE_FLAG + "+",)), "hit")
    assert results(play(state)) == [("surrender", 7, -25)]


def test_free_split_upgraded_lets_a_split_ace_draw() -> None:
    plain = play(dealt("AS 9D 5D 8C 2C 3C", (FREE_SPLIT,)))
    assert plain.seats[0].hands[0].stood and plain.turn == (0, 1)
    state = play(dealt("AS 9D 5D 8C 2C 3C", (FREE_SPLIT + "+",)))
    assert state.turn == (0, 0) and "hit" in R.legal_actions(state, 0)


def test_face_up_upgraded_shows_the_next_card_of_the_shoe_until_it_is_dealt() -> None:
    state = play(dealt("2S 9H 9D 3S 8C 8D 4C 5C", (FACE_UP + "+",), ()))
    assert R.view(state, 0)["you"]["next_card"] == "4C"
    assert R.view(state, 1)["you"]["next_card"] is None
    state = act(state, "hit")
    assert R.view(state, 0)["you"]["next_card"] is None


def test_insurance_upgraded_saves_the_hand_twice() -> None:
    state = act(dealt("TS 9D 6S 8D KC QC JC", (BUST_INSURANCE + "+",)), "hit")
    state = act(play(state), "hit")
    assert R.legal_actions(state, 0) == ("use_insurance", "accept_bust")
    state = act(state, "use_insurance")
    assert state.seats[0].hands[0].cards == ("TS", "6S")
    assert results(act(state, "hit")) == [("bust", 26, -50)]


def test_the_cursed_card_upgraded_pays_its_owner_when_the_dealer_takes_it() -> None:
    state = play(dealt("TS 6D 9S TC 2D", (CURSED_CARD + "+",)))
    state = act(replace(state, curse_index=state.shoe_pos), "stand")
    assert state.last_round is not None
    assert state.last_round.seats[0].bonus == 50


# --------------------------------------------------------------------------------- the shoe
def test_a_reshuffle_forgets_the_seen_card_and_the_curse() -> None:
    state = play(play(dealt("2S 9H 9D 3S 8C 8D", (FACE_UP + "+", CURSED_CARD), ())))
    state = replace(state, shoe=state.shoe[: state.shoe_pos])  # it runs out now
    assert R.view(state, 0)["you"]["next_card"] is None
    state = act(state, "hit")
    assert state.curse_index is None and R.view(state, 0)["you"]["next_card"] is None


def test_the_marks_end_with_the_round() -> None:
    state = play(play(dealt("TS 9D 9S 8C", (GALA_ROUND, FACE_UP))))
    state = rig(act(state, "stand"), "TS 9D 9S 8C")
    state = bets(state)
    assert R.view(state, 0)["dealer"]["hidden"] == 1
    assert R.view(state, 0)["seats"][0]["hands"][0]["gala"] == 1


def test_no_gala_reaches_a_blackjack() -> None:
    """A blackjack has no turn, so no gala reaches it: it pays 3:2 whatever is played."""
    state = dealt("AS 9H 9D KS 8C 8D", (GALA_ROUND,), ())
    assert state.turn == (1, 0) and R.playable_indices(state, 0) == ()
    assert results(act(state, "stand", 1))[0] == ("blackjack", 21, 75)


# ----------------------------------------------------------------------- what the table reads
def test_the_rooms_deal_the_ten_cards() -> None:
    cards = CATALOG.for_game("blackjack")
    assert Counter(c.rarity.value for c in cards) == {"common": 5, "rare": 4, "legendary": 1}
    config = BlackjackConfig(seats=2, events_mode=EventsMode.RANDOM)
    assert set(R.room_cards(config)) == {c.id for c in cards}


def test_joker_takes_the_best_value() -> None:
    assert hand_total(["**", "9H"], 21) == (20, True)
    assert hand_total(["**", "KH"], 21) == (21, True)
    assert hand_total(["**", "KH", "QH"], 21) == (21, False)
    assert hand_total(["**", "KH"], 25) == (21, True)
    assert hand_total(["**", "AH", "9C"], 21) == (21, True)
    assert hand_total(["**", "KH", "QH", "5C"], 21) == (26, False)  # the smallest bust
    assert hand_total(["**", "**", "9C"], 21) == (21, True)
    assert points(JOKER) == 0 and JOKER not in new_shoe(6)


def test_joker_values_and_the_rest_make_the_total() -> None:
    assert joker_values(["**", "5C", "9H"], 21) == [7]
    assert joker_values(["**", "KH", "QH", "5C"], 21) == [1]  # bust even at 1
    assert joker_values(["KH", "5C"], 21) == []
    hands = (["**", "2C"], ["**", "AS"], ["**", "AS", "AD"], ["**", "7C", "7D"], ["**", "AS", "KD"])
    for cards in hands:
        for target in (19, 21, 25):
            total = hand_total(cards, target)[0]
            values = joker_values(cards, target)
            assert all(1 <= v <= 11 for v in values)
            rest = hand_total([c for c in cards if c != JOKER], target - sum(values))[0]
            assert rest + sum(values) == total, (cards, target)


def test_the_view_says_what_a_joker_counts_now_and_after_the_round() -> None:
    state = play(dealt("TS TH 9D 5H 7H 9C 3S", (JOKER_CARD,), ()))
    state = act(state, "hit")  # T 5 and a joker for 6: 21 stands
    assert R.view(state, 1)["seats"][0]["hands"][0]["joker_values"] == [6]
    assert R.view(state, 1)["seats"][1]["hands"][0]["joker_values"] == []
    last = R.view(act(state, "stand", 1), 0)["last_round"]
    assert last["seats"][0]["hands"][0]["joker_values"] == [6]


def test_the_view_marks_a_five_card_stand_before_the_round_ends() -> None:
    state = play(dealt("2S TH 9D 3H 8H TC 4D 2C 5H", (FIVE_CARD_RULE,), ()))
    for _ in range(3):
        assert R.view(state, 0)["seats"][0]["hands"][0]["five_card"] is False
        state = act(state, "hit")
    hand = R.view(state, 1)["seats"][0]["hands"][0]
    assert len(hand["cards"]) == 5 and hand["five_card"] is True and hand["stood"] is True
    assert R.view(state, 1)["seats"][1]["hands"][0]["five_card"] is False


@pytest.mark.parametrize(("bet", "refund"), [(100, 50), (15, 7)])
def test_the_view_says_what_the_flag_gives_back(bet: int, refund: int) -> None:
    state = bets(rig(table((WHITE_FLAG,), ()), "TS 7H 9D 6H TC 5C"), bet)
    assert R.view(state, 1)["seats"][0]["hands"][0]["refund"] == 0
    state = play(state)
    hand = R.view(state, 1)["seats"][0]["hands"][0]
    assert (hand["refund"], hand["surrendered"], hand["stood"]) == (refund, True, True)
    last = R.view(act(state, "stand", 1), 1)["last_round"]["seats"][0]["hands"][0]
    assert (last["refund"], last["delta"]) == (refund, refund - bet)


def test_without_a_free_split_only_a_pair_splits_and_only_once() -> None:
    assert "split" not in R.legal_actions(dealt("KS 9D QH 9C", ()), 0)
    state = act(dealt("8S 9D 8H 9C 8D 3S", ()), "split")
    assert [h.cards for h in state.seats[0].hands] == [("8S", "8D"), ("8H", "3S")]
    assert "split" not in R.legal_actions(state, 0)


def test_the_answers_a_card_takes_are_integers() -> None:
    sent = {"kind": "play_card", "index": 1, "choice": 25, "hand": 2}
    assert R.parse_action(0, sent) == Action("play_card", 0, index=1, choice=25, hand=2)
    plain = R.parse_action(0, {"kind": "play_card", "index": 1})
    assert (plain.choice, plain.hand) == (0, -1)
    for field in ("choice", "hand"):
        for bad in (True, "25", 2.5):
            with pytest.raises(EngineError) as error:
                R.parse_action(0, {"kind": "play_card", "index": 0, field: bad})
            assert error.value.code == "ILLEGAL_ACTION"


def test_there_is_no_surrender_action_any_more() -> None:
    with pytest.raises(EngineError):
        R.parse_action(0, {"kind": "surrender"})
