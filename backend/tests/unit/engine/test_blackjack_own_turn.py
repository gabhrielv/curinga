"""The 21's chaos cards on their owner's own turn (wave 1 spec §11.2, rules version 10)."""

from collections import Counter
from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.events import (
    CURSE_WINDOW,
    CURSED_CARD,
    DRUNK_DEALER,
    GALA_ROUND,
    MOVING_TARGET,
)
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import (
    Action,
    BlackjackConfig,
    BlackjackState,
    EventsMode,
    Phase,
)
from app.engine.catalog import OWN_TURN_CATALOG
from app.engine.core.types import EngineError

R = BlackjackRules(OWN_TURN_CATALOG, own_turn=True)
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
    assert set(every) == {c.id for c in OWN_TURN_CATALOG.for_game("blackjack")}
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
    assert view["dealer_threshold"] == 15 and view["events"]["pending"] == []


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
    assert R.target(state) == 21 and state.plays == () and state.scheduler.active == ()
    assert state.last_round is not None
    assert [p.card_id for p in state.last_round.plays] == [MOVING_TARGET]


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
        left[state.round_no] = [e.remaining for e in state.scheduler.active]
        state = quick_round(state)
    assert left == {2: [2], 3: [1], 4: []}


def test_only_one_curse_at_a_time_across_rounds() -> None:
    state = play(dealt("TS 9H 9D 6S 8C 8D", (CURSED_CARD,), (CURSED_CARD,)))
    state = act(state, "stand")
    playable = {1: R.playable_indices(state, 1)}
    state = act(state, "stand", 1)
    while state.round_no <= 4:
        round_no = state.round_no
        state = bets(rig(state, "TS 9H 9D 6S 8C 8D"))
        state = act(state, "stand")
        playable[round_no] = R.playable_indices(state, 1)[:1]
        state = act(state, "stand", 1)
    assert playable == {1: (), 2: (), 3: (), 4: (0,)}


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


def test_version_9_rules_are_untouched_without_the_flag() -> None:
    old = BlackjackRules()
    state = old.setup(BlackjackConfig(seats=1, events_mode=EventsMode.RANDOM), bytes(16))
    assert state.scheduler.pool and "plays" not in old.view(state, 0)
