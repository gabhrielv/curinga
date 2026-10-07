"""The four poker chaos cards, chaos cards played during a hand, and the draft window."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.catalog import CATALOG
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent
from app.engine.events.modes import EventsMode
from app.engine.poker.events import DOUBLE_BLINDS, INVERTED_HAND, SPY_CARD, WILD_CARD
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState
from tests.unit.engine.poker_helpers import R, act, rig, table


def announce(state: PokerState, *events: ActiveEvent) -> PokerState:
    """Queue events as if announced: they activate when the next hand starts."""
    return replace(state, scheduler=replace(state.scheduler, pending=events))


def next_hand(state: PokerState) -> PokerState:
    """Everyone folds to the last seat, so the next hand starts."""
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        state = act(state, state.to_act, "fold")  # type: ignore[arg-type]
    return state


def event(card_id: str, owner: int | None = None, **values: int) -> ActiveEvent:
    card = CATALOG.get(card_id)
    params = {k: v for k, v in values.items() if k.endswith("_roll")}
    secret = {k: v for k, v in values.items() if not k.endswith("_roll")}
    return ActiveEvent(card_id, params, owner, card.duration, secret)


def test_the_four_cards_match_the_spec() -> None:
    cards = {c.id: c for c in CATALOG.for_game("poker")}
    assert set(cards) == {WILD_CARD, INVERTED_HAND, SPY_CARD, DOUBLE_BLINDS}
    assert {c.trigger.kind for c in cards.values()} == {"random"}
    assert [(cards[i].rarity.value, cards[i].duration) for i in sorted(cards)] == [
        ("common", 3),  # double_blinds
        ("rare", 1),  # inverted_hand
        ("common", 1),  # spy_card
        ("rare", 1),  # wild_card
    ]
    assert cards[WILD_CARD].incompatible_with == {INVERTED_HAND}


def test_double_blinds_doubles_the_level_for_three_hands() -> None:
    s = next_hand(announce(table([1000, 1000, 1000], button=0), event(DOUBLE_BLINDS)))
    assert s.blinds == (20, 40) and R.view(s, 0)["blinds"]["doubled"] is True
    s = next_hand(next_hand(s))
    assert s.hand_no == 4 and s.blinds == (20, 40)
    s = next_hand(s)
    assert s.blinds == (10, 20) and R.view(s, 0)["blinds"]["doubled"] is False


def test_the_wild_position_stays_secret_until_that_card_is_dealt() -> None:
    s = next_hand(announce(table([1000, 1000], button=0), event(WILD_CARD, index=3)))
    assert s.wild_index == 3
    s = rig(s, {0: "AS AD", 1: "7C 2H"}, board="AH AC KD 9S 4H")
    for seat in (0, 1, None):
        assert R.view(s, seat)["wild_index"] is None
    assert R.replay_view(s)["wild_index"] == 3
    s = act(s, s.to_act, "call")  # type: ignore[arg-type]
    s = act(s, s.to_act, "check")  # type: ignore[arg-type]
    assert len(s.board) == 3 and R.view(s, 0)["wild_index"] is None  # the flop: positions 0-2
    s = act(s, s.to_act, "check")  # type: ignore[arg-type]
    s = act(s, s.to_act, "check")  # type: ignore[arg-type]
    view = R.view(s, 0)
    assert (
        len(s.board) == 4
        and view["wild_index"] == 3
        and view["you"]["hand_rank"] == "five_of_a_kind"
    )


def test_five_of_a_kind_wins_the_showdown_and_last_hand_marks_the_wild_card() -> None:
    s = next_hand(announce(table([1000, 1000], button=0), event(WILD_CARD, index=4)))
    s = rig(s, {0: "AS AD", 1: "KS QS"}, board="AH AC JS TS 2D")
    s = act(s, s.to_act, "all_in")  # type: ignore[arg-type]
    s = act(s, s.to_act, "call")  # type: ignore[arg-type]
    last = s.last_hand
    assert last is not None and last.wild_index == 4
    ranks = {h.seat: h.category for h in last.shown}
    assert ranks == {0: "five_of_a_kind", 1: "straight_flush"}
    assert last.pots[0].winners == (0,)


def test_a_wild_card_never_dealt_is_never_revealed() -> None:
    s = next_hand(announce(table([1000, 1000, 1000], button=0), event(WILD_CARD, index=4)))
    s = next_hand(s)  # everyone folds before the river
    assert s.last_hand is not None and s.last_hand.wild_index is None


def test_an_inverted_hand_gives_every_pot_to_the_weakest_hand() -> None:
    s = next_hand(announce(table([100, 200, 300], button=0), event(INVERTED_HAND)))
    assert s.inverted and R.view(s, None)["inverted"] is True
    s = rig(s, {0: "AS AH", 1: "7C 2D", 2: "KS KH"}, board="9C 8D 4S 3H JS")
    for _ in range(3):
        s = act(s, s.to_act, "all_in" if "all_in" in R.legal_actions(s, s.to_act) else "call")  # type: ignore[arg-type]
    last = s.last_hand
    assert last is not None and last.inverted
    assert [p.winners for p in last.pots] == [(1,), (1,)]  # 7-high takes the main and side pot


def test_an_inverted_hand_won_by_folds_pays_the_last_seat_as_usual() -> None:
    s = next_hand(announce(table([1000, 1000, 1000], button=0), event(INVERTED_HAND)))
    before = s
    s = next_hand(s)
    assert s.last_hand is not None and s.last_hand.pots[0].winners == (before.bb_seat,)


def test_the_spy_sees_one_card_and_everyone_sees_who_spied_whom() -> None:
    s = next_hand(
        announce(
            table([1000, 1000, 1000], button=0), event(SPY_CARD, spy_roll=0, target_roll=1, card=1)
        )
    )
    assert s.spy is not None and (s.spy.spy, s.spy.target) == (0, 2)
    target_card = s.players[2].hole[1]
    assert R.view(s, 0)["you"]["spied"] == {"seat": 2, "card": target_card}
    for seat in (1, 2, None):
        view = R.view(s, seat)
        assert view["spy"] == {"spy": 0, "target": 2}
        if view["you"] is not None:
            assert view["you"]["spied"] is None
    assert R.replay_view(s)["spy"] == {"spy": 0, "target": 2, "card": 1}
    assert next_hand(s).spy is None  # one hand only


def test_a_played_spy_card_makes_its_owner_the_spy() -> None:
    s = next_hand(
        announce(
            table([1000, 1000, 1000], button=0),
            event(SPY_CARD, owner=1, spy_roll=0, target_roll=0, card=0),
        )
    )
    assert s.spy is not None and (s.spy.spy, s.spy.target) == (1, 0)


def with_hand(state: PokerState, seat: int, *cards: str) -> PokerState:
    players = list(state.players)
    players[seat] = replace(players[seat], chaos_hand=cards)
    return replace(state, players=tuple(players))


def test_a_chaos_card_can_be_played_any_time_in_the_hand_without_taking_a_turn() -> None:
    s = with_hand(
        table([1000, 1000, 1000], button=0, events_mode=EventsMode.RANDOM), 2, DOUBLE_BLINDS
    )
    assert s.to_act == 0 and "play_card" in R.legal_actions(s, 2)
    played = R.apply(s, Action("play_card", 2, index=0)).state
    assert played.to_act == 0 and played.players[2].chaos_hand == ()
    assert [(e.card_id, e.owner) for e in played.scheduler.pending] == [(DOUBLE_BLINDS, 2)]
    assert next_hand(played).blinds == (20, 40)


def test_folded_players_still_play_cards_but_eliminated_ones_do_not() -> None:
    s = with_hand(table([1000, 1000, 1000], button=0, events_mode=EventsMode.RANDOM), 0, SPY_CARD)
    s = act(s, 0, "fold")
    assert "play_card" in R.legal_actions(s, 0)
    gone = with_hand(
        table([1000, 0, 1000, 1000], button=0, events_mode=EventsMode.RANDOM), 1, SPY_CARD
    )
    assert R.playable_indices(gone, 1) == ()


def test_no_card_is_played_in_the_last_hand_or_with_events_off() -> None:
    last = with_hand(
        table([1000, 1000], button=0, events_mode=EventsMode.RANDOM, hand_limit=1), 0, SPY_CARD
    )
    off = with_hand(table([1000, 1000], button=0), 0, SPY_CARD)
    for s in (last, off):
        assert R.playable_indices(s, 0) == ()
        with pytest.raises(EngineError) as exc:
            R.apply(s, Action("play_card", 0, index=0))
        assert exc.value.code == "CARD_NOT_PLAYABLE"


@pytest.mark.parametrize(("limit", "low", "high"), [(30, 11, 20), (50, 17, 33), (0, 10, 20)])
def test_the_draft_stake_appears_in_the_middle_of_the_match(
    limit: int, low: int, high: int
) -> None:
    config = PokerConfig(seats=3, hand_limit=limit, events_mode=EventsMode.DRAFT)
    turns = {R.setup(config, n.to_bytes(16, "big")).draft.turn for n in range(300)}
    assert min(turns) == low and max(turns) == high


def test_the_draft_stake_is_revealed_when_its_hand_starts() -> None:
    config = PokerConfig(seats=2, hand_limit=30, events_mode=EventsMode.DRAFT)
    s = R.setup(config, bytes(16))
    turn = s.draft.turn
    while s.hand_no < turn:
        assert s.draft.stake is None
        s = next_hand(s)
    assert s.draft.stake is not None and CATALOG.get(s.draft.stake).game == "poker"


def test_chosen_events_must_be_poker_cards() -> None:
    with pytest.raises(ValueError):
        R.setup(
            PokerConfig(
                seats=2, events_mode=EventsMode.CHOSEN, chosen_events=("blackjack.cursed_card",)
            ),
            bytes(16),
        )
