"""Minimax with alpha-beta pruning for chess with chaos (spec F3 §6.1).

Iterative deepening under a budget of positions (the engine reads no clock, so the budget is what
bounds the time); quiescence on captures so a search never stops in the middle of an exchange;
moves ordered by the transposition table's best move, then valuable captures, then killer moves.
The search uses the engine's own move generator, so the Ice's slides and the Lava's rule for the
king hold inside it. An announced terrain opens when the search crosses the next boundary.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.engine.bots.chess_eval import LAVA_RISK, LOCK_COST, evaluate, value
from app.engine.chess.board import BLACK, Position, kind_of
from app.engine.chess.chaos import haste_moves
from app.engine.chess.movegen import (
    CAPTURE,
    Move,
    in_check,
    is_legal,
    make,
    pseudo_captures,
    pseudo_moves,
)

MATE = 100_000
EXACT, LOWER, UPPER = 0, 1, 2  # what a stored score is: the value, or a bound on it
MAX_DEPTH = 8
QUIESCENCE_DEPTH = 6
LAVA_STEP = 40  # landing on the Lava costs a tempo: the piece must leave it next turn

TTKey = tuple[object, ...]
Seen = frozenset[
    tuple[tuple[int, ...], int]
]  # (board, side to move) of the game's earlier positions


class _OutOfBudget(Exception):
    pass


@dataclass(frozen=True, slots=True)
class Pending:
    """What opens at the next boundary (after black's next move), as far as the search knows."""

    lava: frozenset[int] = frozenset()
    ice: frozenset[int] = frozenset()


def _key(pos: Position) -> TTKey:
    return (
        pos.board,
        pos.turn,
        pos.castling,
        pos.ep,
        pos.lava,
        pos.ice,
        pos.locked,
        pos.walls,
        pos.shielded,
        pos.promo_rows,
    )


class Searcher:
    def __init__(
        self,
        budget: int,
        pending: Pending | None = None,
        *,
        exact: bool = False,
        seen: Seen = frozenset(),
        lava_risk: float = LAVA_RISK,
        lock_cost: float = LOCK_COST,
    ) -> None:
        self.budget = budget
        self.pending = pending
        self.lava_risk = lava_risk
        self.lock_cost = lock_cost
        # A position the game already had, or one earlier on the line being searched, is a draw:
        # a side that is ahead looks for another way instead of walking into a repetition.
        self.seen = seen
        self.path: set[tuple[tuple[int, ...], int]] = set()
        # Exact scores for every root move (a full window each), not just for the best: a beginner
        # who picks among the near-best moves needs to know how far below the best each one is.
        self.exact = exact
        self.nodes = 0
        self.table: dict[TTKey, tuple[int, int, int, Move | None]] = {}
        self.killers: dict[int, Move] = {}

    # ---------------------------------------------------------------- the root
    def best(
        self, pos: Position, roots: Sequence[Move]
    ) -> tuple[Move, int, list[tuple[Move, int]]]:
        """The best of ``roots`` (the moves the server allows) and the last full iteration's score
        for each root, best first."""
        if not roots:
            raise ValueError("no move to choose from")
        ranked: list[tuple[Move, int]] = [(m, 0) for m in roots]
        for depth in range(1, MAX_DEPTH + 1):
            try:
                ranked = self._root(pos, [m for m, _ in ranked], depth)
            except _OutOfBudget:
                break
            if abs(ranked[0][1]) >= MATE - MAX_DEPTH * 2:
                break
        move, score = ranked[0]
        return move, score, ranked

    def best_pair(self, pos: Position, roots: Sequence[Move], depth: int = 3) -> Move | None:
        """Pressa: each first move scored with the best second move after it (never a check,
        never a capture: the view does not say whether the haste is upgraded), then the reply
        searched at ``depth - 2``. A first move that gives check, or leaves no second move,
        ends the haste and is searched as usual. Deepens while the budget lasts; None when even
        the first depth does not fit (the caller searches as usual)."""
        best: Move | None = None
        for d in range(2, depth + 1):
            try:
                best = self._pair_root(pos, roots, d)
            except _OutOfBudget:
                break
        return best

    def _pair_root(self, pos: Position, roots: Sequence[Move], depth: int) -> Move:
        """The first move of the best pair; each second move needs only to beat the best pair
        found so far (a fail-low score is a bound below it, which is enough to discard it)."""
        best_move, best_score = roots[0], -MATE * 2
        for first in roots:
            raw = make(pos, first)  # the turn stays: no boundary between the two moves
            kept = replace(raw, turn=pos.turn, ep=-1, fullmove=pos.fullmove)
            seconds = [] if in_check(raw) else haste_moves(kept, captures=False)
            if seconds:
                score = -MATE * 2
                for second in seconds:
                    after, after_pending = self._child(kept, second, self.pending)
                    window = max(best_score, score)
                    reply = -self._alphabeta(after, depth - 2, -MATE * 2, -window, 2, after_pending)
                    score = max(score, reply)
            else:
                child, pending = self._child(pos, first, self.pending)
                score = -self._alphabeta(child, depth - 1, -MATE * 2, -best_score, 1, pending)
            if score > best_score:
                best_move, best_score = first, score
        return best_move

    def _root(self, pos: Position, roots: Sequence[Move], depth: int) -> list[tuple[Move, int]]:
        scored: list[tuple[Move, int]] = []
        alpha = -MATE * 2
        for move in roots:
            child, pending = self._child(pos, move, self.pending)
            window = -MATE * 2 if self.exact else alpha
            score = -self._alphabeta(child, depth - 1, -MATE * 2, -window, 1, pending)
            score -= _stepped(pos, move)
            scored.append((move, score))
            alpha = max(alpha, score)
        scored.sort(key=lambda item: -item[1])
        return scored

    # ------------------------------------------------------------- the search
    def _child(
        self, pos: Position, move: Move, pending: Pending | None
    ) -> tuple[Position, Pending | None]:
        child = make(pos, move)
        if pending is not None and pos.turn == BLACK:  # the boundary: the terrain opens
            board = child.board
            # the Ice holds what stands on it (the search skips the golden rule's guard)
            held = frozenset(sq for sq in pending.ice if board[sq] and kind_of(board[sq]) != "k")
            child = replace(
                child,
                lava=child.lava | pending.lava,
                ice=child.ice | pending.ice,
                locked=child.locked | held,
            )
            pending = None
        return child, pending

    def _count(self) -> None:
        self.nodes += 1
        if self.nodes > self.budget:
            raise _OutOfBudget

    def _ordered(self, pos: Position, moves: list[Move], best: Move | None, ply: int) -> list[Move]:
        board = pos.board
        killer = self.killers.get(ply)

        def rank(m: Move) -> int:
            if m == best:
                return -1_000_000
            if m.flags & CAPTURE:
                victim = board[m.to]
                return -10 * (value(victim) if victim else 100) + value(board[m.frm]) // 10
            if m.promotion:
                return -5_000
            return -1 if m == killer else 0

        return sorted(moves, key=rank)

    def _alphabeta(
        self,
        pos: Position,
        depth: int,
        alpha: int,
        beta: int,
        ply: int,
        pending: Pending | None,
    ) -> int:
        repeat = (pos.board, pos.turn)
        if repeat in self.seen or repeat in self.path:
            return 0
        if depth <= 0:
            return self._quiesce(pos, alpha, beta, QUIESCENCE_DEPTH, ply)
        self._count()
        self.path.add(repeat)
        try:
            return self._node(pos, depth, alpha, beta, ply, pending)
        finally:
            self.path.discard(repeat)

    def _node(
        self,
        pos: Position,
        depth: int,
        alpha: int,
        beta: int,
        ply: int,
        pending: Pending | None,
    ) -> int:
        key = _key(pos)
        entry = self.table.get(key)
        best_move: Move | None = None
        if entry is not None:
            stored_depth, stored_score, bound, best_move = entry
            if stored_depth >= depth and (
                bound == EXACT
                or (bound == LOWER and stored_score >= beta)
                or (bound == UPPER and stored_score <= alpha)
            ):
                return stored_score
        start_alpha = alpha
        legal = 0
        best_score = -MATE * 2
        for move in self._ordered(pos, pseudo_moves(pos), best_move, ply):
            child, child_pending = self._child(pos, move, pending)
            if not is_legal(pos, move, child):
                continue
            legal += 1
            score = -self._alphabeta(child, depth - 1, -beta, -alpha, ply + 1, child_pending)
            score -= _stepped(pos, move)
            if score > best_score:
                best_score, best_move = score, move
            alpha = max(alpha, score)
            if alpha >= beta:
                if not move.flags & CAPTURE:
                    self.killers[ply] = move
                break
        if legal == 0:
            return -MATE + ply if in_check(pos) else 0
        bound = UPPER if best_score <= start_alpha else LOWER if best_score >= beta else EXACT
        self.table[key] = (depth, best_score, bound, best_move)
        return best_score

    def _quiesce(self, pos: Position, alpha: int, beta: int, depth: int, ply: int) -> int:
        self._count()
        if in_check(pos):
            return self._evade(pos, alpha, beta, depth, ply)
        stand = evaluate(pos, self.lava_risk, self.lock_cost)
        if stand >= beta or depth == 0:
            return stand
        alpha = max(alpha, stand)
        captures = pseudo_captures(pos)
        for move in self._ordered(pos, captures, None, -1):
            child = make(pos, move)
            if not is_legal(pos, move, child):
                continue
            score = -self._quiesce(child, -beta, -alpha, depth - 1, ply + 1)
            if score >= beta:
                return score
            alpha = max(alpha, score)
        return alpha

    def _evade(self, pos: Position, alpha: int, beta: int, depth: int, ply: int) -> int:
        """In check there is no standing pat: every way out is searched, and none is a mate, so a
        mate at the horizon counts."""
        best = -MATE + ply
        for move in self._ordered(pos, pseudo_moves(pos), None, -1):
            child = make(pos, move)
            if not is_legal(pos, move, child):
                continue
            if depth == 0:
                return evaluate(pos, self.lava_risk, self.lock_cost)  # not mated: stop here
            score = -self._quiesce(child, -beta, -alpha, depth - 1, ply + 1)
            if score >= beta:
                return score
            best = max(best, score)
            alpha = max(alpha, score)
        return best


def _stepped(pos: Position, move: Move) -> int:
    return LAVA_STEP if pos.lava and move.lands in pos.lava else 0
