"""What the chaos can do to a board, card names aside (wave 1 spec §12): walls, promotion rows,
shields, the Amazon, and the burn that opens a turn."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.chess.board import (
    AMAZON_PROMOTIONS,
    STANDARD_PROMOTIONS,
    WHITE,
    WK,
    Position,
    from_fen,
    kind_of,
    square,
    square_name,
)
from app.engine.chess.movegen import (
    burn,
    exposed,
    gives_check,
    in_check,
    legal_moves,
    make,
    move_from_uci,
)
from tests.unit.engine.chess_helpers import KINGS_ONLY, position, targets


def walled(fen: str, walls: str) -> Position:
    return replace(position(fen), walls=frozenset(square(s) for s in walls.split()))


def promoting(fen: str, rows: tuple[int, int]) -> Position:
    return replace(position(fen), promo_rows=rows)


def shielded(fen: str, squares: str, **terrain: str) -> Position:
    pos = position(fen, **terrain)
    return replace(pos, shielded=frozenset(square(s) for s in squares.split()))


def names(squares: tuple[int, ...] | frozenset[int]) -> set[str]:
    return {square_name(sq) for sq in squares}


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


def test_a_piece_on_the_ice_stops_before_a_wall() -> None:
    """The slide needs a square to go to: without one the piece stays on the Ice, as at the edge
    of the board or before a piece of its own (F3 spec §4.5)."""

    def iced(fen: str, ice: str, wall: str) -> Position:
        return replace(position(fen, ice=ice), walls=frozenset({square(wall)}))

    rook = iced("4k3/8/8/8/8/8/8/R3K3 w - - 0 1", "a4", "a5")
    assert targets(rook, "a1")["a4"] == "a4" and "a5" not in targets(rook, "a1")
    assert targets(replace(rook, walls=frozenset()), "a1")["a4"] == "a5"
    knight = iced("4k3/8/8/8/8/8/8/4K1N1 w - - 0 1", "f3", "f4")
    assert targets(knight, "g1")["f3"] == "f3"
    king = iced("4k3/8/8/8/8/8/8/4K3 w - - 0 1", "e2", "e3")
    assert targets(king, "e1")["e2"] == "e2"
    # a pawn that stops before the last row does not promote
    pawn = iced("4k3/8/P7/8/8/8/8/4K3 w - - 0 1", "a7", "a8")
    assert targets(pawn, "a6") == {"a7": "a7"}


def test_the_ice_before_a_wall_may_be_the_kings_way_out_of_a_mate() -> None:
    iced = position("3Rk3/3P1P2/8/B1N5/8/8/8/3QKR2 b - - 0 1", ice="e7")
    assert in_check(iced) and not legal_moves(iced)  # the slide ends on e6, the knight's square
    stopped = replace(iced, walls=frozenset({square("e6")}))
    assert targets(stopped, "e8") == {"e7": "e7"}


def test_a_king_never_steps_onto_a_wall_nor_castles_through_one() -> None:
    pos = walled("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "f1 d2")
    assert set(targets(pos, "e1")) == {"d1", "e2", "f2"}


def test_a_wall_blocks_a_check() -> None:
    assert in_check(position("4r2k/8/8/8/8/8/8/4K3 w - - 0 1"))
    pos = walled("4r2k/8/8/8/8/8/8/4K3 w - - 0 1", "e4")
    assert not in_check(pos)
    assert "e2" in targets(pos, "e1")  # the file behind the wall is safe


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


# ----------------------------------------------------------------------------------- Escudo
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


def test_a_shielded_piece_that_checks_loses_its_shield() -> None:
    """1.e4 e5 2.Qh5 Nc6 3.Qxf7+ with an Escudo would be mate on the third move: the shield breaks
    with the check, and the king takes the queen."""
    pos = shielded("r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3", "h5")
    after = make(pos, move_from_uci(pos, "h5f7"))
    assert in_check(after) and after.shielded == frozenset()
    assert set(targets(after, "e8")) == {"f7"}


def test_a_shielded_piece_that_uncovers_a_check_keeps_its_shield() -> None:
    pos = shielded("4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1", "e4")
    after = make(pos, move_from_uci(pos, "e4c3"))  # the rook checks, not the knight
    assert in_check(after) and names(after.shielded) == {"c3"}
    # the shielded rook the knight uncovers gives the check itself: its shield breaks
    pos = replace(pos, shielded=frozenset({square("e1")}))
    assert make(pos, move_from_uci(pos, "e4c3")).shielded == frozenset()


@pytest.mark.parametrize(
    ("kind", "frm", "to"),
    [("r", "d1", "e1"), ("b", "c1", "b5"), ("n", "e4", "d6"), ("z", "e4", "f6"), ("p", "d6", "d7")],
)
def test_every_kind_of_check_breaks_the_shield(kind: str, frm: str, to: str) -> None:
    pos = position("4k3/8/8/8/8/8/8/K7 w - - 0 1", **{frm: (WHITE, kind)})
    if kind == "b":
        pos = position("4k3/8/8/8/8/8/8/K7 w - - 0 1", f1=(WHITE, "b"))
        frm = "f1"
    pos = replace(pos, shielded=frozenset({square(frm)}))
    after = make(pos, move_from_uci(pos, frm + to))
    assert in_check(after) and after.shielded == frozenset()


def test_a_shield_holds_when_a_wall_stops_the_check() -> None:
    pos = shielded("4k3/8/8/8/8/8/8/K2R4 w - - 0 1", "d1")
    pos = replace(pos, walls=frozenset({square("e4")}))
    after = make(pos, move_from_uci(pos, "d1e1"))
    assert not in_check(after) and names(after.shielded) == {"e1"}


# ---------------------------------------------------------------------------------- Amazona
def test_the_amazon_moves_as_a_queen_and_a_knight() -> None:
    pos = position(KINGS_ONLY.replace("k7", "7k").replace("7K", "K7"), d4=(WHITE, "z"))
    moves = targets(pos, "d4")
    # 27 queen squares and 8 knight squares, less a1 (our king, which also ends the diagonal)
    assert len(moves) == 27 + 8 - 1
    assert {"c6", "e2", "d8", "g7"} <= set(moves)


def test_a_promotion_to_amazon_ends_the_colours_amazon_right() -> None:
    pos = replace(
        position("8/1P5p/8/8/8/8/1p5P/k6K w - - 0 1"),
        promotions=(AMAZON_PROMOTIONS, AMAZON_PROMOTIONS),
    )
    assert set(targets(pos, "b7")) == {"b8z", "b8q", "b8r", "b8b", "b8n"}
    for text in ("b7b8z", "b7b8q"):  # any promotion spends it
        after = make(pos, move_from_uci(pos, text))
        assert kind_of(after.board[square("b8")]) == text[-1]
        assert after.promotions == (STANDARD_PROMOTIONS, AMAZON_PROMOTIONS)
    quiet = make(pos, move_from_uci(pos, "h2h3"))
    assert quiet.promotions == pos.promotions


# ------------------------------------------------------------------------------------ Lava
def test_burn_takes_the_pieces_of_the_side_to_move_only() -> None:
    pos = position("4k3/8/8/3p4/4P3/8/8/4K2R w K - 3 1", lava="e4 d5 h1 a3")
    after, gone = burn(pos)
    assert names(gone) == {"e4", "h1"}
    assert not after.board[square("e4")] and after.board[square("d5")]
    assert after.castling & WK == 0 and after.halfmove == 0
    assert after.turn == WHITE and after.lava == pos.lava
    untouched, none = burn(position("4k3/8/8/3p4/8/8/8/4K3 w - - 0 1", lava="d5"))
    assert none == () and untouched.board[square("d5")]


def test_burn_never_takes_a_king_nor_opens_a_line_onto_the_side_that_moved() -> None:
    pos = position("4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1", lava="e4 a1")
    after, gone = burn(pos)  # without the knight the rook would check a king that cannot answer
    assert gone == () and after == pos and not exposed(after)
    # with the rook on Lava too, the rook goes first in nobody's favour: a8 to h1, e4 before e1
    after, gone = burn(replace(pos, lava=frozenset({square("e4"), square("e1")})))
    assert names(gone) == {"e1"}


def test_burn_takes_the_marks_of_what_it_takes() -> None:
    pos = replace(
        position("4k3/8/8/8/4N3/8/8/K7 w - - 0 1", lava="e4"),
        shielded=frozenset({square("e4")}),
        locked=frozenset({square("e4")}),
    )
    after, _ = burn(pos)
    assert after.shielded == after.locked == frozenset()


def test_a_check_from_a_piece_on_lava_must_be_answered() -> None:
    """The piece only burns at its owner's turn, so until then its check counts."""
    pos = position("4k3/8/8/8/4R3/8/8/K7 b - - 0 1", lava="e4")
    assert in_check(pos)
    assert not any(square_name(m.to).startswith("e") for m in legal_moves(pos))


# ---------------------------------------------------------------------- checks a card opens
def test_exposed_sees_a_check_on_the_side_that_just_moved() -> None:
    assert exposed(from_fen("4k3/8/8/8/8/8/8/K3R3 w - - 0 1"))
    assert not exposed(from_fen("4k3/8/8/8/8/8/8/K3R3 b - - 0 1"))
    assert not exposed(walled("4k3/8/8/8/8/8/8/K3R3 w - - 0 1", "e5"))


def test_gives_check_counts_only_a_new_check_on_either_king() -> None:
    calm = from_fen("4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1")
    opened = from_fen("4k3/8/8/8/8/8/8/K3R3 w - - 0 1")
    assert gives_check(opened, calm)
    assert not gives_check(opened, opened) and not gives_check(calm, opened)
    mine = from_fen("4k3/8/8/8/8/8/8/K2r4 w - - 0 1")
    assert gives_check(mine, from_fen("4k3/8/8/8/8/8/8/KN1r4 w - - 0 1"))
