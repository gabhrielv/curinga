"""The chess chaos mechanics shared by the cards and the rules (spec F3 §4).

Timing is counted in plies: ``len(state.history)``. The golden rule (spec F3 §4.3) shapes it: a
piece the chaos changes changes at the start of its owner's opponent's turn, so it never leaves the
side that is not to move in check; random changes never give check at all.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from app.engine.chess.board import color_of, kind_of, uid_of
from app.engine.chess.movegen import attacked
from app.engine.chess.state import ChessState
from app.engine.core.types import Fact


def find(board: Sequence[int], uid: int) -> int:
    for sq, p in enumerate(board):
        if p and uid_of(p) == uid:
            return sq
    return -1


def plies(state: ChessState) -> int:
    return len(state.history)


def turn_start(state: ChessState, color: int) -> int:
    """The ply count at which ``color``'s next turn starts (now, if it is to move)."""
    n = plies(state)
    return n if state.pos.turn == color else n + 1


def turns_until(state: ChessState, color: int, at: int) -> int:
    """How many of ``color``'s turns start before ``at`` plies (what a badge counts down)."""
    n = plies(state)
    first = n if state.pos.turn == color else n + 1
    return 0 if at <= first else (at - first + 1) // 2


# ------------------------------------------------------------------------------------- Lava
def burn_at(state: ChessState, color: int) -> int:
    """A piece that lands on the Lava burns at the start of its owner's 2nd turn after landing:
    the owner keeps the whole next turn to move it away."""
    return turn_start(state, color) + 2


def mark_burning(state: ChessState, sq: int) -> ChessState:
    p = state.pos.board[sq]
    uid = uid_of(p)
    kept = tuple(b for b in state.burning if b[0] != uid)
    return replace(state, burning=(*kept, (uid, burn_at(state, color_of(p)))))


def burn(state: ChessState, uid: int) -> tuple[ChessState, list[Fact]]:
    """The Lava takes the piece if it is still there. If removing it would open a line onto the
    enemy king (a position the other side could never face), it waits for its owner's next turn."""
    kept = tuple(b for b in state.burning if b[0] != uid)
    sq = find(state.pos.board, uid)
    if sq < 0 or sq not in state.pos.lava:
        return replace(state, burning=kept), []
    p = state.pos.board[sq]
    owner = color_of(p)
    board = list(state.pos.board)
    board[sq] = 0
    if attacked(tuple(board), state.pos.kings[1 - owner], owner, state.pos.walls):
        return replace(state, burning=(*kept, (uid, plies(state) + 2))), []
    pos = replace(state.pos, board=tuple(board), halfmove=0, shielded=state.pos.shielded - {sq})
    fact = Fact("piece_burned", {"color": owner, "piece": kind_of(p), "square": sq})
    return replace(state, pos=pos, burning=kept, burned=(*state.burned, (owner, kind_of(p)))), [
        fact
    ]
