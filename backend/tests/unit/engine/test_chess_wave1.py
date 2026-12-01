"""The first wave's chess cards (wave 1 spec §6.2), played on ``WAVE1_CATALOG``."""

from __future__ import annotations

from dataclasses import replace

from app.engine.catalog import CATALOG, WAVE1_CATALOG
from app.engine.chess.board import Position, square
from app.engine.chess.events import (
    CORONATION,
    HASTE,
    ICE,
    LAVA,
    SHIELD,
    WALL,
    _wall_on,
)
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


def test_a_wall_stands_while_its_fall_would_check_the_side_that_just_moved() -> None:
    """Black moves behind a wall that shields its king from the rook; the wall's time runs out at
    that move's boundary. Falling then would leave black, not to move, in check (the golden rule):
    it stands until a boundary where its fall opens no line onto the king of the side that just
    moved, as the Lava waits."""
    wall = ActiveEvent(WALL, {"squares": ["d4"]}, None, 1)
    state = replace(friends(), pos=walled("8/p7/8/8/R6k/8/8/4K3 b - - 0 1", "d4"))
    state = replace(state, scheduler=replace(state.scheduler, active=(wall,)))
    state = mv(state, "a7a6")
    assert not state.scheduler.active  # its time ran out
    assert state.pos.walls == {square("d4")}
    assert not in_check(replace(state.pos, turn=1))  # black, who just moved, is not in check
    state = mv(state, "e1e2")  # white's king is not behind it: it falls
    assert state.pos.walls == frozenset()
    assert in_check(state.pos)  # black to move answers the rook, as any check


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


# ----------------------------------------------------------------------------------- Escudo
def shielded(fen: str, squares: str, **terrain: str) -> Position:
    pos = position(fen, **terrain)
    return replace(pos, shielded=frozenset(square(s) for s in squares.split()))


def with_event(
    state: ChessState, card_id: str, owner: int | None = None, upgraded: bool = False
) -> ChessState:
    """The event is active now (it activated at the last boundary), as the scheduler leaves it."""
    card = WAVE1_CATALOG.get(card_id)
    event = ActiveEvent(card_id, {}, owner, card.duration_for(upgraded), upgraded=upgraded)
    assert card.on_activate is not None
    state = card.on_activate(state, event)
    return replace(state, scheduler=replace(state.scheduler, active=(event,), pool=()))


def test_a_shielded_piece_cannot_be_captured() -> None:
    queen = shielded("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1", "d5")
    assert "d5" not in targets(queen, "d1") and "d4" in targets(queen, "d1")
    passant = replace(shielded("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "d5"))
    assert "d6" not in targets(passant, "e5")
    assert "d6" in targets(position("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"), "e5")
    # on the Ice a slide stops before a shielded piece instead of knocking it out
    iced = shielded("4k3/8/8/p7/8/8/8/R3K3 w - - 0 1", "a5", ice="a4")
    assert targets(iced, "a1")["a4"] == "a4"


def test_a_check_by_a_shielded_piece_must_be_met_another_way() -> None:
    plain = position("R3r2k/8/8/8/8/8/8/4K3 w - - 0 1")
    assert in_check(plain) and "e8" in targets(plain, "a8")
    pos = shielded("R3r2k/8/8/8/8/8/8/4K3 w - - 0 1", "e8")
    assert in_check(pos)  # a shielded piece still gives check
    assert "e8" not in targets(pos, "a8")  # capturing it is not legal
    assert set(targets(pos, "e1")) == {"d1", "d2", "f1", "f2"}  # the king flees


def test_drawn_shield_marks_the_next_piece_of_each_side() -> None:
    assert with_event(friends(), SHIELD).shield_next == (True, True)
    assert with_event(friends(), SHIELD, owner=0).shield_next == (True, False)


def test_the_shield_follows_the_piece_and_lasts_two_turns() -> None:
    state = with_event(friends(), SHIELD)
    state = play(state, "g1f3 g8f6")
    assert state.pos.shielded == {square("f3"), square("f6")}
    assert state.shield_next == (False, False)
    assert RW.view(state, 0)["marks"]["shielded"] == ["f6", "f3"]
    state = play(state, "f3e5")
    assert state.pos.shielded == {square("e5"), square("f6")}  # the mark moves with the knight
    state = mv(state, "f6e4")  # the second boundary: it expires
    assert state.pos.shielded == frozenset() and state.scheduler.active == ()


def test_shield_plus_lasts_three() -> None:
    assert WAVE1_CATALOG.get(SHIELD).duration_for(True) == 3
    state = with_event(friends(), SHIELD, owner=0, upgraded=True)
    state = play(state, "g1f3 g8f6 b1c3 b8c6")
    assert state.pos.shielded == {square("f3")}  # only the owner's piece
    state = play(state, "e2e3 e7e6")
    assert state.pos.shielded == frozenset()


# ------------------------------------------------------------------------------------ Pressa
def test_haste_moves_twice() -> None:
    card = WAVE1_CATALOG.get(HASTE)
    assert (card.rarity.value, card.duration) == ("legendary", 1)
    state = with_event(friends(), HASTE)
    assert state.haste == (True, True) and RW.view(state, 1)["haste"] == [True, True]
    state = mv(state, "e2e4")
    assert RW.seat_to_move(state) == 0 and state.pos.ep == -1
    assert RW.view(state, 0)["haste"] == [False, True]
    state = mv(state, "d2d4")
    assert RW.seat_to_move(state) == 1
    state = play(state, "e7e5 d7d5")  # black's haste too
    assert RW.seat_to_move(state) == 0 and len(state.history) == 4


def _second_moves(state: ChessState) -> set[str]:
    from app.engine.chess.board import square_name

    return {square_name(m.frm) + square_name(m.to) for m in RW.legal_moves(state, 0)}


def test_haste_second_move_never_captures_or_checks() -> None:
    state = with_event(at("4k3/8/8/p7/8/8/8/R3K3 w - - 0 1"), HASTE, owner=0)
    state = mv(state, "a1a2")
    seconds = _second_moves(state)
    assert "a2a5" not in seconds  # a capture
    assert "a2e2" not in seconds  # a check
    assert {"a2a3", "a2b2", "e1d1"} <= seconds
    you = RW.view(state, 0)["you"]
    assert {m["from"] + m["to"] for m in you["moves"]} == seconds


def test_haste_plus_second_move_may_capture() -> None:
    state = with_event(at("4k3/8/8/p7/8/8/8/R3K3 w - - 0 1"), HASTE, owner=0, upgraded=True)
    state = mv(state, "a1a2")
    seconds = _second_moves(state)
    assert "a2a5" in seconds and "a2e2" not in seconds


def test_a_checking_first_move_ends_the_haste() -> None:
    state = with_event(at("4k3/8/8/8/8/8/8/R3K3 w - - 0 1"), HASTE, owner=0)
    state = mv(state, "a1a8")
    assert RW.seat_to_move(state) == 1 and state.haste == (False, False)


def test_haste_with_no_second_move_passes_the_turn() -> None:
    state = with_event(at("8/8/8/p7/8/1b6/P1k5/K7 w - - 0 1"), HASTE, owner=0)
    state = mv(state, "a2a4")  # nothing quiet is left to play: the turn passes
    assert RW.seat_to_move(state) == 1 and state.phase.value == "playing"


def test_no_card_is_played_between_the_two_moves() -> None:
    state = replace(with_event(friends(), HASTE, owner=0), hands=(("chess.fog",), ()))
    assert RW.playable_indices(state, 0) == (0,)
    assert RW.playable_indices(mv(state, "e2e4"), 0) == ()


def test_one_boundary_per_full_move_with_haste() -> None:
    state = with_event(friends(), HASTE)
    turn = state.scheduler.turn
    state = play(state, "e2e4 d2d4")
    assert state.scheduler.turn == turn  # no boundary between white's two moves
    state = mv(state, "e7e5")
    assert state.scheduler.turn == turn  # black's first move keeps the turn too
    state = mv(state, "d7d5")
    assert state.scheduler.turn == turn + 1 and state.haste == (False, False)


def test_the_chaos_timers_count_a_haste_as_one_turn() -> None:
    from app.engine.chess import chaos

    state = with_event(friends(), HASTE, owner=0)
    before = chaos.plies(state)
    state = play(state, "e2e4 d2d4")
    assert chaos.plies(state) == before + 1 and len(state.history) == 2
