"""The first wave's poker cards (wave 1 spec §5.2), played on ``WAVE1_CATALOG``."""

from __future__ import annotations

import pytest

from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import BURN, SWAP, XRAY
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerState, Street
from tests.unit.engine.poker_helpers import rig, table

RW = PokerRules(WAVE1_CATALOG)
ON = EventsMode.RANDOM


def heads_up(chaos: dict[int, tuple[str, ...]]) -> PokerState:
    """Seat 0 is the button (it posts the small blind and opens), seat 1 the big blind."""
    return table([1000, 1000], button=0, chaos=chaos, rules=RW, events_mode=ON)


def act(state: PokerState, seat: int, kind: str, **kw: object) -> PokerState:
    return RW.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def refused(state: PokerState, action: Action) -> str:
    with pytest.raises(EngineError) as exc:
        RW.apply(state, action)
    return exc.value.code


def chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)


def check_down(state: PokerState) -> PokerState:
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        seat = state.to_act
        assert seat is not None
        kind = "check" if "check" in RW.legal_actions(state, seat) else "call"
        state = act(state, seat, kind)
    return state


# ---------------------------------------------------------------------------------------- Troca
def test_the_three_cards_match_the_spec() -> None:
    rarities = {card: WAVE1_CATALOG.get(card).rarity.value for card in (SWAP, BURN, XRAY)}
    assert rarities == {SWAP: "common", BURN: "common", XRAY: "rare"}
    assert all(WAVE1_CATALOG.get(card).trigger.kind == "never" for card in rarities)
    assert all(WAVE1_CATALOG.has(upgraded(card)) for card in rarities)


def test_swap_replaces_the_named_hole_card_with_the_next_of_the_deck() -> None:
    state = rig(heads_up({0: (SWAP,)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H")
    assert RW.card_needs(state, 0, 0) == {"hole": ["2C", "7D"]}
    state = act(state, 0, "play_card", card="2C")
    assert state.players[0].hole == ("KH", "7D") and state.deck_pos == 1
    assert state.to_act == 0  # a card never spends the turn


def test_swap_refuses_a_card_not_in_the_hole() -> None:
    state = rig(heads_up({0: (SWAP,)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H")
    for card in ("AS", "", "KH"):
        assert refused(state, Action("play_card", 0, card=card)) == "ILLEGAL_ACTION"


def test_swap_plus_replaces_both() -> None:
    state = rig(heads_up({0: (upgraded(SWAP),)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H")
    assert RW.card_needs(state, 0, 0) == {}
    assert refused(state, Action("play_card", 0, card="2C")) == "ILLEGAL_ACTION"
    state = act(state, 0, "play_card")
    assert state.players[0].hole == ("KH", "QH") and state.deck_pos == 2


def test_a_spy_keeps_the_card_it_saw_after_a_swap() -> None:
    """The spy saw a card; a Troca afterwards never shows it the card that replaced it."""
    state = table(
        [1000, 1000, 1000],
        button=2,
        chaos={2: ("poker.spy_card",), 0: (SWAP,)},
        rules=RW,
        events_mode=ON,
    )
    state = rig(state, {0: "2C 7D", 1: "9S 9C", 2: "AS AD"}, "KH QH JH TH 9H")
    state = act(state, 2, "play_card", target=0)
    seen = RW.view(state, 2)["you"]["spied"]["card"]
    state = act(act(state, 2, "call"), 0, "play_card", card=seen)
    assert seen not in state.players[0].hole
    spied = RW.view(state, 2)["you"]["spied"]
    assert spied["card"] == seen and spied["cards"] == [seen]
    assert "KH" not in str(RW.view(state, 2))


# --------------------------------------------------------------------------------------- Queima
def test_burn_skips_the_next_board_card() -> None:
    state = rig(heads_up({0: (BURN,)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(state, 0, "play_card")
    state = act(act(state, 0, "call"), 1, "check")
    assert state.street is Street.FLOP and state.board == ("QH", "JH", "TH")
    for seat in (0, 1, None):
        assert "KH" not in str(RW.view(state, seat))  # burned face down


def test_burn_plus_skips_two() -> None:
    state = rig(heads_up({0: (upgraded(BURN),)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(act(act(state, 0, "play_card"), 0, "call"), 1, "check")
    assert state.board == ("JH", "TH", "9H")


def test_burn_and_xray_wait_for_a_card_to_come() -> None:
    state = rig(heads_up({1: (BURN, XRAY)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(act(state, 0, "call"), 1, "check")
    for _ in range(2):  # flop and turn: check, check
        state = act(act(state, 1, "check"), 0, "check")
    assert state.street is Street.RIVER and state.to_act == 1
    assert RW.playable_indices(state, 1) == ()  # no board card comes after the river


# --------------------------------------------------------------------------------------- Raio-X
def test_xray_shows_the_next_card_to_its_owner_only() -> None:
    state = rig(heads_up({0: (XRAY,)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(state, 0, "play_card")
    assert RW.view(state, 0)["you"]["xray"] == [{"card": "KH", "coming": True}]
    for seat in (1, None):
        assert "KH" not in str(RW.view(state, seat))
    state = act(act(state, 0, "call"), 1, "check")
    assert RW.view(state, 0)["you"]["xray"] == [{"card": "KH", "coming": False}]  # on the board
    assert act(state, 1, "fold").players[0].xray == ()  # cleared with the hand


def test_xray_plus_sees_two() -> None:
    state = rig(heads_up({0: (upgraded(XRAY),)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(state, 0, "play_card")
    assert RW.view(state, 0)["you"]["xray"] == [
        {"card": "KH", "coming": True},
        {"card": "QH", "coming": True},
    ]


def test_xray_then_burn_marks_the_seen_card_gone() -> None:
    state = rig(heads_up({0: (XRAY, BURN)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H")
    state = act(act(state, 0, "play_card"), 0, "play_card")
    assert RW.view(state, 0)["you"]["xray"] == [{"card": "KH", "coming": False}]
    state = act(act(state, 0, "call"), 1, "check")
    assert "KH" not in state.board


def test_one_of_each_type_per_seat_and_hand() -> None:
    state = rig(
        heads_up({0: (BURN, upgraded(BURN))}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H"
    )
    state = act(state, 0, "play_card")
    assert RW.playable_indices(state, 0) == ()


def test_the_wave_cards_are_not_playable_on_the_rooms_catalog() -> None:
    from tests.unit.engine.poker_helpers import R

    state = table([1000, 1000], button=0, chaos={0: (SWAP, BURN, XRAY)}, events_mode=ON)
    assert R.playable_indices(state, 0) == ()


@pytest.mark.parametrize("card", [SWAP, upgraded(SWAP), BURN, upgraded(BURN), XRAY, upgraded(XRAY)])
def test_chips_are_conserved_with_the_three(card: str) -> None:
    state = rig(heads_up({0: (card,)}), {0: "2C 7D", 1: "AS AD"}, "KH QH JH TH 9H 8H 7H 6H")
    total = chips(state)
    needs = RW.card_needs(state, 0, 0)
    state = act(state, 0, "play_card", card=needs["hole"][0] if "hole" in needs else "")
    state = check_down(state)
    assert state.hand_no == 2 and chips(state) == total
