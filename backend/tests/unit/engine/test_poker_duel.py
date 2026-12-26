"""A run's fight at the poker table: every chip, against one foe or two (F4 spec §3, §6.3, §7)."""

import hashlib
import json
from dataclasses import replace
from typing import Any

import pytest

from app.engine.bots.poker import ROTATION, decide
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import is_upgraded
from app.engine.events.modes import EventsMode
from app.engine.house import Duel, HouseTerms
from app.engine.poker.events import BURN, GAG, SAFETY_NET, SPY_CARD, SWAP, THREE_CARDS, WILD_CARD
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Cap, Phase, PokerConfig, PokerState
from tests.unit.engine.poker_helpers import act, next_hand, rig, total_chips

R = PokerRules()
TERMS = HouseTerms(debt=20_000, limit=50_000, base=1000)
CONFIG_KEYS = {"seat_chips", "hands_per_level", "peek_every", "gift_on_ask", "starting_chips"}


def fight(
    foes: int = 1, seed: bytes = bytes(16), terms: HouseTerms = TERMS, **cfg: Any
) -> PokerState:
    table = {key: cfg.pop(key) for key in list(cfg) if key in CONFIG_KEYS}
    config = PokerConfig(
        seats=1 + foes, events_mode=EventsMode.RANDOM, duel=Duel(0, terms, **cfg), **table
    )
    return R.setup(config, seed)


def house(state: PokerState) -> Any:
    assert state.house is not None
    return state.house


def do(state: PokerState, kind: str, seat: int = 0, **kw: Any) -> PokerState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def refused(state: PokerState, kind: str, seat: int = 0, **kw: Any) -> str:
    with pytest.raises(EngineError) as error:
        do(state, kind, seat, **kw)
    return error.value.code


def hold(state: PokerState, seat: int, *cards: str) -> PokerState:
    players = list(state.players)
    players[seat] = replace(players[seat], chaos_hand=cards)
    return replace(state, players=tuple(players))


def my_turn(state: PokerState) -> PokerState:
    """The first decision of mine, everybody before me calling or checking."""
    while state.to_act != 0:
        assert state.to_act is not None
        kind = "call" if "call" in R.legal_actions(state, state.to_act) else "check"
        state = act(state, state.to_act, kind)
    return state


def stacks(state: PokerState, *chips: int) -> PokerState:
    """The hand's start with these stacks: the chips move between hands, never appear."""
    before = replace(
        state,
        phase=Phase.HAND_END,
        hand_no=state.hand_no - 1,
        players=tuple(
            replace(p, chips=c, bet=0, invested=0)
            for p, c in zip(state.players, chips, strict=True)
        ),
    )
    return R._run(before)[0]


def showdown(state: PokerState, winner: int, amount: int) -> PokerState:
    """The hand in play goes to ``winner``, heads-up, with ``amount`` from each."""
    holes = {winner: "As Ah", 1 - winner: "7c 2d"}
    state = rig(state, holes, "Ks Qd 8h 5c 3s")
    hand = state.hand_no
    raised = False
    while state.phase is Phase.BETTING and state.hand_no == hand:
        seat = state.to_act
        assert seat is not None
        me = state.players[seat]
        legal = R.legal_actions(state, seat)
        if not raised and amount > state.current_bet:
            raised = True
            all_in = amount >= me.bet + me.chips
            state = act(state, seat, "all_in" if all_in else "raise", 0 if all_in else amount)
        else:
            state = act(state, seat, "call" if "call" in legal else "check")
    return state


# ------------------------------------------------------------------ rooms
def as_before(view: dict[str, Any]) -> dict[str, Any]:
    """The view without what the tables of a run were told later: which cards in play came with a
    "+", which no card of a room ever does."""
    active = [dict(event) for event in view["events"]["active"]]
    assert not any(event.pop("upgraded") for event in active)
    return {**view, "events": {**view["events"], "active": active}}


def room_digest() -> str:
    """Every view and fact of 27 room matches (24 of random play, 3 of the bots), hashed."""
    digest = hashlib.sha256()
    for n in range(27):
        rng = Rng.from_seed(n.to_bytes(16, "big"), "test")
        mode = (EventsMode.RANDOM, EventsMode.OFF)[n % 4 == 3]
        config = PokerConfig(seats=2 + n % 5, hand_limit=12, hands_per_level=5, events_mode=mode)
        state = R.setup(config, n.to_bytes(16, "big"))
        while state.phase is not Phase.OVER:
            seat = R.pending_seats(state)[0]
            view = R.view(state, seat)
            digest.update(json.dumps(as_before(view), sort_keys=True).encode())
            if n >= 24:
                payload = decide(view, ROTATION[seat % len(ROTATION)], rng)
                assert payload is not None
            else:
                payload = random_payload(view, rng)
            step = R.apply(state, R.parse_action(seat, payload))
            digest.update(repr([(f.name, f.data, f.public) for f in step.facts]).encode())
            state = step.state
        digest.update(repr(R.outcome(state)).encode())
    return digest.hexdigest()


def random_payload(view: dict[str, Any], rng: Rng) -> dict[str, Any]:
    """Any legal action, a playable card half the time, with a choice it accepts."""
    you = view["you"]
    if you["playable_cards"] and rng.randbelow(2):
        index = you["playable_cards"][rng.randbelow(len(you["playable_cards"]))]
        needs = you["needs"][index]
        payload = {"kind": "play_card", "index": index}
        for need, options in needs.items():
            payload["card" if need == "hole" else need] = options[rng.randbelow(len(options))]
        if payload.get("card2") == payload.get("card") and "card2" in payload:
            payload["card2"] = next(c for c in needs["card2"] if c != payload["card"])
        return payload
    kinds = [k for k in you["legal"] if k != "play_card" and (k != "fold" or not rng.randbelow(4))]
    kind = kinds[rng.randbelow(len(kinds))] if kinds else "fold"
    if kind == "raise":
        low, high = you["raise"]["min"], you["raise"]["max"]
        return {"kind": "raise", "amount": low + rng.randbelow(high - low + 1)}
    if kind == "pick_card":
        return {"kind": "pick_card", "index": rng.randbelow(2)}
    return {"kind": kind}


def test_a_room_without_a_duel_is_unchanged() -> None:
    # taken from the rules as they were before the duel (RULES_VERSION 12)
    assert room_digest() == "829dca4652267a9a039a2f3706e788c0c914ced030513f4f06fd2ae060a5e265"
    room = R.setup(PokerConfig(seats=2, events_mode=EventsMode.RANDOM), bytes(16))
    view = R.view(room, room.to_act)
    assert not {"house", "peeked"} & set(view["you"])
    assert not any("hole" in seat for seat in view["seats"])
    assert refused(room, "ask_card", room.to_act or 0) == "ILLEGAL_ACTION"


# ------------------------------------------------------------------ asking
def test_i_ask_only_when_it_is_my_turn_to_act() -> None:
    state = fight()
    foe = state if state.to_act == 1 else act(my_turn(state), 0, "call")
    assert foe.to_act == 1
    assert R.view(foe, 0)["you"]["house"]["why_not"] == "turn"
    assert refused(foe, "ask_card") == "NOT_YOUR_TURN"
    assert refused(foe, "ask_card", 1) == "ILLEGAL_ACTION"  # the house lends to me alone
    state = my_turn(state)
    assert "ask_card" in R.legal_actions(state, 0)
    asked = do(state, "ask_card")
    seen = R.view(asked, 0)["you"]["house"]
    assert (seen["debt"], seen["asked"], len(seen["offer"])) == (21_000, 1, 2)
    assert any(card["playable"] for card in seen["offer"])
    taken = do(asked, "take_card", index=1)
    assert taken.players[0].chaos_hand == (seen["offer"][1]["card_id"],)
    assert taken.to_act == 0


def test_an_open_offer_blocks_every_other_action() -> None:
    state = do(hold(my_turn(fight()), 0, THREE_CARDS), "ask_card")
    assert R.legal_actions(state, 0) == ("take_card",)
    you = R.view(state, 0)["you"]
    assert you["playable_cards"] == []
    assert you["gag"] is None
    for kind in ("fold", "call", "check", "all_in", "play_card", "ask_card"):
        assert refused(state, kind) == "ILLEGAL_ACTION"
    kept = do(state, "timeout")
    assert kept.players[0].chaos_hand == (THREE_CARDS, house(state).offer[0])


def test_mordaca_counts_as_playable_when_it_could_go_with_a_raise() -> None:
    state = my_turn(fight())
    playable = R._playable_now(state, 0)
    assert playable(GAG)  # never on its own, always with a bet
    assert R.playable_indices(hold(state, 0, GAG), 0) == ()
    assert playable(THREE_CARDS)
    assert not playable(WILD_CARD)  # only from the flop on
    capped = replace(state, cap=Cap(1, state.current_bet, state.street))
    assert not R._playable_now(capped, 0)(GAG)  # another one already holds


def test_a_card_that_returns_comes_back_to_the_hand() -> None:
    state = my_turn(fight(terms=replace(TERMS, returns=2)))
    state = do(hold(state, 0, THREE_CARDS, GAG), "play_card", index=0)
    assert state.players[0].chaos_hand == (THREE_CARDS, GAG)
    assert len(state.players[0].hole) == 3
    legal = R.legal_actions(state, 0)
    state = do(state, "call" if "call" in legal else "all_in", gag=1)
    assert GAG in state.players[0].chaos_hand  # a Mordaça too, though it goes with a bet


# ------------------------------------------------------------------ what the foes hold
def test_foes_start_with_their_cards_and_a_boss_gets_more() -> None:
    state = fight(foes=2, foe_cards=2, foe_upgraded=1)
    assert state.players[0].chaos_hand == ()
    for foe in state.players[1:]:
        assert len(set(foe.chaos_hand)) == 2
        assert sum(map(is_upgraded, foe.chaos_hand)) == 1
    boss = fight(foe_cards=2, foe_deals=True)
    held = []
    for _ in range(8):
        held.append(len(boss.players[1].chaos_hand))
        boss = next_hand(boss)
    assert held == [2, 2, 3, 3, 3, 3, 3, 3]  # one at hand 3; at 7 it already holds three


def test_cards_come_to_me_at_hand_3_and_every_4_as_many_as_i_may_hold() -> None:
    def held(state: PokerState) -> list[int]:
        out = []
        for _ in range(12):
            out.append(len(state.players[0].chaos_hand))
            assert state.players[1].chaos_hand == ()  # an ordinary rival gets no more
            state = next_hand(state)
        return out

    assert held(fight()) == [0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3]
    assert held(fight(terms=replace(TERMS, hold=2)))[-1] == 2


def test_each_ask_deals_a_card_to_the_rival_up_to_three() -> None:
    state = my_turn(fight(gift_on_ask=True, foe_cards=2))
    state = do(state, "ask_card")
    assert len(state.players[1].chaos_hand) == 3
    assert len(set(state.players[1].chaos_hand)) == 3
    state = do(do(state, "take_card", index=0), "ask_card")
    assert len(state.players[1].chaos_hand) == 3
    assert len(do(my_turn(fight()), "ask_card").players[1].chaos_hand) == 0


# ------------------------------------------------------------------ the ruler
def test_a_step_is_a_tenth_of_the_chips_that_passed_to_me() -> None:
    assert house(showdown(fight(), 0, 100)).steps == 1
    assert house(showdown(fight(), 0, 100)).debt == 19_000
    assert house(showdown(fight(), 0, 99)).steps == 0
    assert house(showdown(fight(), 0, 350)).steps == 3
    assert house(showdown(fight(), 1, 350)).steps == 0


def test_the_best_total_counts_not_the_current_one() -> None:
    state = showdown(fight(), 0, 500)
    assert (house(state).steps, house(state).debt) == (5, 15_000)
    state = showdown(state, 1, 300)
    assert state.players[0].chips + state.players[0].invested == 1200
    state = showdown(state, 0, 200)
    assert (house(state).steps, house(state).debt) == (5, 15_000)
    state = showdown(state, 0, 200)
    assert (house(state).steps, house(state).debt) == (6, 14_000)


def test_uncalled_chips_and_the_pot_in_play_do_not_count() -> None:
    state = my_turn(fight())
    state = act(state, 0, "all_in")  # a thousand of mine out there, nobody has paid
    assert house(state).steps == 0
    state = act(state, 1, "fold")
    assert house(state).steps == 0  # only the blinds came to me


def test_the_richer_boss_makes_longer_steps() -> None:
    assert house(showdown(fight(seat_chips=(1000, 2000)), 0, 199)).steps == 0
    assert house(showdown(fight(seat_chips=(1000, 2000)), 0, 200)).steps == 1


def test_with_two_foes_a_step_is_a_tenth_of_both() -> None:
    state = stacks(fight(foes=2), 1400, 600, 1000)
    state = next_hand(state)
    assert house(state).steps == (state.hand_start_chips[0] - 1000) * 10 // 2000


def test_a_card_makes_only_its_own_hand_worth_more() -> None:
    state = my_turn(fight(terms=replace(TERMS, fresh_times=2)))
    state = do(hold(state, 0, SAFETY_NET), "play_card")
    state = showdown(state, 0, 100)
    assert house(state).debt == 18_000
    assert house(showdown(state, 0, 100)).debt == 17_000


# ------------------------------------------------------------------ the end
def test_every_chip_wins() -> None:
    state = showdown(fight(), 0, 1000)
    assert state.phase is Phase.OVER
    outcome = R.outcome(state)
    assert outcome is not None
    assert outcome.winners == (0,)
    assert house(state).steps == 10


def test_i_bust_and_the_match_ends_with_two_foes_alive() -> None:
    state = fight(foes=2)
    state = rig(state, {0: "7c 2d", 1: "As Ah", 2: "Jc 4d"}, "Ks Qd 8h 5c 3s")
    hand = state.hand_no
    while state.phase is Phase.BETTING and state.hand_no == hand:
        seat = state.to_act
        assert seat is not None
        legal = R.legal_actions(state, seat)
        kind = "fold" if seat == 2 else ("all_in" if "all_in" in legal else "call")
        state = act(state, seat, kind)
    assert state.phase is Phase.OVER
    assert [p.eliminated for p in state.players] == [True, False, False]
    outcome = R.outcome(state)
    assert outcome is not None
    assert 0 not in outcome.winners
    assert total_chips(state) == 3000


# ------------------------------------------------------------------ the bosses' rules
def test_every_third_hand_the_rival_sees_one_of_my_cards() -> None:
    state = fight(peek_every=3)
    seen = set()
    for hand in range(1, 13):
        assert state.hand_no == hand
        mine, his = R.view(state, 0), R.view(state, 1)
        if hand % 3:
            assert state.peek is None
            assert mine["you"]["peeked"] is None
            assert "hole" not in his["seats"][0]
        else:
            assert state.peek in (0, 1)
            seen.add(state.peek)
            assert mine["you"]["peeked"] == state.peek
            shown = his["seats"][0]["hole"]
            assert shown[state.peek] == state.players[0].hole[state.peek]
            assert shown[1 - state.peek] is None
        assert "hole" not in mine["seats"][0]
        assert "hole" not in mine["seats"][1]
        assert "hole" not in R.view(state, None)["seats"][0]
        state = next_hand(state)
    assert seen == {0, 1}


def test_a_swapped_card_is_no_longer_seen() -> None:
    state = fight(peek_every=1)
    state = my_turn(state)
    assert state.peek is not None
    other = state.players[0].hole[1 - state.peek]
    seen = state.players[0].hole[state.peek]
    kept = do(hold(state, 0, SWAP), "play_card", card=other)
    assert kept.peek == state.peek
    gone = do(hold(state, 0, SWAP), "play_card", card=seen)
    assert gone.peek is None
    assert "hole" not in R.view(gone, 1)["seats"][0]


def test_the_rivals_bot_counts_the_card_it_sees() -> None:
    """He holds a pair of kings; knowing that I hold an ace on an ace-high board, he gives up
    where he would have called."""
    state = fight(peek_every=1)
    state = rig(my_turn(state), {0: "As 9d", 1: "Kc Kd"}, "Ah 7c 2s 4d 3h")
    state = replace(state, peek=0)
    state = act(state, 0, "call" if "call" in R.legal_actions(state, 0) else "check")
    while state.street.value == "preflop":
        assert state.to_act is not None
        legal = R.legal_actions(state, state.to_act)
        state = act(state, state.to_act, "check" if "check" in legal else "call")
    state = my_turn(state)
    state = act(state, 0, "raise", 40)
    assert state.to_act == 1

    def folds(s: PokerState) -> int:
        votes = [
            decide(R.view(s, 1), "rock", Rng.from_seed(bytes([n]) * 16, "bot")) for n in range(12)
        ]
        return sum(v is not None and v["kind"] == "fold" for v in votes)

    assert (folds(state), folds(replace(state, peek=None))) == (12, 0)


# ------------------------------------------------------------------ what others see
def test_no_view_shows_my_offer_or_his_cards() -> None:
    state = do(my_turn(fight(foes=2, foe_cards=2)), "ask_card")
    offer = house(state).offer
    for seat in (1, 2, None):
        text = json.dumps(R.view(state, seat))
        assert "house" not in text
        assert not any(card in text for card in offer if card not in all_held(state))
    mine = R.view(state, 0)
    assert all(card in json.dumps(mine) for card in offer)
    for foe in mine["seats"][1:]:
        assert (foe["chaos_hand"], foe["chaos_hand_size"]) == (None, 2)
    assert "rng" not in json.dumps(mine)


def all_held(state: PokerState) -> set[str]:
    return {card for p in state.players for card in p.chaos_hand}


@pytest.mark.parametrize(
    "bad",
    [
        {"seat_chips": (1000,)},
        {"seat_chips": (1000, 10)},
        {"peek_every": -1},
        {"events_mode": EventsMode.OFF},
        {"duel": Duel(2, TERMS)},
    ],
)
def test_a_duel_config_is_checked(bad: dict[str, Any]) -> None:
    good: dict[str, Any] = {"seats": 2, "events_mode": EventsMode.RANDOM, "duel": Duel(0, TERMS)}
    PokerConfig(**good)
    with pytest.raises(ValueError):
        PokerConfig(**good | bad)


def test_spying_and_burning_still_work_in_a_duel() -> None:
    state = my_turn(fight())
    state = do(hold(state, 0, SPY_CARD, BURN), "play_card", index=0)
    assert R.view(state, 0)["you"]["spied"]["seat"] == 1
    assert do(state, "play_card", index=0).deck_pos == state.deck_pos + 1
