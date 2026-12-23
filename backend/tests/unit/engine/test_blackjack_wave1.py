"""The first wave's 21 cards (wave 1 spec §4.2), played on ``WAVE1_CATALOG``."""

from collections import Counter
from dataclasses import replace

import pytest

from app.engine.blackjack.cards import JOKER, hand_total, joker_values, new_shoe, points
from app.engine.blackjack.events import (
    BLACKJACK_CARDS,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    WAVE1_BLACKJACK_CARDS,
    WHITE_FLAG,
)
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.catalog import CATALOG, WAVE1_CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent
from app.engine.version import RULES_VERSION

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


# ------------------------------------------------------------------ Curinga
def owned(
    state: BlackjackState, card_id: str, owner: int | None, upgraded: bool = False
) -> BlackjackState:
    """The event is active this round, played by ``owner`` (None: drawn by the table)."""
    event = ActiveEvent(card_id, {}, owner, 1, upgraded=upgraded)
    return replace(state, scheduler=replace(state.scheduler, active=(event,)))


def bet_all(state: BlackjackState, amount: int = 100) -> BlackjackState:
    for seat in range(len(state.seats)):
        if not state.seats[seat].eliminated:
            state = act(state, "bet", seat, amount=amount)
    return state


def test_joker_takes_the_best_value() -> None:
    assert hand_total(["**", "9H"], 21) == (20, True)
    assert hand_total(["**", "KH"], 21) == (21, True)
    assert hand_total(["**", "KH", "5C"], 21) == (21, True)
    assert hand_total(["**", "KH", "QH"], 21) == (21, False)
    assert hand_total(["**", "KH"], 25) == (21, True)
    assert hand_total(["**", "AH", "9C"], 21) == (21, True)
    assert hand_total(["**", "KH", "QH", "5C"], 21) == (26, False)  # the smallest bust
    assert hand_total(["**", "**", "9C"], 21) == (21, True)


def test_the_joker_is_worth_nothing_alone_and_never_in_the_shoe() -> None:
    assert JOKER == "**" and points(JOKER) == 0
    assert JOKER not in new_shoe(6)


def test_joker_and_ten_is_a_natural() -> None:
    state = bet_all(rig(owned(table(), JOKER_CARD, None), "9D", "KH", "9C"))
    assert state.last_round is not None
    hand = state.last_round.seats[0].hands[0]
    assert hand.cards == ("**", "KH")
    assert (hand.delta, hand.outcome) == (150, "blackjack")  # 3:2


def test_drawn_joker_goes_to_every_live_seat_not_the_dealer() -> None:
    state = table(seats=3)
    state = replace(state, seats=(*state.seats[:2], replace(state.seats[2], eliminated=True)))
    state = rig(owned(state, JOKER_CARD, None), "9D", "5H", "6H", "9C")
    state = act(state, "bet", 0, amount=100)
    transition = R.apply(state, Action("bet", 1, amount=100))
    state = transition.state
    assert [s.hands[0].cards for s in state.seats[:2]] == [("**", "5H"), ("**", "6H")]
    assert state.seats[2].hands == ()
    assert state.dealer == ("9D", "9C")
    joker_facts = [f.data["seat"] for f in transition.facts if f.name == "joker_dealt"]
    assert joker_facts == [0, 1]


def test_played_joker_goes_to_its_owner_only() -> None:
    state = rig(owned(table(seats=2), JOKER_CARD, 1), "5S", "9D", "5H", "6H", "9C")
    state = bet_all(state)
    assert [s.hands[0].cards for s in state.seats] == [("5S", "5H"), ("**", "6H")]
    assert state.dealer == ("9D", "9C")


# ------------------------------------------------------------------ Carta virada
QUIET3 = ("TS", "TH", "TD", "9D", "9S", "8H", "7C", "8C")  # 19, 18, 17 against 9D 8C


def stand_out(state: BlackjackState) -> BlackjackState:
    while state.phase is Phase.PLAYING:
        assert state.turn is not None
        state = act(state, "stand", state.turn[0])
    return state


def sees_hole(state: BlackjackState, seat: int | None) -> bool:
    dealer = R.view(state, seat)["dealer"]
    if dealer["hidden"] == 0:
        assert dealer["cards"] == list(state.dealer)
        return True
    assert dealer["cards"] == [state.dealer[0]] and dealer["hidden"] == 1
    return False


def test_face_up_drawn_shows_the_hole_card_to_everyone() -> None:
    state = bet_all(rig(owned(table(seats=3), FACE_UP, None), *QUIET3))
    assert state.phase is Phase.PLAYING and not state.dealer_revealed
    assert [sees_hole(state, seat) for seat in (0, 1, 2, None)] == [True] * 4
    assert R.view(state, None)["dealer"]["total"] == 17


def test_face_up_from_a_hand_lasts_its_round_and_the_upgrade_two() -> None:
    for card, rounds in ((FACE_UP, 1), (f"{FACE_UP}+", 2)):
        config = BlackjackConfig(
            seats=3, total_rounds=5, events_mode=EventsMode.CHOSEN, initial_hands=((card,), (), ())
        )
        state = act(R.setup(config, bytes(16)), "play_card", 0, index=0)
        seen = []
        for _ in range(4):
            state = bet_all(rig(state, *QUIET3), 10)
            seen.append(sees_hole(state, 0))
            assert not any(sees_hole(state, seat) for seat in (1, 2, None))
            state = stand_out(state)
        # played in round 1's betting: it acts from round 2 on
        assert seen == [False] + [True] * rounds + [False] * (3 - rounds)


# ------------------------------------------------------------------ what the table reads
def test_joker_values_fill_to_the_total() -> None:
    assert joker_values(["**", "5C"], 21) == [11]
    assert joker_values(["**", "5C", "9H"], 21) == [7]
    assert joker_values(["**", "KH", "QH"], 21) == [1]
    assert joker_values(["**", "AH", "9C"], 21) == [1]  # the ace counts 11: 11 + 9 + 1
    assert joker_values(["**", "KH", "QH", "5C"], 21) == [1]  # bust even at 1
    assert joker_values(["**", "KH"], 25) == [11]
    assert joker_values(["KH", "5C"], 21) == []


def test_joker_values_and_the_rest_make_the_total() -> None:
    hands = (["**", "2C"], ["**", "AS"], ["**", "AS", "AD"], ["**", "7C", "7D"], ["**", "AS", "KD"])
    for cards in hands:
        for target in (19, 21, 25):
            total = hand_total(cards, target)[0]
            values = joker_values(cards, target)
            assert all(1 <= v <= 11 for v in values)
            rest = hand_total([c for c in cards if c != JOKER], target - sum(values))[0]
            assert rest + sum(values) == total, (cards, target)


def test_view_says_the_joker_value_per_hand() -> None:
    state = bet_all(rig(owned(table(seats=2), JOKER_CARD, 0), "TS", "9D", "5H", "7H", "9C", "9S"))
    assert [h.cards for s in state.seats for h in s.hands] == [("**", "5H"), ("TS", "7H")]
    assert R.view(state, 1)["seats"][0]["hands"][0]["joker_values"] == [11]
    state = act(state, "hit", 0)  # 21: the hand stands and the turn passes on
    assert R.view(state, 1)["seats"][0]["hands"][0]["joker_values"] == [7]
    assert R.view(state, 1)["seats"][1]["hands"][0]["joker_values"] == []


def test_view_marks_a_five_card_stand() -> None:
    state = active(rig(table(), "2S", "9D", "3H", "TC", "4D", "2C", "5H"), (FIVE_CARD_RULE, False))
    state = act(state, "bet", amount=100)
    seen = []
    for _ in range(3):
        seen.append(R.view(state, 0)["seats"][0]["hands"][0]["five_card"])
        state = act(state, "hit")
    assert seen == [False, False, False]
    assert (
        state.last_round is not None and state.last_round.seats[0].hands[0].outcome == "five_card"
    )


def test_view_marks_a_five_card_stand_before_the_round_ends() -> None:
    state = active(
        rig(table(seats=2), "2S", "TH", "9D", "3H", "8H", "TC", "4D", "2C", "5H"),
        (FIVE_CARD_RULE, False),
    )
    state = bet_all(state)
    for _ in range(3):
        state = act(state, "hit", 0)
    hand = R.view(state, 1)["seats"][0]["hands"][0]
    assert len(hand["cards"]) == 5 and hand["five_card"] is True and hand["stood"] is True
    assert R.view(state, 1)["seats"][1]["hands"][0]["five_card"] is False


@pytest.mark.parametrize(("bet", "refund"), [(100, 50), (15, 7)])
def test_view_gives_a_surrender_refund(bet: int, refund: int) -> None:
    state = active(rig(table(seats=2), "TS", "7H", "9D", "6H", "TC", "5C"), (WHITE_FLAG, False))
    state = act(act(state, "bet", 0, amount=bet), "bet", 1, amount=100)
    assert R.view(state, 1)["seats"][0]["hands"][0]["refund"] == 0
    state = act(state, "surrender", 0)
    assert R.view(state, 1)["seats"][0]["hands"][0]["refund"] == refund
    state = act(state, "stand", 1)
    last = R.view(state, 1)["last_round"]
    assert last["seats"][0]["hands"][0]["refund"] == refund
    assert last["seats"][0]["hands"][0]["delta"] == refund - bet


def test_last_round_carries_the_win_multiplier() -> None:
    win = settle(active(rig(table(), "TS", "9D", "QH", "9C"), (GALA_ROUND, False)), "s")
    assert R.view(win, 0)["last_round"]["win_multiplier"] == 2
    plain = settle(rig(table(), "TS", "9D", "QH", "9C"), "s")
    assert R.view(plain, 0)["last_round"]["win_multiplier"] == 1


def test_last_round_carries_the_joker_values() -> None:
    state = bet_all(rig(owned(table(seats=1), JOKER_CARD, None), "9D", "5H", "9C"))
    state = act(state, "stand")
    assert R.view(state, 0)["last_round"]["seats"][0]["hands"][0]["joker_values"] == [11]


def test_hole_shown_all_you_and_none() -> None:
    drawn = bet_all(rig(owned(table(seats=3), FACE_UP, None), *QUIET3))
    assert [R.view(drawn, s)["dealer"]["hole_shown"] for s in (0, 1, 2, None)] == ["all"] * 4
    mine = bet_all(rig(owned(table(seats=3), FACE_UP, 2), *QUIET3))
    shown = [R.view(mine, s)["dealer"]["hole_shown"] for s in (0, 1, 2, None)]
    assert shown == [None, None, "you", None]
    plain = bet_all(rig(table(seats=3), *QUIET3))
    assert [R.view(plain, s)["dealer"]["hole_shown"] for s in (0, 1, 2, None)] == [None] * 4


def test_the_rooms_catalog_deals_the_ten_21_cards() -> None:
    """Rules version 8: the first wave's six join the four in every 21 room, and a room with
    random events draws from all ten."""
    cards = CATALOG.for_game("blackjack")
    assert {c.id for c in cards} == {c.id for c in (*BLACKJACK_CARDS, *WAVE1_BLACKJACK_CARDS)}
    assert Counter(c.rarity.value for c in cards) == {"common": 5, "rare": 4, "legendary": 1}
    assert RULES_VERSION >= 8  # since rules_version 8
    config = BlackjackConfig(seats=2, total_rounds=10, events_mode=EventsMode.RANDOM)
    assert set(BlackjackRules().setup(config, bytes(16)).scheduler.pool) == {c.id for c in cards}
