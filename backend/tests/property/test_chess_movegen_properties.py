"""Random games: at every ply our legal moves equal python-chess's (spec F3 §9)."""

from __future__ import annotations

import chess
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import start, to_fen
from app.engine.chess.endings import insufficient
from app.engine.chess.movegen import in_check, legal_moves, make, uci


@settings(max_examples=40, deadline=None)
@given(st.lists(st.integers(min_value=0, max_value=10_000), min_size=20, max_size=120))
def test_random_games_agree_with_python_chess(picks: list[int]) -> None:
    pos = start()
    board = chess.Board()
    for pick in picks:
        ours = legal_moves(pos)
        assert sorted(uci(m) for m in ours) == sorted(m.uci() for m in board.legal_moves)
        assert in_check(pos) == board.is_check()
        assert insufficient(pos.board) == board.is_insufficient_material()
        if not ours:
            break
        move = sorted(ours, key=uci)[pick % len(ours)]
        pos = make(pos, move)
        board.push_uci(uci(move))
        assert to_fen(pos).split()[:4] == board.fen(en_passant="fen").split()[:4]
