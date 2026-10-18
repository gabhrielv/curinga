"""Moves by atom, the Ice's slide, the Lava's rule for the king, castling, en passant and
promotion (spec F3 §4.4, §4.5, §5.2)."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import (
    BLACK,
    MUTANT_PROMOTIONS,
    WHITE,
    from_fen,
    kind_of,
    square,
    start,
)
from app.engine.chess.endings import can_mate, insufficient
from app.engine.chess.movegen import (
    CAPTURE,
    EN_PASSANT,
    KNOCK,
    SLIDE,
    Move,
    attacked,
    in_check,
    legal_moves,
    make,
    pseudo_captures,
    pseudo_moves,
)
from tests.unit.engine.chess_helpers import KINGS_ONLY, position, targets


def test_the_start_has_twenty_moves() -> None:
    assert len(legal_moves(start())) == 20


def test_the_chancellor_moves_as_rook_and_knight() -> None:
    pos = position(KINGS_ONLY, d4=(WHITE, "c"))
    moves = targets(pos, "d4")
    assert len(moves) == 14 + 8
    assert {"d8", "a4", "h4", "d1", "b3", "f5", "e6"} <= set(moves)
    assert "e5" not in moves  # no diagonal


def test_the_archbishop_moves_as_bishop_and_knight() -> None:
    pos = position(KINGS_ONLY, d4=(WHITE, "a"))
    moves = targets(pos, "d4")
    assert len(moves) == 13 + 8
    assert {"h8", "a1", "g1", "b3", "e6"} <= set(moves)
    assert "d5" not in moves  # no file


def test_a_combined_piece_gives_check_with_either_part() -> None:
    knightly = position("8/8/4k3/8/8/8/8/7K b - - 0 1", d4=(WHITE, "c"))
    assert in_check(knightly)  # the knight's jump from d4 reaches e6
    archly = position("8/8/8/8/8/8/8/k6K b - - 0 1", d4=(WHITE, "a"))
    assert in_check(archly)  # the bishop's diagonal from d4 reaches a1


def test_castling_needs_rights_empty_squares_and_no_attacked_passage() -> None:
    pos = position("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
    assert {"g1", "c1"} <= set(targets(pos, "e1"))
    guarded = position("r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1")  # the f8 rook covers f1
    assert "g1" not in targets(guarded, "e1") and "c1" in targets(guarded, "e1")
    checked = position("4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1")
    assert not {"g1", "c1"} & set(targets(checked, "e1"))
    moved = make(pos, Move(square("e1"), square("e2"), square("e2")))
    assert moved.castling & 0b0011 == 0  # the white king walked: both rights are gone


def test_castling_needs_a_plain_rook_in_the_corner() -> None:
    pos = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", h1=(WHITE, "c"))  # a Chancellor, not a rook
    assert "g1" not in targets(pos, "e1")


def test_en_passant_and_its_pin() -> None:
    pos = position("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2")
    assert targets(pos, "e5")["d6"] == "d6"
    after = make(pos, Move(square("e5"), square("d6"), square("d6"), "", CAPTURE | EN_PASSANT))
    assert after.board[square("d5")] == 0
    pinned = position("8/8/8/K2pP2r/8/8/8/7k w - d6 0 2")  # taking would open the rank
    assert "d6" not in targets(pinned, "e5")


def test_promotion_offers_four_pieces_or_the_mutant_three() -> None:
    pos = position("8/1P6/8/8/8/8/8/k6K w - - 0 1")
    assert set(targets(pos, "b7")) == {"b8q", "b8r", "b8b", "b8n"}
    mutant = replace(pos, promotions=(MUTANT_PROMOTIONS, "qrbn"))
    assert set(targets(mutant, "b7")) == {"b8c", "b8a", "b8q"}
    after = make(mutant, Move(square("b7"), square("b8"), square("b8"), "c"))
    assert kind_of(after.board[square("b8")]) == "c"


# ----------------------------------------------------------------------------------------- Ice
def test_a_slider_slides_one_square_further_if_it_is_free() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4")
    assert targets(pos, "a1")["a4"] == "a5"
    blocked = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a5=(WHITE, "p"))
    assert targets(blocked, "a1")["a4"] == "a4"  # its own piece stops it on the Ice


def test_a_slide_knocks_out_an_enemy_piece_on_the_next_square() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a5=(BLACK, "p"))
    move = next(m for m in legal_moves(pos) if m.frm == square("a1") and m.to == square("a4"))
    assert move.lands == square("a5") and move.flags & SLIDE and move.flags & KNOCK
    assert not move.flags & CAPTURE  # nothing stood on a4
    after = make(replace(pos, halfmove=7), move)
    assert after.board[square("a4")] == 0 and kind_of(after.board[square("a5")]) == "r"
    assert after.halfmove == 0


def test_a_slide_never_knocks_out_a_king() -> None:
    pos = position("8/8/8/k7/8/8/8/R6K w - - 0 1", ice="a4")
    assert targets(pos, "a1")["a4"] == "a4"  # the king on a5 stops the slide (and is in check)


def test_a_capture_on_ice_may_knock_out_a_second_piece() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a4=(BLACK, "n"), a5=(BLACK, "b"))
    move = next(m for m in legal_moves(pos) if m.frm == square("a1") and m.to == square("a4"))
    assert move.lands == square("a5") and move.flags & CAPTURE and move.flags & KNOCK
    after = make(pos, move)
    assert after.board[square("a4")] == 0 and kind_of(after.board[square("a5")]) == "r"


def test_knights_and_pawns_knock_out_along_their_slide() -> None:
    knight = position(KINGS_ONLY.replace("7K", "6NK"), ice="f3", f4=(BLACK, "q"))
    assert targets(knight, "g1")["f3"] == "f4"
    pawn = position("k7/8/8/4P3/8/8/8/7K w - - 0 1", ice="e6", e7=(BLACK, "r"))
    move = next(m for m in legal_moves(pawn) if m.frm == square("e5"))
    assert move.lands == square("e7") and move.flags & KNOCK


def test_the_slide_never_chains() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4 a5")
    assert targets(pos, "a1")["a4"] == "a5"


def test_a_capture_on_ice_slides_too() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a4=(BLACK, "n"))
    move = next(m for m in legal_moves(pos) if m.frm == square("a1") and m.to == square("a4"))
    assert move.lands == square("a5") and move.flags & CAPTURE and move.flags & SLIDE
    after = make(pos, move)
    assert after.board[square("a4")] == 0 and kind_of(after.board[square("a5")]) == "r"


def test_a_knight_slides_along_the_long_leg_of_its_l() -> None:
    pos = position(KINGS_ONLY.replace("7K", "6NK"), ice="f3 h3")
    moves = targets(pos, "g1")
    assert moves["f3"] == "f4" and moves["h3"] == "h4"
    sideways = position("k7/8/8/8/1N6/8/8/7K w - - 0 1", ice="d5")  # long leg along the rank
    assert targets(sideways, "b4")["d5"] == "e5"


def test_a_pawn_slides_in_its_direction_and_may_promote_by_sliding() -> None:
    pos = position("8/8/4P3/8/8/8/8/k6K w - - 0 1", ice="e7")
    assert set(targets(pos, "e6")) == {"e7q", "e7r", "e7b", "e7n"}
    assert set(targets(pos, "e6").values()) == {"e8"}


def test_a_double_step_that_slides_creates_no_en_passant() -> None:
    pos = position("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", ice="e4")
    move = next(m for m in legal_moves(pos) if m.to == square("e4"))
    assert move.lands == square("e5")
    assert make(pos, move).ep == -1


def test_castling_never_slides() -> None:
    pos = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", ice="g1 f1")
    assert targets(pos, "e1")["g1"] == "g1"


def test_legality_is_judged_where_the_piece_lands() -> None:
    pos = position("k7/8/8/r7/8/4K3/8/8 w - - 0 1", ice="e4")  # e4 slides the king to e5
    assert "e4" not in targets(pos, "e3")
    assert "d4" in targets(pos, "e3")


def test_a_locked_piece_does_not_move_but_still_attacks_and_can_be_taken() -> None:
    pos = replace(position("4k3/8/8/8/R7/8/8/4K3 w - - 0 1"), locked=frozenset({square("a4")}))
    assert targets(pos, "a4") == {}
    assert attacked(pos.board, square("a8"), WHITE)  # it still attacks along its file
    taker = replace(position("4k3/8/8/8/R6r/8/8/4K3 b - - 0 1"), locked=frozenset({square("a4")}))
    capture = next(m for m in legal_moves(taker) if m.to == square("a4"))
    assert make(taker, capture).locked == frozenset()  # the lock goes with the piece


def test_the_capture_generator_counts_knock_outs_as_captures() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a5=(BLACK, "p"))
    knock, take = (square("a4"), square("a5")), (square("a5"), square("a5"))
    assert {(m.to, m.lands) for m in pseudo_captures(pos)} == {knock, take}


# ---------------------------------------------------------------------------------------- Lava
def test_the_king_never_ends_on_lava_but_other_pieces_may() -> None:
    pos = position("k7/8/8/8/8/8/8/R3K3 w - - 0 1", lava="e2 a3")
    assert "e2" not in targets(pos, "e1")
    assert "a3" in targets(pos, "a1")
    castle = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", lava="g1")
    assert "g1" not in targets(castle, "e1")


# ------------------------------------------------------------------------------------- endings
def test_insufficient_material_follows_the_spec_list() -> None:
    def board(fen: str) -> tuple[int, ...]:
        return position(fen).board

    assert insufficient(board("k7/8/8/8/8/8/8/7K w - - 0 1"))
    assert insufficient(board("k7/8/8/8/8/8/8/5N1K w - - 0 1"))
    assert insufficient(board("k7/8/8/2b5/8/8/8/2B4K w - - 0 1"))  # bishops on one colour
    assert not insufficient(board("k7/8/8/3b4/8/8/8/2B4K w - - 0 1"))
    assert not insufficient(board("k7/8/8/8/8/8/8/4NN1K w - - 0 1"))
    assert not insufficient(position(KINGS_ONLY, d4=(WHITE, "a")).board)  # an Archbishop mates


def test_can_mate_needs_more_than_a_lone_minor() -> None:
    board = position("k7/8/8/8/8/8/8/5N1K w - - 0 1").board
    assert not can_mate(board, WHITE) and not can_mate(board, BLACK)
    rooked = position("k7/r7/8/8/8/8/8/7K w - - 0 1").board
    assert can_mate(rooked, BLACK) and not can_mate(rooked, WHITE)


def test_the_capture_generator_lists_exactly_the_captures_and_promotions() -> None:
    for fen in (
        "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
        "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
        "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
    ):
        pos = from_fen(fen)
        wanted = {m for m in pseudo_moves(pos) if m.flags & CAPTURE or m.promotion}
        assert set(pseudo_captures(pos)) == wanted
    iced = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a4=(BLACK, "n"))
    assert {m.lands for m in pseudo_captures(iced)} == {square("a5")}
