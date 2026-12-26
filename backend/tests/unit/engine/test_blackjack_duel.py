"""A run's fight at the 21: me against rivals, the dealer against us all (F4 spec §3, §6.3, §7)."""

import hashlib
import json
from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.events import (
    BLACKJACK_CARDS,
    BUST_INSURANCE,
    CURSED_CARD,
    FACE_UP,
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
from app.engine.bots.blackjack import decide
from app.engine.core.types import EngineError
from app.engine.events.catalog import is_upgraded
from app.engine.house import Duel, HouseTerms

R = BlackjackRules()
FILLER = ("2C",) * 80
TERMS = HouseTerms(debt=20_000, limit=50_000, base=1000)
CONFIG_KEYS = {
    "seat_chips", "min_bet", "min_bet_doubles_every", "dealer_offset", "limit_moves_every",
    "total_rounds",
}  # fmt: skip


def fight(
    rivals: int = 1, seed: bytes = bytes(16), terms: HouseTerms = TERMS, **cfg: Any
) -> BlackjackState:
    table = {key: cfg.pop(key) for key in list(cfg) if key in CONFIG_KEYS}
    config = BlackjackConfig(
        seats=1 + rivals, events_mode=EventsMode.RANDOM, duel=Duel(0, terms, **cfg), **table
    )
    return R.setup(config, seed)


def act(state: BlackjackState, kind: str, seat: int = 0, **kw: Any) -> BlackjackState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def rig(state: BlackjackState, cards: str) -> BlackjackState:
    """Deal order: each seat, dealer, each seat, dealer, then what is drawn."""
    return replace(state, shoe=tuple(cards.split()) + FILLER, shoe_pos=0, curse_index=None)


def bets(state: BlackjackState, amount: int = 50) -> BlackjackState:
    for seat in (*state.seats[1:], state.seats[0]):
        if not seat.eliminated:
            state = act(state, "bet", seat.seat, amount=amount)
    return state


def hold(state: BlackjackState, seat: int, *cards: str) -> BlackjackState:
    return R.set_seat(state, replace(state.seats[seat], chaos_hand=cards))


def refused(state: BlackjackState, kind: str, seat: int = 0, **kw: Any) -> str:
    with pytest.raises(EngineError) as error:
        act(state, kind, seat, **kw)
    return error.value.code


def stand_all(state: BlackjackState) -> BlackjackState:
    """Every hand left in the round stands."""
    round_no = state.round_no
    while state.phase is Phase.PLAYING and state.round_no == round_no:
        assert state.turn is not None
        kind = (
            "accept_bust"
            if state.seats[state.turn[0]].hands[state.turn[1]].bust_pending
            else "stand"
        )
        state = act(state, kind, state.turn[0])
    return state


def a_round(state: BlackjackState, cards: str = "TS TC TD 7S 9C 9D") -> BlackjackState:
    """One round, everybody standing: with these cards I lose, the rival ties the dealer."""
    return stand_all(bets(rig(state, cards), R.min_bet(state.config, state.round_no)))


WIN = "TS TC TD TH 7C 8D"  # me 20, the rival 17, the dealer 18
LOSE = "TS TC TD 7S TH 8D"  # me 17, the rival 20, the dealer 18
PUSH = "TS TC TD 8S TH 8C"  # me 18, the rival 20, the dealer 18


def house(state: BlackjackState) -> Any:
    assert state.house is not None
    return state.house


# ------------------------------------------------------------------ rooms
def as_before(view: dict[str, Any]) -> dict[str, Any]:
    """The view without what the tables of a run were told later: which cards in play came with a
    "+", which no card of a room ever does."""
    active = [dict(event) for event in view["events"]["active"]]
    assert not any(event.pop("upgraded") for event in active)
    return {**view, "events": {**view["events"], "active": active}}


def room_digest() -> str:
    """Every view and fact of 60 bot matches in rooms, hashed."""
    digest = hashlib.sha256()
    for n in range(60):
        mode = list(EventsMode)[n % 4]
        chosen = (MOVING_TARGET, CURSED_CARD) if mode is EventsMode.CHOSEN else ()
        config = BlackjackConfig(seats=1 + n % 4, events_mode=mode, chosen_events=chosen)
        state = R.setup(config, n.to_bytes(16, "big"))
        while state.phase is not Phase.OVER:
            seat = R.pending_seats(state)[0]
            view = R.view(state, seat)
            digest.update(json.dumps(as_before(view), sort_keys=True).encode())
            payload = decide(view)
            assert payload is not None
            step = R.apply(state, R.parse_action(seat, payload))
            digest.update(repr([(f.name, f.data, f.public) for f in step.facts]).encode())
            state = step.state
        digest.update(repr(R.outcome(state)).encode())
    return digest.hexdigest()


def test_a_room_without_a_duel_is_unchanged() -> None:
    # taken from the rules as they were before the duel (RULES_VERSION 12)
    assert room_digest() == "7775cd0ddf9c0696a3a92653f6320f2ae578238a563362346a4fd0eee0bc4abf"
    room = R.setup(BlackjackConfig(seats=2, events_mode=EventsMode.RANDOM), bytes(16))
    view = R.view(room, 0)
    assert "house" not in view["you"]
    assert "next_target" not in view
    room = bets(room)
    assert refused(room, "ask_card") == "ILLEGAL_ACTION"


# ------------------------------------------------------------------ betting
def test_the_rivals_bet_first_and_i_see_their_bets() -> None:
    state = fight(rivals=2)
    assert R.pending_seats(state) == (1, 2)
    assert R.legal_actions(state, 0) == ()
    assert refused(state, "bet", 0, amount=50) == "NOT_YOUR_TURN"
    state = act(state, "bet", 1, amount=70)
    assert R.pending_seats(state) == (2,)
    state = act(state, "bet", 2, amount=90)
    assert R.pending_seats(state) == (0,)
    view = R.view(state, 0)
    assert [s["bet"] for s in view["seats"]] == [None, 70, 90]
    assert view["you"]["legal"] == ["bet"]


def test_the_minimum_bet_doubles() -> None:
    config = fight(min_bet=50, min_bet_doubles_every=3).config
    assert [R.min_bet(config, n) for n in range(1, 11)] == [50] * 3 + [100] * 3 + [200] * 3 + [400]
    state = fight(min_bet=50, min_bet_doubles_every=3)
    for _ in range(3):
        state = a_round(state, PUSH)
    assert state.round_no == 4
    view = R.view(state, 0)
    assert view["min_bet"] == 100
    assert view["you"]["bet_limits"]["min"] == 100
    assert refused(state, "bet", 1, amount=90) == "ILLEGAL_ACTION"


def test_seats_may_start_with_other_chips() -> None:
    assert [s.chips for s in fight(seat_chips=(1000, 800)).seats] == [1000, 800]


# ------------------------------------------------------------------ cards
def test_foes_start_with_their_cards_and_a_boss_gets_more() -> None:
    state = fight(rivals=2, foe_cards=2, foe_upgraded=1)
    assert state.seats[0].chaos_hand == ()
    for rival in state.seats[1:]:
        assert len(set(rival.chaos_hand)) == 2
        assert sum(map(is_upgraded, rival.chaos_hand)) == 1
    boss = fight(foe_cards=2, foe_deals=True)
    held = []
    for _ in range(9):
        boss = stand_all(bets(rig(boss, PUSH)))
        held.append(len(boss.seats[1].chaos_hand))
        if boss.round_no == 5:  # it played two of them
            boss = hold(boss, 1, boss.seats[1].chaos_hand[0])
    # rounds 2 to 10: one more at round 2, none at 5 (it holds three), one at 8
    assert held == [3, 3, 3, 3, 1, 1, 2, 2, 2]


def test_cards_come_to_me_at_rounds_2_5_and_8_as_many_as_i_may_hold() -> None:
    def held(state: BlackjackState) -> list[int]:
        out = []
        while state.phase is not Phase.OVER:
            out.append(len(state.seats[0].chaos_hand))
            assert state.seats[1].chaos_hand == ()  # an ordinary rival gets no more
            state = a_round(state, PUSH)
        return out

    assert held(fight()) == [0, 1, 1, 1, 2, 2, 2, 3, 3, 3]
    assert held(fight(terms=replace(TERMS, hold=2))) == [0, 1, 1, 1, 2, 2, 2, 2, 2, 2]
    # what comes by itself is free, and does not make the next one I ask for dearer
    state = stand_all(bets(rig(fight(), PUSH)))
    state = bets(rig(state, PUSH))
    house = R.view(state, 0)["you"]["house"]
    assert (house["debt"], house["asked"], house["price"]) == (20_000, 0, 1000)


def test_the_house_may_give_a_card_before_the_first_round() -> None:
    state = fight(terms=replace(TERMS, gifts=1))
    assert len(state.seats[0].chaos_hand) == 1


# ------------------------------------------------------------------ asking
def test_i_ask_only_on_my_hand_and_never_after_a_bust() -> None:
    state = fight()
    assert refused(state, "ask_card") == "NOT_YOUR_TURN"  # the rival's bet
    state = act(rig(state, "TS TC TD 6S 9C 7D TH"), "bet", 1, amount=50)
    assert R.view(state, 0)["you"]["house"]["why_not"] == "turn"
    state = act(state, "bet", 0, amount=50)
    assert state.turn == (0, 0)
    assert "ask_card" in R.legal_actions(state, 0)
    busted = act(hold(state, 0, BUST_INSURANCE), "hit")
    assert busted.seats[0].hands[0].bust_pending
    assert "ask_card" not in R.legal_actions(busted, 0)
    assert refused(busted, "ask_card") == "ILLEGAL_ACTION"
    rival = act(state, "stand")
    assert rival.turn == (1, 0)
    assert refused(rival, "ask_card") == "NOT_YOUR_TURN"
    assert refused(rival, "ask_card", 1) == "ILLEGAL_ACTION"  # the house lends to me alone


def test_i_ask_see_two_and_keep_one() -> None:
    state = bets(rig(fight(), "TS TC TD 4S 9C 7D"))
    asked = act(state, "ask_card")
    seen = R.view(asked, 0)["you"]["house"]
    assert (seen["debt"], seen["asked"], len(seen["offer"])) == (21_000, 1, 2)
    assert any(card["playable"] for card in seen["offer"])
    taken = act(asked, "take_card", index=1)
    assert taken.seats[0].chaos_hand == (seen["offer"][1]["card_id"],)
    assert taken.turn == (0, 0)


def test_an_open_offer_blocks_hit_and_stand() -> None:
    state = act(bets(rig(fight(), "TS TC TD 4S 9C 7D")), "ask_card")
    assert R.legal_actions(state, 0) == ("take_card",)
    held = hold(state, 0, FACE_UP)
    assert R.view(held, 0)["you"]["playable_cards"] == []
    for kind in ("hit", "stand", "double", "ask_card", "play_card"):
        assert refused(state, kind) == "ILLEGAL_ACTION"
    assert act(state, "timeout").seats[0].chaos_hand == (house(state).offer[0],)


def test_each_split_hand_may_ask() -> None:
    state = bets(rig(fight(), "8S TC TD 8H 9C 7D 3C 4C"))
    state = act(act(state, "split"), "ask_card")
    state = act(act(state, "take_card", index=0), "stand")
    assert state.turn == (0, 1)
    state = act(state, "ask_card")
    assert (house(state).asked, house(state).debt) == (2, 23_000)


def test_paying_with_fichas_goes_through_the_action() -> None:
    state = bets(rig(fight(terms=replace(TERMS, purse=5000)), "TS TC TD 4S 9C 7D"))
    asked = R.apply(state, R.parse_action(0, {"kind": "ask_card", "pay": "fichas"})).state
    assert (house(asked).debt, house(asked).purse) == (20_000, 4000)
    with pytest.raises(EngineError):
        R.parse_action(0, {"kind": "ask_card", "pay": 3})


def test_a_card_that_returns_comes_back_to_the_hand() -> None:
    state = bets(rig(fight(terms=replace(TERMS, returns=1)), "TS TC TD 7S 9C 7D"))
    state = hold(state, 0, FACE_UP, GALA_ROUND)
    state = act(state, "play_card", index=0)
    assert state.seats[0].chaos_hand == (FACE_UP, GALA_ROUND)
    assert state.seats[0].sees_hole
    assert refused(state, "play_card", index=0) == "CARD_NOT_PLAYABLE"  # never twice in a round
    assert act(state, "play_card", index=1).seats[0].chaos_hand == (FACE_UP,)


# ------------------------------------------------------------------ the ruler
def test_a_round_in_profit_is_a_step() -> None:
    state = a_round(fight(), WIN)
    assert (house(state).steps, house(state).debt) == (1, 19_000)
    for cards in (PUSH, LOSE):
        state = a_round(state, cards)
        assert (house(state).steps, house(state).debt) == (1, 19_000)
    state = a_round(state, WIN)
    assert (house(state).steps, house(state).debt) == (2, 18_000)


def test_a_card_makes_only_its_own_round_worth_more() -> None:
    state = bets(rig(fight(terms=replace(TERMS, fresh_times=2)), WIN))
    state = stand_all(act(hold(state, 0, FACE_UP), "play_card"))
    assert house(state).debt == 18_000
    assert house(a_round(state, WIN)).debt == 17_000


# ------------------------------------------------------------------ the end
def finished(mine: int, *rivals: int, **cfg: Any) -> BlackjackState:
    """The last round, everybody pushing or losing nothing, with these chips at its end."""
    state = fight(rivals=len(rivals), total_rounds=1, seat_chips=(mine, *rivals), **cfg)
    cards = "TS " * (1 + len(rivals)) + "TD " + "8S " * (1 + len(rivals)) + "8D"
    return stand_all(bets(rig(state, cards), 10))


def test_most_chips_wins_and_a_tie_with_me_is_a_draw() -> None:
    for chips, winners in (
        ((500, 400), (0,)), ((400, 500), (1,)), ((500, 500), (0, 1)), ((500, 400, 500), (0, 2)),
    ):  # fmt: skip
        outcome = R.outcome(finished(*chips))
        assert outcome is not None
        assert outcome.winners == winners


def test_i_lose_at_once_without_the_minimum_bet() -> None:
    state = fight(rivals=2, seat_chips=(100, 1000, 1000))
    state = rig(state, "TS TC TH TD 7S TH TC 8D")
    for seat, amount in ((1, 10), (2, 10), (0, 100)):
        state = act(state, "bet", seat, amount=amount)
    state = stand_all(state)
    assert state.phase is Phase.OVER
    assert state.round_no == 1
    outcome = R.outcome(state)
    assert outcome is not None
    assert outcome.winners == (1, 2)


def test_without_the_next_minimum_bet_i_lose_even_beside_a_poorer_rival() -> None:
    state = fight(min_bet=50, min_bet_doubles_every=1, seat_chips=(90, 80))
    state = stand_all(bets(rig(state, PUSH.replace("TH", "8H", 1)), 50))
    assert state.phase is Phase.OVER  # the next round asks for 100
    outcome = R.outcome(state)
    assert outcome is not None
    assert outcome.winners == (1,)


def test_i_win_when_no_rival_can_bet() -> None:
    state = fight(seat_chips=(1000, 100))
    state = act(act(rig(state, WIN), "bet", 1, amount=100), "bet", 0, amount=10)
    outcome = R.outcome(stand_all(state))
    assert outcome is not None
    assert outcome.winners == (0,)


def test_the_last_round_needs_no_next_bet() -> None:
    outcome = R.outcome(finished(90, 80, min_bet=10, min_bet_doubles_every=1))
    assert outcome is not None
    assert outcome.winners == (0,)


# ------------------------------------------------------------------ the bosses' rules
def test_the_dealer_stands_on_18() -> None:
    state = bets(rig(fight(dealer_offset=3), "TS TC TD 9S 9C 7D 2H"))
    assert R.view(state, 0)["dealer_threshold"] == 18
    settled = stand_all(state).last_round
    assert settled is not None
    assert settled.dealer_cards == ("TD", "7D", "2H")
    state = act(hold(state, 0, MOVING_TARGET), "play_card", choice=25)
    assert R.dealer_threshold(state) == 22


def test_the_moving_limit_is_announced_a_round_before() -> None:
    seen = set()
    for seed in range(12):
        state = fight(limit_moves_every=2, seed=seed.to_bytes(16, "big"), seat_chips=(9000, 9000))
        announced = None
        for n in range(1, 11):
            view = R.view(state, 0)
            assert view["round"] == n
            if n in (3, 5, 7, 9):
                assert view["target"] == announced
                assert view["target"] in (19, 25)
                assert view["dealer_threshold"] == view["target"] - 4
                seen.add(announced)
            else:
                assert view["target"] == 21
            announced = view["next_target"]
            assert (announced is not None) == (n in (2, 4, 6, 8))
            state = a_round(state, "5S 6C TD 7S 5C 6D")
    assert seen == {19, 25}


def test_a_dealer_at_a_moved_limit_has_no_blackjack() -> None:
    state = replace(fight(limit_moves_every=2), round_no=3, table_target=19)
    state = bets(rig(state, "TS TC TD 4S 5C 9D"))
    assert state.phase is Phase.PLAYING  # 19 in two cards is no blackjack: I still play
    assert state.turn == (0, 0)
    assert R.view(state, 0)["dealer"]["peeked"] is False
    assert R.view(replace(state, table_target=21), 0)["dealer"]["peeked"] is True


# ------------------------------------------------------------------ what others see
def test_no_view_shows_my_offer_to_another_seat() -> None:
    state = act(bets(rig(fight(rivals=2), "TS TC TH TD 4S 9C 9H 7D")), "ask_card")
    offer = house(state).offer
    for seat in (1, 2, None):
        text = json.dumps(R.view(state, seat))
        assert "house" not in text
        assert not any(card in text for card in offer)
    mine = json.dumps(R.view(state, 0))
    assert all(card in mine for card in offer)
    assert "rng" not in mine


@pytest.mark.parametrize(
    "bad",
    [
        {"seat_chips": (1000,)},
        {"seat_chips": (1000, 5)},
        {"min_bet_doubles_every": -1},
        {"limit_moves_every": -1},
        {"dealer_offset": -1},
        {"seats": 1},
        {"events_mode": EventsMode.OFF},
        {"initial_hands": ((), ())},
    ],
)
def test_a_duel_config_is_checked(bad: dict[str, Any]) -> None:
    good: dict[str, Any] = {"seats": 2, "events_mode": EventsMode.RANDOM, "duel": Duel(0, TERMS)}
    BlackjackConfig(**good)
    with pytest.raises(ValueError):
        BlackjackConfig(**good | bad)


def test_every_card_of_the_game_can_be_offered() -> None:
    assert {card for card, _ in house(fight()).deck} == {card.id for card in BLACKJACK_CARDS}
