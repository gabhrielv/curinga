"""The first wave's chess cards (wave 1 spec §6.2), played on ``WAVE1_CATALOG``."""

from __future__ import annotations

from dataclasses import replace

from app.engine.catalog import CATALOG, WAVE1_CATALOG
from app.engine.chess.board import Position, square
from app.engine.chess.events import CORONATION, ICE, LAVA, WALL, _wall_on
from app.engine.chess.movegen import in_check, legal_moves
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, HandRule
from app.engine.core.rng import Rng
from app.engine.events.catalog import ActiveEvent, upgraded
from app.engine.events.modes import EventsMode
from tests.unit.engine.chess_helpers import position, targets
from tests.unit.engine.test_chess_events import MIDGAME, at

RW = ChessRules(WAVE1_CATALOG)
WHITE_HALF = range(32, 48)
BLACK_HALF = range(16, 32)


def walled(fen: str, walls: str) -> Position:
    return replace(position(fen), walls=frozenset(square(s) for s in walls.split()))


def promoting(fen: str, rows: tuple[int, int]) -> Position:
    return replace(position(fen), promo_rows=rows)


def friends() -> ChessState:
    config = ChessConfig(
        white=0, events_mode=EventsMode.RANDOM, hand=HandRule.DEAL, hand_seats=(0, 1)
    )
    state = RW.setup(config, bytes(16))
    return replace(state, scheduler=replace(state.scheduler, pool=()))


def mv(state: ChessState, text: str) -> ChessState:
    seat = RW.seat_to_move(state)
    action = Action("move", seat, square(text[:2]), square(text[2:4]), text[4:])
    return RW.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text)
    return state


# ---------------------------------------------------------------------------------- Muralha
def test_a_wall_stops_a_rook_and_a_bishop() -> None:
    pos = walled("4k3/8/8/8/8/8/8/R1B1K3 w - - 0 1", "a4 e3")
    assert set(targets(pos, "a1")) == {"a2", "a3", "b1"}
    assert set(targets(pos, "c1")) == {"d2", "b2", "a3"}


def test_a_knight_jumps_a_wall_but_never_lands_on_it() -> None:
    pos = walled("4k3/8/8/8/8/8/8/1N2K3 w - - 0 1", "b2 c2 b3 a3")
    assert set(targets(pos, "b1")) == {"c3", "d2"}


def test_a_pawn_cannot_step_or_double_step_through_a_wall() -> None:
    assert targets(walled("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e3"), "e2") == {}
    assert set(targets(walled("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e4"), "e2")) == {"e3"}


def test_a_king_never_steps_onto_a_wall_nor_castles_through_one() -> None:
    pos = walled("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "f1 d2")
    assert set(targets(pos, "e1")) == {"d1", "e2", "f2"}


def test_a_wall_blocks_a_check() -> None:
    assert in_check(position("4r2k/8/8/8/8/8/8/4K3 w - - 0 1"))
    pos = walled("4r2k/8/8/8/8/8/8/4K3 w - - 0 1", "e4")
    assert not in_check(pos)
    assert "e2" in targets(pos, "e1")  # the file behind the wall is safe


def test_a_wall_never_leaves_the_side_to_move_without_a_move() -> None:
    state = at("k7/8/8/8/8/2b5/2r5/K7 w - - 0 1")
    assert [m.to for m in legal_moves(state.pos)] == [square("b1")]
    event = ActiveEvent(WALL, {"squares": ["b1", "e4"]}, None, 3)
    state = _wall_on(state, event)
    assert state.pos.walls == frozenset({square("e4")})
    assert legal_moves(state.pos)


def test_a_wall_only_rises_on_an_empty_square() -> None:
    state = at(MIDGAME)
    occupied = next(sq for sq in WHITE_HALF if state.pos.board[sq])
    from app.engine.chess.board import square_name

    event = ActiveEvent(WALL, {"squares": [square_name(occupied), "a6"]}, None, 3)
    assert _wall_on(state, event).pos.walls == frozenset({square("a6")})


def test_wall_squares_near_the_fight_and_wall_plus_raises_three() -> None:
    card = WAVE1_CATALOG.get(WALL)
    assert (card.rarity.value, card.duration) == ("common", 3)
    state = at(MIDGAME)
    for seed in range(20):
        rng = Rng.from_seed(seed.to_bytes(16, "big"), "events")
        base = [square(s) for s in card.resolve_on(rng, state)["squares"]]  # type: ignore[misc]
        assert (
            sum(sq in WHITE_HALF for sq in base) == 1 and sum(sq in BLACK_HALF for sq in base) == 1
        )
        rng = Rng.from_seed(seed.to_bytes(16, "big"), "events")
        assert card.upgrade is not None and card.upgrade.resolve_on is not None
        plus = [square(s) for s in card.upgrade.resolve_on(rng, state)["squares"]]
        assert (
            sum(sq in WHITE_HALF for sq in plus) == 2 and sum(sq in BLACK_HALF for sq in plus) == 1
        )


def test_wall_lava_and_ice_are_incompatible() -> None:
    assert WAVE1_CATALOG.get(WALL).incompatible_with == {LAVA, ICE}
    assert WAVE1_CATALOG.get(LAVA).incompatible_with == {ICE, WALL}
    assert WAVE1_CATALOG.get(ICE).incompatible_with == {LAVA, WALL}
    assert CATALOG.get(LAVA).incompatible_with == {ICE}  # the rooms' catalog has no Muralha


def test_a_card_waits_while_a_wall_stands_and_the_walls_show_in_the_view() -> None:
    state = replace(friends(), hands=(("chess.fog",), ("chess.fog",)))
    wall = ActiveEvent(WALL, {"squares": ["a4", "h5"]}, None, 3)
    state = _wall_on(state, wall)
    state = replace(state, scheduler=replace(state.scheduler, active=(wall,)))
    assert RW.playable_indices(state, 0) == ()
    terrain = RW.view(state, 0)["terrain"]
    assert terrain["walls"] == ["h5", "a4"] or terrain["walls"] == ["a4", "h5"]
    assert terrain["promotion_ranks"] == {"white": 8, "black": 1}
    plain = replace(state, pos=replace(state.pos, walls=frozenset()))
    assert position_key(state.pos, state.scheduler) != position_key(plain.pos, state.scheduler)


def test_a_played_wall_is_announced_in_the_view() -> None:
    state = replace(friends(), hands=((WALL,), ("chess.fog",)))
    state = RW.apply(state, Action("play_card", 0, index=0)).state
    announced = RW.view(state, 1)["terrain"]["announced"]
    assert len(announced["wall"]) == 2
    state = play(state, "g1f3 g8f6")
    # the announced squares still empty when it lands (a knight may have stepped on one)
    empty = {square(name) for name in announced["wall"] if not state.pos.board[square(name)]}
    assert state.pos.walls == empty


# --------------------------------------------------------------------------------- Coroação
def test_coronation_promotes_on_the_sixth_rank() -> None:
    pos = promoting("4k3/8/8/4P3/8/8/8/4K3 w - - 0 1", (2, 5))
    assert {"e6q", "e6r", "e6b", "e6n"} <= set(targets(pos, "e5"))
    assert "e6" not in targets(pos, "e5")


def test_coronation_promotes_black_on_the_third() -> None:
    pos = promoting("4k3/8/8/8/3p4/8/8/4K3 b - - 0 1", (2, 5))
    assert {"d3q", "d3n"} <= set(targets(pos, "d4"))


def test_coronation_plus_promotes_on_the_fifth() -> None:
    pos = promoting("4k3/8/8/8/4P3/8/8/4K3 w - - 0 1", (3, 4))
    assert {"e5q", "e5n"} <= set(targets(pos, "e4"))
    black = promoting("4k3/8/8/3p4/8/8/8/4K3 b - - 0 1", (3, 4))
    assert "d4q" in targets(black, "d5")


def test_promotion_rows_go_back_on_expiry() -> None:
    card = WAVE1_CATALOG.get(CORONATION)
    assert (card.rarity.value, card.duration) == ("rare", 3)
    state = replace(friends(), hands=((upgraded(CORONATION),), ("chess.fog",)))
    state = RW.apply(state, Action("play_card", 0, index=0)).state
    state = play(state, "g1f3 g8f6")
    assert state.pos.promo_rows == (3, 4)
    assert RW.view(state, 0)["terrain"]["promotion_ranks"] == {"white": 5, "black": 4}
    state = play(state, "b1c3 b8c6 e2e3 e7e6")
    assert state.pos.promo_rows == (3, 4)  # three turns
    state = play(state, "d2d3 d7d6")
    assert state.pos.promo_rows == (0, 7)
