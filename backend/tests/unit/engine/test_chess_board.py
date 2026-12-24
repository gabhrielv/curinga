"""Squares, packed pieces and FEN (spec F3 §5.1)."""

from __future__ import annotations

import pytest

from app.engine.chess.board import (
    BISHOP,
    BLACK,
    KNIGHT,
    ROOK,
    START_FEN,
    WHITE,
    atoms_of,
    color_of,
    from_fen,
    kind_of,
    piece,
    shape_of,
    square,
    square_name,
    start,
    to_fen,
    uid_of,
    with_kind,
)

KIWIPETE = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"


def test_squares_run_from_a8_to_h1() -> None:
    assert (square("a8"), square("h8"), square("e4"), square("h1")) == (0, 7, 36, 63)
    assert [square_name(sq) for sq in (0, 36, 63)] == ["a8", "e4", "h1"]
    with pytest.raises(ValueError):
        square("i9")


def test_a_piece_is_its_colour_kind_atoms_and_id() -> None:
    chancellor = piece(BLACK, "c", 7)
    assert (color_of(chancellor), kind_of(chancellor), uid_of(chancellor)) == (BLACK, "c", 7)
    assert atoms_of(chancellor) == ROOK | KNIGHT
    assert atoms_of(piece(WHITE, "a")) == BISHOP | KNIGHT
    amazon = piece(WHITE, "z", 200)
    assert atoms_of(amazon) == BISHOP | ROOK | KNIGHT
    assert (color_of(amazon), kind_of(amazon), uid_of(amazon)) == (WHITE, "z", 200)
    promoted = with_kind(piece(WHITE, "p", 12), "q")
    assert kind_of(promoted) == "q" and uid_of(promoted) == 12  # the id survives promotion
    assert shape_of(piece(WHITE, "p", 1)) == shape_of(piece(WHITE, "p", 2))


def test_fen_round_trips() -> None:
    for fen in (START_FEN, KIWIPETE, "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 b - e3 3 40"):
        assert to_fen(from_fen(fen)) == fen
    pos = start()
    assert pos.kings == (square("e1"), square("e8"))
    assert {uid_of(p) for p in pos.board if p} == set(range(1, 33))


def test_fen_cannot_write_a_chancellor() -> None:
    pos = from_fen("k7/8/8/8/8/8/8/7K w - - 0 1")
    board = list(pos.board)
    board[square("d4")] = piece(WHITE, "c")
    with pytest.raises(ValueError):
        to_fen(type(pos)(board=tuple(board), kings=pos.kings))


def test_fen_refuses_garbage() -> None:
    for bad in ("", "8/8 w - - 0 1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNX w KQkq - 0 1"):
        with pytest.raises(ValueError):
            from_fen(bad)
