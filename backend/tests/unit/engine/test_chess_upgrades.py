"""The upgrades of the chess cards the rooms play (wave 1 spec §6.1)."""

from __future__ import annotations

import hashlib
from dataclasses import replace

from app.engine.catalog import CATALOG
from app.engine.chess.board import square
from app.engine.chess.events import (
    FOG,
    ICE,
    LAVA,
    _near_fight,
)
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, HandRule
from app.engine.core.rng import Rng
from app.engine.events.catalog import ActiveEvent, upgraded
from app.engine.events.modes import EventsMode
from app.engine.events.scheduler import announce_played
from tests.unit.engine.test_chess_events import MIDGAME, at

RW = ChessRules(CATALOG)
WHITE_HALF = range(32, 48)  # ranks 4 and 3
BLACK_HALF = range(16, 32)  # ranks 6 and 5


def friends() -> ChessState:
    config = ChessConfig(
        white=0, events_mode=EventsMode.RANDOM, hand=HandRule.DEAL, hand_seats=(0, 1)
    )
    state = RW.setup(config, bytes(16))
    return replace(state, scheduler=replace(state.scheduler, pool=()))  # nothing drawn


def holding(white: str, black: str = FOG) -> ChessState:
    return replace(friends(), hands=((white,), (black,)))


def mv(state: ChessState, text: str) -> ChessState:
    seat = RW.seat_to_move(state)
    action = Action("move", seat, square(text[:2]), square(text[2:4]), text[4:])
    return RW.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text)
    return state


def played(card: str) -> ChessState:
    """White plays ``card`` from its hand at the start; it lands at the next boundary."""
    return play(RW.apply(holding(card), Action("play_card", 0, index=0)).state, "g1f3 g8f6")


def upgraded_announcement(card_id: str, state: ChessState) -> ActiveEvent:
    scheduler, _ = announce_played(
        state.scheduler,
        CATALOG.get(card_id),
        0,
        Rng.from_seed(bytes(16), "events"),
        Rng.from_seed(bytes(16), "secret"),
        state,
        upgraded=True,
    )
    return scheduler.pending[-1]


def halves(names: list[str]) -> tuple[int, int]:
    squares = [square(name) for name in names]
    return sum(sq in WHITE_HALF for sq in squares), sum(sq in BLACK_HALF for sq in squares)


# ----------------------------------------------------------------------------- the terrain
def test_lava_plus_opens_six_squares_three_per_half() -> None:
    event = upgraded_announcement(LAVA, at(MIDGAME))
    assert event.upgraded and len(set(event.params["squares"])) == 6
    assert halves(event.params["squares"]) == (3, 3)
    state = played(upgraded(LAVA))
    assert [e.card_id for e in state.scheduler.active] == [LAVA]
    assert len(state.pos.lava) == 6


def test_ice_plus_opens_six_squares() -> None:
    event = upgraded_announcement(ICE, at(MIDGAME))
    assert len(set(event.params["squares"])) == 6
    assert halves(event.params["squares"]) == (3, 3)
    assert len(played(upgraded(ICE)).pos.ice) == 6


def test_near_fight_default_draws_as_before() -> None:
    """With two squares per half, the terrain falls exactly where it did before the upgrades
    (recorded on main before this change: 50 seeds, two positions)."""
    states = [at(MIDGAME), at("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1")]
    drawn = [
        tuple(_near_fight(Rng.from_seed(n.to_bytes(16, "big"), "events"), s)["squares"])
        for n in range(50)
        for s in states
    ]
    digest = hashlib.sha256(repr(drawn).encode()).hexdigest()
    assert digest == "a9c47326c4e3d41db12a663536eabb9df91b297151055de9db4311ab57527d43"


# --------------------------------------------------------------------------- the durations
def test_fog_plus_lasts_two_turns() -> None:
    assert CATALOG.get(FOG).duration_for(True) == 2
    state = played(upgraded(FOG))
    assert state.fog == (1,)
    state = play(state, "b1c3 b8c6")
    assert state.fog == (1,)  # the second turn
    state = play(state, "e2e4 e7e5")
    assert state.fog == ()
