"""Which walls leave the side to move a move (wave 1 spec §12.3), against the slow way: put them
on the board and list the moves."""

from __future__ import annotations

from dataclasses import replace
from functools import partial
from itertools import combinations

import pytest
from hypothesis import example, given, settings
from hypothesis import strategies as st

from app.engine.chess.board import BLACK, WHITE, Position, start
from app.engine.chess.movegen import in_check, legal_moves, make
from app.engine.chess.shelter import wall_sets
from app.engine.core.rng import Rng
from tests.unit.engine.chess_helpers import position, squares
from tests.unit.engine.timing import cpu_seconds

BACK_RANK = "6k1/8/8/8/8/8/5PPP/4r1K1 w - - 0 1"


def slow(pos: Position, options: tuple[int, ...], count: int) -> tuple[tuple[int, ...], ...]:
    return tuple(
        s
        for s in combinations(options, count)
        if legal_moves(replace(pos, walls=pos.walls | frozenset(s)))
    )


def empty(pos: Position) -> tuple[int, ...]:
    taken = pos.ice | pos.lava | pos.walls
    return tuple(sq for sq in range(64) if not pos.board[sq] and sq not in taken)


def agree(pos: Position, count: int = 2) -> None:
    options = empty(pos)
    fast = wall_sets(pos, options, count)
    expected = slow(pos, options, count)
    assert (tuple(combinations(options, count)) if fast is None else fast) == expected


@pytest.mark.parametrize(
    "fen",
    [
        BACK_RANK,  # one line to stop
        "k3r3/8/8/8/7b/8/8/4K3 w - - 0 1",  # a double check: one wall on each line
        "6k1/8/8/8/8/8/5nPP/6RK w - - 0 1",  # a knight's mate: no wall helps
        "7k/8/8/8/8/2b5/5PPP/3q2K1 w - - 0 1",
        "7k/8/b7/8/8/8/4q3/4K3 w - - 0 1",  # a queen beside the king, held by a bishop
        "k7/8/8/8/8/2b5/2r5/K7 w - - 0 1",  # not in check, one move left
        "4k3/8/8/3pP3/8/8/8/K6r w - d6 0 1",
    ],
)
def test_the_sets_are_the_ones_that_leave_a_move(fen: str) -> None:
    agree(position(fen))


def test_a_mate_by_a_supported_queen_ends_when_a_wall_cuts_the_support() -> None:
    pos = position("7k/8/b7/8/8/8/4q3/4K3 w - - 0 1")
    assert in_check(pos) and not legal_moves(pos)
    sets = wall_sets(pos, empty(pos), 2)
    support = set(squares("b5 c4 d3"))  # behind any of them the king takes the queen
    assert sets and all(support & set(s) for s in sets)


def test_a_knights_mate_has_no_walls() -> None:
    pos = position("6k1/8/8/8/8/8/5nPP/6RK w - - 0 1")
    assert wall_sets(pos, empty(pos), 2) == ()


def test_an_open_position_takes_any_walls() -> None:
    assert wall_sets(start(), empty(start()), 2) is None
    assert wall_sets(start(), empty(start()), 3) is None


@settings(max_examples=60, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), plies=st.integers(0, 70))
@example(seed=bytes(16), plies=0)
# the king's only way out ends on the Ice, before a wall
@example(seed=b"]2\xa3\xaa\xa2\x1b_\xab\xc0\xf9a\xa7\xc2\t\xb8\xb4", plies=41)
def test_the_sets_agree_with_the_board_in_random_games(seed: bytes, plies: int) -> None:
    rng = Rng.from_seed(seed, "test")
    pos = start()
    for _ in range(plies):
        moves = legal_moves(pos)
        if not moves:
            break
        pos = make(pos, moves[rng.randbelow(len(moves))])
    # few pieces and some terrain, so that walls matter
    board = list(pos.board)
    for sq in range(64):
        if board[sq] and sq not in pos.kings and rng.randbelow(100) < 60:
            board[sq] = 0
    free = [sq for sq in range(64) if not board[sq]]
    terrain = [free.pop(rng.randbelow(len(free))) for _ in range(6)]
    pos = replace(
        pos,
        board=tuple(board),
        castling=0,
        ep=-1,
        ice=frozenset(terrain[:3]),
        lava=frozenset(terrain[3:5]),
        walls=frozenset(terrain[5:]),
    )
    for turn in (WHITE, BLACK):
        side = replace(pos, turn=turn)
        options = empty(side)[:22]
        fast = wall_sets(side, options, 2)
        assert (tuple(combinations(options, 2)) if fast is None else fast) == slow(side, options, 2)


def test_the_worst_positions_answer_within_the_budget() -> None:
    """The plan's budget is 0.2 s; the machine that runs CI is slower than the one that wrote it."""
    for fen in (BACK_RANK, "k7/8/8/8/8/2b5/2r5/K7 w - - 0 1", "4k3/8/8/8/8/8/8/K6r w - - 0 1"):
        pos = position(fen)
        options = empty(pos)
        assert cpu_seconds(partial(wall_sets, pos, options, 2)) < 0.2
