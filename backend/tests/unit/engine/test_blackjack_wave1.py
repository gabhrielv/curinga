"""The first wave's 21 cards (wave 1 spec §4.2), played on ``WAVE1_CATALOG``."""

from dataclasses import replace

from app.engine.blackjack.events import FIVE_CARD_RULE, GALA_ROUND
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState
from app.engine.catalog import WAVE1_CATALOG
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
