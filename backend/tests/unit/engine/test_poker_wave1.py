"""The first wave's poker cards (wave 1 spec §5.2), played on ``WAVE1_CATALOG``."""

from __future__ import annotations

import pytest

from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import BURN, GAG, INVERTED_HAND, SAFETY_NET, STEP_UP, SWAP, XRAY
from app.engine.poker.hands import Category, showdown_key, stepped_key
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


# ------------------------------------------------------------------------------------- Mordaça
def test_gag_stops_every_raise_this_street() -> None:
    state = heads_up({0: (GAG,)})
    assert "raise" in RW.legal_actions(state, 0)
    state = act(state, 0, "play_card")
    assert set(RW.legal_actions(state, 0)) == {"fold", "call"}  # the owner included
    state = act(state, 0, "call")
    assert set(RW.legal_actions(state, 1)) == {"fold", "check"}
    state = act(state, 1, "check")
    assert state.street is Street.FLOP and "raise" in RW.legal_actions(state, 1)


def test_gag_plus_holds_the_whole_hand() -> None:
    state = act(act(act(heads_up({0: (upgraded(GAG),)}), 0, "play_card"), 0, "call"), 1, "check")
    for _ in range(3):  # flop, turn, river: nobody may raise
        assert state.to_act == 1 and "raise" not in RW.legal_actions(state, 1)
        state = act(state, 1, "check")
        assert "raise" not in RW.legal_actions(state, 0) and "all_in" not in RW.legal_actions(
            state, 0
        )
        state = act(state, 0, "check")
    assert state.hand_no == 2 and state.gag == ""


def test_gag_still_allows_a_short_all_in_call() -> None:
    state = table([200, 1000], button=1, chaos={0: (GAG,)}, rules=RW, events_mode=ON)
    state = act(state, 1, "raise", amount=600)  # the button opens; seat 0 has 180 behind its 20
    state = act(state, 0, "play_card")
    assert set(RW.legal_actions(state, 0)) == {"fold", "call"}
    state = act(state, 0, "call")  # all of its 200: the board runs out at once
    assert state.last_hand is not None
    assert sum(p.amount for p in state.last_hand.pots) == 400  # the uncalled 400 came back
    assert chips(state) == 1200


# ---------------------------------------------------------------------------------------- Rede
def showdown(
    chaos: dict[int, tuple[str, ...]], holes: dict[int, str], board: str, bet: int = 400
) -> PokerState:
    """Heads-up: seat 0 plays its cards, raises to ``bet``, seat 1 calls; both check down."""
    state = rig(heads_up(chaos), holes, board)
    for _ in chaos.get(0, ()):
        state = act(state, 0, "play_card")
    state = act(act(state, 0, "raise", amount=bet), 1, "call")
    state = check_down(state)
    assert state.hand_no == 2 and state.last_hand is not None
    return state


LOSES = {0: "2C 7D", 1: "AS AD"}  # seat 0 loses to aces on a dry board
BOARD = "KH 9S 4D 3C JH"


def test_safety_net_returns_half_on_a_lost_showdown() -> None:
    state = showdown({0: (SAFETY_NET,)}, LOSES, BOARD)
    assert state.last_hand is not None
    assert state.last_hand.deltas == (-200, 200)  # invested 400: half comes back, before the split
    assert sum(p.amount for p in state.last_hand.pots) == 600
    assert chips(state) == 2000


def test_safety_net_plus_returns_three_quarters() -> None:
    state = showdown({0: (upgraded(SAFETY_NET),)}, LOSES, BOARD)
    assert state.last_hand is not None and state.last_hand.deltas == (-100, 100)


def test_safety_net_does_nothing_on_a_win_a_split_or_a_fold() -> None:
    won = showdown({0: (SAFETY_NET,)}, {0: "AS AD", 1: "2C 7D"}, BOARD)
    assert won.last_hand is not None and won.last_hand.deltas == (400, -400)
    split = showdown({0: (SAFETY_NET,)}, {0: "2C 3D", 1: "2H 3S"}, "AH AS AD KC KH")
    assert split.last_hand is not None and split.last_hand.deltas == (0, 0)
    folded = rig(heads_up({0: (SAFETY_NET,)}), LOSES, BOARD)
    folded = act(act(act(folded, 0, "play_card"), 0, "raise", amount=400), 1, "raise", amount=1000)
    folded = act(folded, 0, "fold")
    assert folded.last_hand is not None and folded.last_hand.deltas == (-400, 400)


def test_safety_net_with_side_pots_and_three_seats() -> None:
    """A (net) all in for 1000 with the worst hand, B all in for 300 with the best, C for 1000.
    A gets 500 back; the rest is split again as if A had put in 500."""
    state = table([1000, 300, 1000], button=2, chaos={0: (SAFETY_NET,)}, rules=RW, events_mode=ON)
    state = rig(state, {0: "2C 7D", 1: "AS AD", 2: "KS KD"}, "QH 9S 4D 3C JH")
    total = chips(state)
    assert state.to_act == 2  # button 2 opens, small blind 0, big blind 1
    state = act(state, 2, "call")
    state = act(act(state, 0, "play_card"), 0, "all_in")  # A: all of its 1000
    state = act(state, 1, "call")  # B: all of its 300
    state = act(state, 2, "call")  # C: all of its 1000; the board runs out
    assert state.last_hand is not None and chips(state) == total
    assert state.last_hand.deltas == (-500, 600, -100)


# -------------------------------------------------------------------------------------- Degrau
def test_stepped_keys_rank_above_and_below_the_real_ones() -> None:
    pair = (int(Category.PAIR), 14, 13, 12, 11)
    two_pair = (int(Category.TWO_PAIR), 3, 2, 14)
    assert stepped_key(pair, upgraded=False) == (int(Category.TWO_PAIR), 0, 14, 13, 12, 11)
    assert stepped_key(pair, upgraded=True) == (int(Category.TWO_PAIR), 2, 14, 13, 12, 11)
    assert showdown_key(two_pair) == (int(Category.TWO_PAIR), 1, 3, 2, 14)
    assert (
        stepped_key(pair, upgraded=False)
        < showdown_key(two_pair)
        < stepped_key(pair, upgraded=True)
    )
    assert stepped_key(pair, upgraded=False) > showdown_key((int(Category.PAIR), 14, 14, 13, 12))
    five = (int(Category.FIVE_OF_A_KIND), 14)
    assert stepped_key(five, upgraded=False) == showdown_key(five)  # nothing above it


def test_step_up_pair_beats_a_real_pair_and_loses_to_real_two_pair() -> None:
    beats = showdown({0: (STEP_UP,)}, {0: "2C 2D", 1: "AS AD"}, "KH 9S 4D 3C JH")
    assert beats.last_hand is not None and beats.last_hand.deltas == (400, -400)
    shown = {s.seat: s for s in beats.last_hand.shown}
    assert shown[0].category == Category.PAIR.label and shown[0].stepped
    assert not shown[1].stepped
    loses = showdown({0: (STEP_UP,)}, {0: "2C 2D", 1: "KS 9D"}, "KH 9S 4D 3C JH")
    assert loses.last_hand is not None and loses.last_hand.deltas == (-400, 400)


def test_step_up_plus_beats_real_two_pair() -> None:
    state = showdown({0: (upgraded(STEP_UP),)}, {0: "2C 2D", 1: "KS 9D"}, "KH 9S 4D 3C JH")
    assert state.last_hand is not None and state.last_hand.deltas == (400, -400)


def test_step_up_under_the_inverted_hand_makes_it_worse() -> None:
    holes = {0: "2C 2D", 1: "AS AD"}
    plain = showdown({0: (INVERTED_HAND,)}, holes, "KH 9S 4D 3C JH")
    assert plain.last_hand is not None and plain.last_hand.deltas == (400, -400)  # the lower pair
    stepped = showdown({0: (INVERTED_HAND, STEP_UP)}, holes, "KH 9S 4D 3C JH")
    assert stepped.last_hand is not None and stepped.last_hand.deltas == (-400, 400)


@pytest.mark.parametrize(
    "card", [GAG, upgraded(GAG), SAFETY_NET, upgraded(SAFETY_NET), STEP_UP, upgraded(STEP_UP)]
)
def test_chips_are_conserved_with_the_last_three(card: str) -> None:
    state = rig(heads_up({0: (card,)}), {0: "2C 7D", 1: "AS AD"}, BOARD)
    total = chips(state)
    state = act(act(state, 0, "play_card"), 0, "call")
    state = check_down(state)
    assert state.hand_no == 2 and chips(state) == total
