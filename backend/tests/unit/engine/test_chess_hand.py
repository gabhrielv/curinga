"""Chess plays the mockup's chaos (spec F3 §4.1, §4.2): Lava, Ice and Fog only, the mockup's card
hand instead of the Draft, a card only on a board without terrain or announcement, and Black's
card one boundary later."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.catalog import CATALOG
from app.engine.chess.events import (
    FOG,
    ICE,
    LATER_CHESS_CARDS,
    LAVA,
    METAMORPHOSIS,
    MUTATION,
    ROLE_SWAP,
)
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, HandRule
from app.engine.core.types import EngineError
from app.engine.events.modes import EventsMode
from tests.unit.engine.test_chess_events import announce, mv, play

R = ChessRules()
CARDS = {LAVA, ICE, FOG}


def friends(seed: bytes = bytes(16), **config: object) -> ChessState:
    return R.setup(
        ChessConfig(
            white=0,
            events_mode=EventsMode.RANDOM,
            hand=HandRule.DEAL,
            hand_seats=(0, 1),
            **config,  # type: ignore[arg-type]
        ),
        seed,
    )


def quiet(state: ChessState) -> ChessState:
    """No random announcement in the way: the chaos clock stays in its grace."""
    return replace(state, scheduler=replace(state.scheduler, pool=()))


def test_chess_plays_only_lava_ice_and_fog() -> None:
    cards = {c.id: c for c in CATALOG.for_game("chess")}
    assert set(cards) == CARDS
    assert cards[LAVA].incompatible_with == {ICE}
    assert {c.id for c in LATER_CHESS_CARDS} == {ROLE_SWAP, MUTATION, METAMORPHOSIS}
    assert not any(CATALOG.has(c.id) for c in LATER_CHESS_CARDS)


def test_chess_has_no_draft_and_no_chosen_events() -> None:
    for mode in (EventsMode.DRAFT, EventsMode.CHOSEN):
        with pytest.raises(ValueError, match="on or off"):
            ChessConfig(events_mode=mode)
    state = friends()
    assert "draft" not in R.view(state, 0)


def test_two_people_each_start_with_one_card() -> None:
    hands = {friends(bytes([n]) * 16).hands for n in range(20)}
    assert all(len(a) == 1 and len(b) == 1 and {*a, *b} <= CARDS for a, b in hands)
    assert len({h[0][0] for h in hands}) > 1  # drawn from the seed


def test_a_card_more_every_fifteen_full_moves_and_two_at_most() -> None:
    state = quiet(friends())
    state = replace(state, scheduler=replace(state.scheduler, turn=14))
    state = play(state, "g1f3 g8f6")  # the 15th boundary
    assert [len(h) for h in state.hands] == [2, 2]
    view = R.view(state, 1)
    assert view["hand"] == {"rule": "deal", "next_deal": 30}
    assert view["seats"][0]["chaos_hand_size"] == 2 and view["seats"][0]["chaos_hand"] is None
    state = replace(state, scheduler=replace(state.scheduler, turn=29))
    state = play(state, "f3g1 f6g8")  # the 30th: a third card is lost
    assert [len(h) for h in state.hands] == [2, 2]


def test_a_person_facing_the_ai_starts_with_one_ice_card_and_no_more() -> None:
    state = R.setup(
        ChessConfig(white=0, events_mode=EventsMode.RANDOM, hand=HandRule.ICE, hand_seats=(0,)),
        bytes(16),
    )
    assert state.hands == ((ICE,), ())
    state = quiet(state)
    state = replace(state, scheduler=replace(state.scheduler, turn=14))
    state = play(state, "g1f3 g8f6")
    assert state.hands == ((ICE,), ())
    assert R.view(state, 0)["hand"] == {"rule": "ice", "next_deal": None}


def test_no_cards_with_the_chaos_off() -> None:
    state = R.setup(ChessConfig(white=0, hand=HandRule.DEAL, hand_seats=(0, 1)), bytes(16))
    assert state.hands == ((), ())
    assert R.view(state, 0)["hand"] == {"rule": "none", "next_deal": None}


def _with_hands(state: ChessState, white: str, black: str) -> ChessState:
    return quiet(replace(state, hands=((white,), (black,))))


def test_a_card_plays_only_on_a_board_without_lava_ice_or_an_announcement() -> None:
    state = _with_hands(friends(), LAVA, FOG)
    assert R.playable_indices(state, 0) == (0,)
    assert R.playable_indices(announce(state, FOG), 0) == ()  # something is announced
    iced = replace(state, pos=replace(state.pos, ice=frozenset({36})))
    iced = replace(
        iced, scheduler=replace(iced.scheduler, active=announce(state, ICE).scheduler.pending)
    )
    assert R.playable_indices(iced, 0) == ()  # the Ice is live
    fogged = replace(
        state, scheduler=replace(state.scheduler, active=announce(state, FOG).scheduler.pending)
    )
    assert R.playable_indices(fogged, 0) == (0,)  # the Fog is no terrain
    with pytest.raises(EngineError, match="cannot be played"):
        R.apply(announce(state, FOG), Action("play_card", 0, index=0))


def test_white_s_card_lands_at_the_next_boundary() -> None:
    state = _with_hands(friends(), LAVA, FOG)
    state = R.apply(state, Action("play_card", 0, index=0)).state
    assert [e.card_id for e in state.scheduler.pending] == [LAVA]
    state = play(state, "g1f3 g8f6")  # black saw it coming; it opens now
    assert [e.card_id for e in state.scheduler.active] == [LAVA] and state.pos.lava


def test_black_s_card_waits_one_more_boundary() -> None:
    state = _with_hands(friends(), LAVA, FOG)
    state = mv(state, "g1f3")
    state = R.apply(state, Action("play_card", 1, index=0)).state
    state = mv(state, "g8f6")  # the boundary right after black's own move: it waits
    assert [e.card_id for e in state.scheduler.pending] == [FOG] and not state.fog
    view = R.view(state, 0)
    assert [e["id"] for e in view["events"]["pending"]] == [FOG]
    state = play(state, "b1c3 b8c6")  # white had its move to answer; now it lands
    assert state.fog == (0,)


def test_the_chaos_clock_draws_nothing_while_black_s_card_waits() -> None:
    state = _with_hands(friends(), LAVA, FOG)
    pool = R.setup(ChessConfig(events_mode=EventsMode.RANDOM), bytes(16)).scheduler.pool
    state = replace(state, scheduler=replace(state.scheduler, pool=pool, turn=10, quiet=40))
    state = mv(state, "g1f3")
    state = R.apply(state, Action("play_card", 1, index=0)).state
    state = mv(state, "g8f6")  # the clock would surely draw now, but black's card waits
    assert [e.card_id for e in state.scheduler.pending] == [FOG]


def test_hands_do_not_carry_into_the_rematch() -> None:
    state = _with_hands(friends(), LAVA, FOG)
    over = R.apply(state, Action("resign", 1)).state
    outcome = R.outcome(over)
    assert outcome is not None and "hands" not in outcome.data
