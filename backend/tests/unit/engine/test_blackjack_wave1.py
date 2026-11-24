"""The first wave's 21 cards (wave 1 spec §4.2), played on ``WAVE1_CATALOG``."""

from dataclasses import replace

import pytest

from app.engine.blackjack.events import FIVE_CARD_RULE, FREE_SPLIT, GALA_ROUND, WHITE_FLAG
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState
from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent

R = BlackjackRules(WAVE1_CATALOG)
FILLER = ("2C",) * 60


def table(seats: int = 1) -> BlackjackState:
    return R.setup(BlackjackConfig(seats=seats, total_rounds=3), bytes(16))


def rig(state: BlackjackState, *cards: str) -> BlackjackState:
    """Deal order: each seat, dealer, each seat, dealer, then hits."""
    return replace(state, shoe=tuple(cards) + FILLER, shoe_pos=0, curse_index=None)


def act(state: BlackjackState, kind: str, seat: int = 0, **kw: int) -> BlackjackState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def active(state: BlackjackState, *events: tuple[str, bool]) -> BlackjackState:
    """The events are active this round (card id, upgraded)."""
    rendered = tuple(
        ActiveEvent(card_id, {}, None, 1, upgraded=is_upgraded) for card_id, is_upgraded in events
    )
    return replace(state, scheduler=replace(state.scheduler, active=rendered))


def settle(state: BlackjackState, moves: str = "") -> BlackjackState:
    """Seat 0 bets 100, makes ``moves`` (h = hit, s = stand), and the round settles."""
    state = act(state, "bet", amount=100)
    for move in moves:
        state = act(state, {"h": "hit", "s": "stand"}[move])
    assert state.last_round is not None and state.last_round.round_no == 1
    return state


def outcome(state: BlackjackState) -> tuple[int, str]:
    assert state.last_round is not None
    hand = state.last_round.seats[0].hands[0]
    return hand.delta, hand.outcome


def test_gala_doubles_a_win_and_a_natural() -> None:
    win = settle(active(rig(table(), "TS", "9D", "QH", "9C"), (GALA_ROUND, False)), "s")
    assert outcome(win) == (200, "win")  # 20 against 18
    natural = settle(active(rig(table(), "AS", "9D", "KH", "9C"), (GALA_ROUND, False)))
    assert outcome(natural) == (300, "blackjack")  # 3:1


def test_gala_pays_a_natural_three_to_one_on_an_odd_bet() -> None:
    state = act(active(rig(table(), "AS", "9D", "KH", "9C"), (GALA_ROUND, False)), "bet", amount=15)
    assert state.last_round is not None
    assert state.last_round.seats[0].hands[0].delta == 45


def test_gala_leaves_a_loss_as_it_is() -> None:
    lost = settle(active(rig(table(), "TS", "TD", "7H", "QC"), (GALA_ROUND, False)), "s")
    assert outcome(lost) == (-100, "lose")  # 17 against 20


def test_five_cards_under_the_target_stand_and_win() -> None:
    state = active(rig(table(), "2S", "TD", "3H", "QC", "4D", "2C", "5H"), (FIVE_CARD_RULE, False))
    state = act(act(act(act(state, "bet", amount=100), "hit"), "hit"), "hit")
    # 2-3-4-2-5 = 16: the 5th card stands the hand at once, and it beats the dealer's 20
    assert state.last_round is not None
    assert outcome(state) == (100, "five_card")
    assert [c for c in state.last_round.seats[0].hands[0].cards] == ["2S", "3H", "4D", "2C", "5H"]


def test_five_card_rule_plus_pays_two_to_one() -> None:
    state = active(rig(table(), "2S", "TD", "3H", "QC", "4D", "2C", "5H"), (FIVE_CARD_RULE, True))
    state = act(act(act(act(state, "bet", amount=100), "hit"), "hit"), "hit")
    assert outcome(state) == (200, "five_card")


def test_five_cards_that_bust_still_lose() -> None:
    state = active(rig(table(), "2S", "TD", "3H", "QC", "4D", "5C", "9H"), (FIVE_CARD_RULE, False))
    state = act(act(act(act(state, "bet", amount=100), "hit"), "hit"), "hit")
    assert outcome(state) == (-100, "bust")  # 2-3-4-5-9 = 23


def test_a_fourth_card_does_not_stand_the_hand() -> None:
    state = active(rig(table(), "2S", "TD", "3H", "QC", "4D", "2C"), (FIVE_CARD_RULE, False))
    state = act(act(act(state, "bet", amount=100), "hit"), "hit")
    assert state.last_round is None and not state.seats[0].hands[0].stood


def test_gala_and_five_cards_multiply() -> None:
    state = active(
        rig(table(), "2S", "TD", "3H", "QC", "4D", "2C", "5H"),
        (GALA_ROUND, False),
        (FIVE_CARD_RULE, False),
    )
    state = act(act(act(act(state, "bet", amount=100), "hit"), "hit"), "hit")
    assert outcome(state) == (200, "five_card")  # bet x 1 x 2


def test_the_two_cards_are_announced_with_their_durations() -> None:
    assert (WAVE1_CATALOG.get(GALA_ROUND).duration, WAVE1_CATALOG.get(FIVE_CARD_RULE).duration) == (
        1,
        2,
    )
    assert WAVE1_CATALOG.get(GALA_ROUND).duration_for(True) == 2
    assert WAVE1_CATALOG.get(FIVE_CARD_RULE).duration_for(True) == 2
    assert [
        c.rarity.value for c in (WAVE1_CATALOG.get(GALA_ROUND), WAVE1_CATALOG.get(FIVE_CARD_RULE))
    ] == [
        "common",
        "rare",
    ]


# ------------------------------------------------------------------ Bandeira branca
def legal(state: BlackjackState, seat: int = 0) -> tuple[str, ...]:
    return R.legal_actions(state, seat)


def test_surrender_needs_the_white_flag() -> None:
    state = act(rig(table(), "TS", "9D", "6H", "9C"), "bet", amount=100)
    assert "surrender" not in legal(state)
    with pytest.raises(EngineError) as err:
        act(state, "surrender")
    assert err.value.code == "ILLEGAL_ACTION"


@pytest.mark.parametrize(("bet", "delta"), [(100, -50), (15, -8)])
def test_surrender_returns_half_the_bet(bet: int, delta: int) -> None:
    state = active(rig(table(), "TS", "9D", "6H", "5C"), (WHITE_FLAG, False))
    state = act(state, "bet", amount=bet)
    assert "surrender" in legal(state)
    state = act(state, "surrender")
    assert state.last_round is not None
    assert outcome(state) == (delta, "surrender")
    # the only hand gave up: the dealer turns the hole card over and draws nothing
    assert state.last_round.dealer_cards == ("9D", "5C")


def test_surrender_only_before_drawing_and_never_after_a_split() -> None:
    hit = active(rig(table(), "TS", "9D", "2H", "9C", "3S"), (WHITE_FLAG, False))
    hit = act(act(hit, "bet", amount=100), "hit")
    assert "surrender" not in legal(hit)
    split = active(rig(table(), "8S", "9D", "8H", "9C", "2S", "3S"), (WHITE_FLAG, False))
    split = act(act(split, "bet", amount=100), "split")
    assert len(split.seats[0].hands) == 2 and "surrender" not in legal(split)


def test_white_flag_plus_surrenders_after_drawing() -> None:
    state = active(rig(table(), "TS", "9D", "2H", "9C", "3S"), (WHITE_FLAG, True))
    state = act(act(state, "bet", amount=100), "hit")
    assert "surrender" in legal(state)
    assert outcome(act(state, "surrender")) == (-50, "surrender")
    split = active(rig(table(), "8S", "9D", "8H", "9C", "2S", "3S"), (WHITE_FLAG, True))
    split = act(act(split, "bet", amount=100), "split")
    assert "surrender" not in legal(split)


def test_a_surrendered_hand_shows_in_the_view() -> None:
    state = active(rig(table(seats=2), "TS", "7H", "9D", "6H", "TC", "5C"), (WHITE_FLAG, False))
    state = act(act(state, "bet", 0, amount=100), "bet", 1, amount=100)
    state = act(state, "surrender", 0)
    hand = R.view(state, 1)["seats"][0]["hands"][0]
    assert hand["surrendered"] is True and hand["stood"] is True
    assert R.view(state, 1)["seats"][1]["hands"][0]["surrendered"] is False


# ------------------------------------------------------------------ Divisão livre
def hands(state: BlackjackState) -> list[list[str]]:
    return [list(h.cards) for h in state.seats[0].hands]


def test_free_split_splits_any_two_cards() -> None:
    state = active(rig(table(), "KS", "9D", "QH", "9C", "2S", "3S"), (FREE_SPLIT, False))
    state = act(state, "bet", amount=100)
    assert "split" in legal(state)
    state = act(state, "split")
    assert hands(state) == [["KS", "2S"], ["QH", "3S"]]
    assert state.turn == (0, 0)


def test_free_split_resplits_up_to_four_hands() -> None:
    cards = ("KS", "9D", "QH", "9C", "5H", "6H", "7S", "4D", "2C", "3D")
    state = active(rig(table(), *cards), (FREE_SPLIT, False))
    state = act(act(state, "bet", amount=100), "split")  # [KS 5H] [QH 6H]
    state = act(state, "split")  # the current hand splits in place: [KS 7S] [5H 4D] [QH 6H]
    state = act(state, "split")  # [KS 2C] [7S 3D] [5H 4D] [QH 6H]
    assert hands(state) == [["KS", "2C"], ["7S", "3D"], ["5H", "4D"], ["QH", "6H"]]
    assert "split" not in legal(state)  # four hands at most
    assert [h.bet for h in state.seats[0].hands] == [100] * 4


def test_free_split_needs_the_chips_for_the_new_bet() -> None:
    state = active(rig(table(), "KS", "9D", "QH", "9C", "5H", "6H"), (FREE_SPLIT, False))
    state = act(state, "bet", amount=600)
    assert "split" not in legal(state)  # 1000 chips: 400 free do not cover another 600


def test_split_aces_get_one_card_under_free_split() -> None:
    state = active(rig(table(), "AS", "9D", "AH", "9C", "5S", "6S"), (FREE_SPLIT, False))
    state = act(act(state, "bet", amount=100), "split")
    assert state.last_round is not None  # both aces stood with one card: the round settled


def test_split_aces_play_under_free_split_plus() -> None:
    state = active(rig(table(), "AS", "9D", "AH", "9C", "5S", "6S", "2D"), (FREE_SPLIT, True))
    state = act(act(state, "bet", amount=100), "split")
    assert state.turn == (0, 0) and "hit" in legal(state)
    state = act(state, "hit")
    assert hands(state)[0] == ["AS", "5S", "2D"]


def test_base_split_rule_unchanged() -> None:
    state = act(rig(table(), "KS", "9D", "QH", "9C"), "bet", amount=100)
    assert "split" not in legal(state)
    state = act(rig(table(), "8S", "9D", "8H", "9C", "8D", "3S"), "bet", amount=100)
    state = act(state, "split")
    assert hands(state) == [["8S", "8D"], ["8H", "3S"]]
    assert "split" not in legal(state)  # a split hand never splits again
