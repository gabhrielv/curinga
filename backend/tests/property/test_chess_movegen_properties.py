"""Random games: at every ply our legal moves equal python-chess's (spec F3 §9), and with chaos on
the board the search's shortcuts say what the long way says."""

from __future__ import annotations

from dataclasses import replace

import chess
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import kind_of, start, to_fen, with_kind
from app.engine.chess.endings import insufficient
from app.engine.chess.movegen import (
    CAPTURE,
    KNOCK,
    free_squares,
    in_check,
    is_legal,
    legal_moves,
    make,
    pseudo_captures,
    pseudo_moves,
    uci,
)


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


squares = st.frozensets(st.integers(min_value=0, max_value=63), max_size=8)


@settings(max_examples=60, deadline=None)
@given(
    picks=st.lists(st.integers(min_value=0, max_value=10_000), max_size=60),
    chaos=st.tuples(squares, squares, squares, squares, squares),
    kind=st.sampled_from("nbrqcaz"),
    early=st.sampled_from([(0, 7), (2, 5)]),
    second=st.sampled_from([0, 0, 1, 2]),
)
def test_the_shortcuts_of_the_search_agree_with_the_long_way(
    picks: list[int],
    chaos: tuple[frozenset[int], ...],
    kind: str,
    early: tuple[int, int],
    second: int,
) -> None:
    pos = start()
    for pick in picks:
        moves = legal_moves(pos)
        if not moves:
            break
        pos = make(pos, moves[pick % len(moves)])
    ice, lava, walls, locked, shielded = chaos
    board = list(pos.board)
    taken = frozenset(sq for sq, p in enumerate(board) if p)
    pieces = frozenset(sq for sq in taken if kind_of(board[sq]) != "k")
    for sq in sorted(pieces & (ice | lava)):  # any of the made-up pieces too
        if kind_of(board[sq]) != "p":
            board[sq] = with_kind(board[sq], kind)
    pos = replace(
        pos,
        board=tuple(board),
        ice=ice,
        lava=lava,
        walls=walls - taken,
        locked=locked & pieces,
        shielded=shielded & pieces,
        early=early,
        second=second,
    )
    for here in (pos, replace(pos, second=0), replace(pos, ice=frozenset(), shielded=frozenset())):
        every, free = pseudo_moves(here), free_squares(here)
        for move in every:
            after = make(here, move)
            assert is_legal(here, move, after, free) == is_legal(here, move, after)
        loud = [m for m in every if m.flags & (CAPTURE | KNOCK) or m.promotion]
        assert pseudo_captures(here) == loud
