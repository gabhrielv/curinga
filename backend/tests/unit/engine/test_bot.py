from functools import cache

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.engine.blackjack.cards import hand_total, points
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import BlackjackConfig, EventsMode, Phase
from app.engine.bots.blackjack import decide
from app.engine.bots.blackjack_strategy import dealer_outcomes, hand_value, hit_ev, stand_ev

R = BlackjackRules()
RANKS = "A23456789T"
DRAW_P = {rank: 4 / 13 if rank == "T" else 1 / 13 for rank in RANKS}
# (target, dealer threshold): classic, moving target 19/25, drunk dealer 18/15
RULE_SETS = [(21, 17), (19, 15), (25, 21), (21, 18), (21, 15)]


def engine_dealer_outcomes(upcard: str, threshold: int, target: int) -> dict[int, float]:
    """Oracle: the dealer's final totals scored with the engine's own ``hand_total``."""

    @cache
    def walk(cards: tuple[str, ...]) -> dict[int, float]:
        total = hand_total(cards, target)[0]
        if total > target:
            return {target + 1: 1.0}
        if total >= threshold:
            return {total: 1.0}
        out: dict[int, float] = {}
        for rank, p in DRAW_P.items():
            for final, q in walk(tuple(sorted((*cards, rank)))).items():
                out[final] = out.get(final, 0.0) + p * q
        return out

    return walk((upcard,))


@pytest.mark.parametrize(("target", "threshold"), RULE_SETS)
def test_dealer_outcomes_count_aces_like_the_engine(target: int, threshold: int) -> None:
    for upcard in RANKS:
        expected = engine_dealer_outcomes(upcard, threshold, target)
        got = dealer_outcomes(points(upcard), threshold, target)
        assert set(got) == set(expected)
        assert all(got[k] == pytest.approx(v, abs=1e-12) for k, v in expected.items())


@given(
    ranks=st.lists(st.sampled_from(RANKS), min_size=1, max_size=8),
    target=st.integers(15, 31),
)
def test_hand_value_matches_the_engine(ranks: list[str], target: int) -> None:
    hard = sum(points(r) for r in ranks)
    aces = ranks.count("A")
    assert hand_value(hard, aces, target) == hand_total(ranks, target)[0]


def test_two_aces_are_22_under_target_25() -> None:
    assert hand_value(2, 2, 25) == 22
    assert hand_value(5, 2, 25) == 25


def test_classic_basic_strategy_spots() -> None:
    # hard 16 vs dealer 10 -> hit ; hard 12 vs 6 -> stand ; hard 20 -> stand
    assert hit_ev(16, 0, 10, 17, 21) > stand_ev(16, 10, 17, 21)
    assert stand_ev(12, 6, 17, 21) > hit_ev(12, 0, 6, 17, 21)
    assert stand_ev(20, 10, 17, 21) > hit_ev(20, 0, 10, 17, 21)


@pytest.mark.parametrize("match", range(40))
def test_bots_play_full_matches_with_legal_actions_only(match: int) -> None:
    cfg = BlackjackConfig(seats=4, total_rounds=10, events_mode=EventsMode.DRAFT)
    s = R.setup(cfg, match.to_bytes(16, "big"))
    steps = 0
    while s.phase is not Phase.OVER:
        steps += 1
        assert steps < 5000
        moved = False
        for seat in range(4):
            payload = decide(R.view(s, seat))
            if payload is not None:
                s = R.apply(s, R.parse_action(seat, payload)).state
                moved = True
                break
        assert moved, "no bot could move"


# ---------------------------------------------------------------- the wave 1 cards (Task 6)
from dataclasses import replace  # noqa: E402
from typing import Any  # noqa: E402

from app.engine.blackjack.events import (  # noqa: E402
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
)
from app.engine.blackjack.state import Action, BlackjackState  # noqa: E402
from app.engine.bots.blackjack_strategy import (  # noqa: E402
    best_ev,
    dealer_outcomes_from,
    double_ev,
    five_card_hit_ev,
    split_ev,
    stand_ev_vs,
)
from app.engine.catalog import WAVE1_CATALOG  # noqa: E402
from app.engine.events.catalog import ActiveEvent  # noqa: E402

RW = BlackjackRules(WAVE1_CATALOG)


def wave_table(seats: int = 1, **cfg: Any) -> BlackjackState:
    return RW.setup(BlackjackConfig(seats=seats, **cfg), bytes(16))


def rigged(state: BlackjackState, *cards: str) -> BlackjackState:
    return replace(state, shoe=tuple(cards) + ("2C",) * 60, shoe_pos=0, curse_index=None)


def with_active(state: BlackjackState, *card_ids: str) -> BlackjackState:
    events = tuple(ActiveEvent(card_id, {}, None, 1) for card_id in card_ids)
    return replace(state, scheduler=replace(state.scheduler, active=events))


def played(state: BlackjackState, *moves: str) -> BlackjackState:
    """Seat 0 bets 100 and makes ``moves``."""
    state = RW.apply(state, Action("bet", 0, amount=100)).state
    for move in moves:
        state = RW.apply(state, Action(move, 0)).state  # type: ignore[arg-type]
    return state


def test_dealer_outcomes_from_any_start() -> None:
    assert dealer_outcomes(10, 17, 21) == dealer_outcomes_from(10, 0, 17, 21)
    assert dealer_outcomes(1, 17, 21) == dealer_outcomes_from(1, 1, 17, 21)
    assert dealer_outcomes_from(17, 0, 17, 21) == {17: 1.0}  # a known 17 stands
    assert sum(dealer_outcomes_from(16, 0, 17, 21).values()) == pytest.approx(1.0)
    assert stand_ev_vs({17: 1.0}, 18, 21) == 1.0
    assert stand_ev_vs({17: 0.5, 22: 0.5}, 17, 21) == 0.5


def test_five_card_hit_ev_wins_on_any_fifth_card_that_fits() -> None:
    # 4 cards at 15 against a 4: a 5th card of 6 or less wins at once, anything else busts
    assert five_card_hit_ev(15, 0, 4, 1, 4, 17, 21) == pytest.approx(6 / 13 - 7 / 13)
    assert five_card_hit_ev(15, 0, 4, 2, 4, 17, 21) == pytest.approx(2 * 6 / 13 - 7 / 13)


def test_split_ev_is_twice_the_mean_best_of_one_card_plus_a_draw() -> None:
    draws = [(p, 1 / 13) for p in range(1, 10)] + [(10, 4 / 13)]
    expected = 2 * sum(q * best_ev(10 + p, int(p == 1), 6, 17, 21) for p, q in draws)
    assert split_ev(10, 6, 17, 21) == pytest.approx(expected)


def test_bot_surrenders_a_hard_16_against_a_ten_under_the_white_flag() -> None:
    state = played(rigged(with_active(wave_table(), WHITE_FLAG), "TS", "TD", "6H", "7C"))
    assert "surrender" in RW.legal_actions(state, 0)
    assert decide(RW.view(state, 0)) == {"kind": "surrender"}
    state = played(rigged(with_active(wave_table(), WHITE_FLAG), "TS", "TD", "9H", "7C"))
    assert decide(RW.view(state, 0)) == {"kind": "stand"}  # 19 against a ten keeps the hand


def test_bot_stands_on_a_known_dealer_bust_card() -> None:
    cards = ("TS", "TD", "3H", "6C")  # 13 against T + 6 (16, it must draw)
    blind = played(rigged(wave_table(), *cards))
    assert decide(RW.view(blind, 0)) == {"kind": "hit"}  # 13 against a ten
    seen = played(rigged(with_active(wave_table(), FACE_UP), *cards))
    assert RW.view(seen, 0)["dealer"]["hidden"] == 0
    assert decide(RW.view(seen, 0)) == {"kind": "stand"}


def test_bot_hits_four_cards_for_the_five_card_win() -> None:
    cards = ("2S", "4C", "3H", "TC", "4D", "6C")  # 2-3-4-6 = 15 with 4 cards, against a 4
    plain = played(rigged(wave_table(), *cards), "hit", "hit")
    assert len(plain.seats[0].hands[0].cards) == 4
    assert decide(RW.view(plain, 0)) == {"kind": "stand"}
    rule = played(rigged(with_active(wave_table(), FIVE_CARD_RULE), *cards), "hit", "hit")
    assert decide(RW.view(rule, 0)) == {"kind": "hit"}


@pytest.mark.parametrize("upcard", ["6", "T"])
def test_bot_splits_kq_when_free_split_pays(upcard: str) -> None:
    state = played(rigged(with_active(wave_table(), FREE_SPLIT), "KS", f"{upcard}D", "QH", "7C"))
    assert "split" in RW.legal_actions(state, 0)
    up = points(f"{upcard}D")
    rest = max(stand_ev(20, up, 17, 21), hit_ev(20, 0, up, 17, 21), double_ev(20, 0, up, 17, 21))
    expected = "split" if split_ev(10, up, 17, 21) > rest else "stand"
    assert decide(RW.view(state, 0)) == {"kind": expected}


def test_bot_splits_only_aces_and_eights_without_free_split() -> None:
    eights = played(rigged(wave_table(), "8S", "TD", "8H", "7C"))
    assert decide(RW.view(eights, 0)) == {"kind": "split"}
    fives = played(rigged(wave_table(), "5S", "6D", "5H", "7C"))
    assert decide(RW.view(fives, 0))["kind"] != "split"


def test_bot_plays_a_joker_hand_by_its_total() -> None:
    joker = ActiveEvent(JOKER_CARD, {}, None, 1)
    state = wave_table()
    state = replace(state, scheduler=replace(state.scheduler, active=(joker,)))
    state = played(rigged(state, "6D", "8H", "TC"))  # ** + 8 = 19 (soft), against a 6
    assert state.seats[0].hands[0].cards == ("**", "8H")
    assert decide(RW.view(state, 0)) == {"kind": "stand"}


def test_bot_bets_double_when_gala_is_active() -> None:
    assert decide(RW.view(wave_table(), 0)) == {"kind": "bet", "amount": 50}
    assert decide(RW.view(with_active(wave_table(), GALA_ROUND), 0)) == {
        "kind": "bet",
        "amount": 100,
    }


def betting(card: str, mine: int, theirs: int, round_no: int = 1) -> dict[str, Any]:
    """Seat 0 holds ``card`` in the betting phase, with ``mine`` chips against ``theirs``."""
    state = wave_table(seats=2, events_mode=EventsMode.CHOSEN, initial_hands=((card,), ()))
    seats = (replace(state.seats[0], chips=mine), replace(state.seats[1], chips=theirs))
    return RW.view(replace(state, seats=seats, round_no=round_no), 0)


@pytest.mark.parametrize(
    ("card", "mine", "theirs", "round_no", "plays"),
    [
        (GALA_ROUND, 500, 1000, 1, True),  # behind
        (GALA_ROUND, 1000, 500, 1, False),
        (WHITE_FLAG, 1000, 500, 1, True),  # leading
        (WHITE_FLAG, 500, 1000, 1, False),
        (FREE_SPLIT, 500, 1000, 8, False),  # never
        (FACE_UP, 1000, 500, 7, True),  # the last 3 rounds (of 10)
        (FACE_UP, 500, 1000, 6, False),
        (FIVE_CARD_RULE, 500, 1000, 1, True),  # behind
        (FIVE_CARD_RULE, 1000, 500, 1, False),
        (JOKER_CARD, 500, 1000, 1, True),  # behind
        (JOKER_CARD, 1000, 950, 1, True),  # within 10% of the leader
        (JOKER_CARD, 1000, 500, 1, False),
        (f"{GALA_ROUND}+", 500, 1000, 1, True),  # an upgraded card plays like its base
    ],
)
def test_bot_plays_its_wave_cards_by_the_score(
    card: str, mine: int, theirs: int, round_no: int, plays: bool
) -> None:
    payload = decide(betting(card, mine, theirs, round_no))
    assert payload is not None
    assert (payload["kind"] == "play_card") is plays


def test_bot_picks_a_choice_for_an_upgraded_card() -> None:
    view = betting(f"{MOVING_TARGET}+", 500, 1000, 8)  # behind, late
    payload = decide(view)
    assert payload is not None and payload["kind"] == "play_card"
    assert payload["choice"] in view["you"]["card_choices"][payload["index"]]
    assert payload["choice"] in (19, 25)


@given(
    cards=st.lists(st.sampled_from("A23456789TJQK"), min_size=4, max_size=4),
    upgraded=st.booleans(),
)
def test_bot_always_answers_a_legal_payload_with_surrender_or_split_legal(
    cards: list[str], upgraded: bool
) -> None:
    flag = ActiveEvent(WHITE_FLAG, {}, None, 3, upgraded=upgraded)
    split = ActiveEvent(FREE_SPLIT, {}, None, 2, upgraded=upgraded)
    state = wave_table()
    state = replace(state, scheduler=replace(state.scheduler, active=(flag, split)))
    seat0, dealer_up, seat0b, hole = (f"{rank}S" for rank in cards)
    state = rigged(state, seat0, dealer_up, seat0b, hole)
    state = RW.apply(state, Action("bet", 0, amount=100)).state
    for _ in range(200):  # up to 4 hands, each hitting small cards from the filler
        if state.phase is not Phase.PLAYING:
            break
        legal = RW.legal_actions(state, 0)
        payload = decide(RW.view(state, 0))
        assert payload is not None and payload["kind"] in legal
        state = RW.apply(state, RW.parse_action(0, payload)).state
    assert state.phase is not Phase.PLAYING
