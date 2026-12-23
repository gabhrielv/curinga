"""The 21's bots play their chaos cards on their own turn (wave 1 spec §11.2, the Bot column)."""

from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.events import (
    BUST_INSURANCE,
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
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode
from app.engine.bots.blackjack import decide

R = BlackjackRules()


def turn(cards: str, *cards_in_hand: str, chips: int = 1000, seats: int = 2) -> BlackjackState:
    """Seat 0's turn with these chaos cards; the shoe deals each seat, the dealer, twice."""
    hands = (cards_in_hand, *((),) * (seats - 1))
    config = BlackjackConfig(seats=seats, events_mode=EventsMode.RANDOM, initial_hands=hands)
    state = R.setup(config, bytes(16))
    first = replace(state.seats[0], chips=chips)
    state = replace(
        state, seats=(first, *state.seats[1:]), shoe=(*cards.split(), *("2C",) * 40), shoe_pos=0
    )
    for seat in range(seats):
        state = R.apply(state, Action("bet", seat, amount=50)).state
    return state


def move(state: BlackjackState, seat: int = 0) -> dict[str, Any]:
    payload = decide(R.view(state, seat))
    assert payload is not None
    R.apply(state, R.parse_action(seat, payload))  # always a legal one
    return payload


PLAY = {"kind": "play_card", "index": 0}


@pytest.mark.parametrize(
    ("card", "cards", "answer"),
    [
        (MOVING_TARGET, "TS 9H TD 9S 8C 7D", {"choice": 19}),  # 19 against a ten
        (MOVING_TARGET, "TS 9H 9D 4S 8C 7D", {"choice": 25}),  # 14 against a nine
        (DRUNK_DEALER, "TS 9H 9D 4S 8C 7D", {"choice": 15}),
        (DRUNK_DEALER, "TS 9H 6D 9S 8C 7D", {"choice": 18}),
        (GALA_ROUND, "TS 9H 6D 9S 8C 7D", {}),
        (GALA_ROUND, "6S 9H 6D 5S 8C 7D", {}),  # 11 before doubling
        (WHITE_FLAG, "TS 9H TD 6S 8C 7D", {}),
        (WHITE_FLAG, "TS 9H TD 5S 8C 7D", {}),
        (FREE_SPLIT, "8S 9H 6D 8C 8C 7D", {}),
        (FACE_UP, "TS 9H TD 4S 8C 7D", {}),
        (JOKER_CARD, "TS 9H TD 4S 8C 7D", {}),
    ],
)
def test_a_bot_plays_the_card_when_its_reading_says_so(
    card: str, cards: str, answer: dict[str, int]
) -> None:
    assert move(turn(cards, card)) == {**PLAY, **answer}


@pytest.mark.parametrize(
    ("card", "cards"),
    [
        (MOVING_TARGET, "TS 9H 6D 7S 8C 7D"),  # 17 against a six
        (DRUNK_DEALER, "TS 9H 6D 7S 8C 7D"),
        (GALA_ROUND, "TS 9H TD 7S 8C 7D"),
        (GALA_ROUND, "TS 9H TD 9S 8C 7D"),  # 19 against a ten
        (WHITE_FLAG, "8S 9H TD 8C 8C 7D"),  # a pair of eights splits
        (WHITE_FLAG, "TS 9H 6D 6S 8C 7D"),
        (FREE_SPLIT, "TS 9H 6D KS 8C 7D"),  # never breaks a 20
        (FACE_UP, "TS 9H 6D 4S 8C 7D"),
        (JOKER_CARD, "3S 9H TD 4S 8C 7D"),  # 7
        (FIVE_CARD_RULE, "TS 9H TD 4S 8C 7D"),  # two cards
        (CURSED_CARD, "TS 9H TD 4S 8C 7D"),  # nobody leads
        (BUST_INSURANCE, "TS 9H TD 4S 8C 7D"),
    ],
)
def test_a_bot_keeps_the_card_otherwise(card: str, cards: str) -> None:
    assert move(turn(cards, card))["kind"] != "play_card"


def test_limit_19_goes_against_a_seat_that_stood_on_20() -> None:
    config = BlackjackConfig(
        seats=2, events_mode=EventsMode.RANDOM, initial_hands=((), (MOVING_TARGET,))
    )
    state = replace(
        R.setup(config, bytes(16)), shoe=tuple(["TS", "TH", "8D", "KS", "9C", "9D"] * 9)
    )
    for seat in (0, 1):
        state = R.apply(state, Action("bet", seat, amount=50)).state
    state = R.apply(state, Action("stand", 0)).state
    assert move(state, 1) == {**PLAY, "choice": 19}


def test_the_leader_plays_the_curse() -> None:
    assert move(turn("TS 9H 6D 7S 8C 7D", CURSED_CARD, chips=1200)) == PLAY


def test_five_goes_with_four_cards_and_the_bot_then_draws_the_fifth() -> None:
    state = turn("2S 9H TD 3S 8C 7D 4C 5C 2D", FIVE_CARD_RULE)
    for _ in range(2):
        assert move(state) == {"kind": "hit"}
        state = R.apply(state, Action("hit", 0)).state
    assert move(state) == PLAY  # 2 3 4 5 = 14
    state = R.apply(state, Action("play_card", 0)).state
    assert move(state) == {"kind": "hit"}


def test_with_a_joker_due_the_bot_takes_it_doubled_when_it_can() -> None:
    state = R.apply(turn("TS 9H TD 4S 8C 7D", JOKER_CARD), Action("play_card", 0)).state
    assert move(state) == {"kind": "double"}
    poor = R.apply(turn("TS 9H TD 4S 8C 7D", JOKER_CARD, chips=80), Action("play_card", 0)).state
    assert move(poor) == {"kind": "hit"}


def test_a_bot_on_a_bust_uses_its_insurance() -> None:
    state = R.apply(turn("TS 9H TD 4S 8C 7D KC", BUST_INSURANCE + "+"), Action("hit", 0)).state
    assert move(state) == PLAY
    state = R.apply(state, Action("play_card", 0)).state
    state = replace(state, shoe=(*state.shoe[: state.shoe_pos], "KD", *("2C",) * 20))
    state = R.apply(state, Action("hit", 0)).state
    assert move(state) == {"kind": "use_insurance"}


def test_a_known_hole_card_decides_the_flag() -> None:
    # 16 against a ten: the table surrenders, but the hole is a five and the dealer has 15
    state = R.apply(turn("TS 9H TD 6S 8C 5D", FACE_UP, WHITE_FLAG), Action("play_card", 0)).state
    assert move(state) == {"kind": "stand"}


def test_gala_names_the_hand_in_play_when_two_can_take_it() -> None:
    state = turn("8S 9H 6D 8C 8C 7D TC 3H KC", GALA_ROUND)
    state = R.apply(state, Action("split", 0)).state
    state = R.apply(state, Action("stand", 0)).state  # 18
    assert move(state) == {**PLAY, "hand": 1}  # 8 3: 11 before doubling


def test_a_bot_stands_on_a_known_dealer_bust_card() -> None:
    state = turn("TS 9H TD 3S 8C 6D", FACE_UP)  # 13 against a ten, with a six in the hole
    assert move(state) == PLAY
    assert move(R.apply(state, Action("play_card", 0)).state) == {"kind": "stand"}


def test_a_bot_splits_only_aces_and_eights_without_a_free_split() -> None:
    assert move(turn("8S 9H TD 8C 8C 7D")) == {"kind": "split"}
    assert move(turn("5S 9H 6D 5C 8C 7D"))["kind"] != "split"


def test_a_bot_plays_a_joker_hand_by_its_total() -> None:
    state = R.apply(turn("5S 9H 6D 4S 8C 7D", JOKER_CARD, chips=80), Action("play_card", 0)).state
    state = R.apply(state, Action("hit", 0)).state
    assert "**" in state.seats[0].hands[0].cards
    assert state.turn != (0, 0) or move(state)["kind"] in R.legal_actions(state, 0)


def test_a_bot_bets_the_same_whatever_it_holds() -> None:
    config = BlackjackConfig(
        seats=2, events_mode=EventsMode.RANDOM, initial_hands=((GALA_ROUND,), ())
    )
    state = R.setup(config, bytes(16))
    assert move(state, 0) == move(state, 1) == {"kind": "bet", "amount": 50}
