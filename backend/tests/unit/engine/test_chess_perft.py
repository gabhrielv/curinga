"""Perft against the published counts and python-chess (spec F3 §9): the classic rules match 100%.

python-chess (GPL) is a test-only oracle: it never ships in the image."""

from __future__ import annotations

import chess
import pytest

from app.engine.chess.board import from_fen
from app.engine.chess.movegen import legal_moves, perft, uci

# (FEN, depth, nodes): the start, Kiwipete and positions 3 to 6 of the chessprogramming wiki.
POSITIONS = [
    ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 3, 8902),
    ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 2, 2039),
    ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238),
    ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467),
    ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 2, 1486),
    ("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 2, 2079),
]


@pytest.mark.parametrize(("fen", "depth", "nodes"), POSITIONS)
def test_perft_matches_the_published_counts(fen: str, depth: int, nodes: int) -> None:
    assert perft(from_fen(fen), depth) == nodes


@pytest.mark.parametrize(("fen", "depth", "nodes"), POSITIONS)
def test_the_legal_moves_match_python_chess(fen: str, depth: int, nodes: int) -> None:
    ours = sorted(uci(m) for m in legal_moves(from_fen(fen)))
    theirs = sorted(m.uci() for m in chess.Board(fen).legal_moves)
    assert ours == theirs
