"""Minimax with alpha-beta pruning for chess with chaos (spec F3 §6.1).

Iterative deepening under a budget of positions (the engine reads no clock, so the budget is what
bounds the time); quiescence on captures so a search never stops in the middle of an exchange;
moves ordered by the transposition table's best move, then valuable captures, then killer moves.
The search uses the engine's own move generator, so the Ice's slides and the Lava's rule for the
king hold inside it. What the cards on the table will still do is a map of moves from the root to
changes of the board: they happen as the search gets there.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace

from app.engine.bots.chess_eval import LAVA_RISK, LOCK_COST, evaluate, value
from app.engine.chess.board import WHITE, Position, kind_of
from app.engine.chess.movegen import (
    CAPTURE,
    Move,
    burn,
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
SECONDS = 4  # of the second moves of a turn, how many are looked at any deeper
LAVA_STEP = 40  # landing on the Lava costs a tempo: the piece must leave it next turn

TTKey = tuple[object, ...]
Seen = frozenset[
    tuple[tuple[int, ...], int]
]  # (board, side to move) of the game's earlier positions


class _OutOfBudget(Exception):
    pass


# What happens to the board as a turn begins, by how many moves from the root that turn is.
Change = Callable[[Position], Position]
Coming = Mapping[int, tuple[Change, ...]]
# What the board becomes right after the root's move, for a card played for that move.
Carry = Callable[[Position, Move], Position]


def opening(pos: Position, lava: frozenset[int], ice: frozenset[int]) -> Coming:
    """Rules version 10: the announced terrain opens after black's next move."""

    def opens(p: Position) -> Position:
        # the Ice holds what stands on it (the search skips the golden rule's guard)
        held = frozenset(sq for sq in ice if p.board[sq] and kind_of(p.board[sq]) != "k")
        return replace(p, lava=p.lava | lava, ice=p.ice | ice, locked=p.locked | held)

    return {2 if pos.turn == WHITE else 1: (opens,)}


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
        pos.promotions,
        pos.early,
        pos.second,
    )


class Searcher:
    def __init__(
        self,
        budget: int,
        coming: Coming | None = None,
        *,
        carries: Sequence[Carry] = (),
        burns: bool = False,
        exact: bool = False,
        seen: Seen = frozenset(),
        lava_risk: float = LAVA_RISK,
        lock_cost: float = LOCK_COST,
    ) -> None:
        self.budget = budget
        self.coming = coming or {}
        self.last_change = max(self.coming, default=0)
        self.carries = tuple(carries)
        self.burns = burns  # the live Lava takes what stands on it as its owner's turn begins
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
        self.depth = 0  # the last one searched to the end
        self.table: dict[TTKey, tuple[int, int, int, Move | None]] = {}
        self.killers: dict[int, Move] = {}
        self.seconds: dict[tuple[int, ...], list[Move]] = {}

    # ---------------------------------------------------------------- the root
    def best(
        self, pos: Position, roots: Sequence[Move], deepest: int = MAX_DEPTH
    ) -> tuple[Move, int, list[tuple[Move, int]]]:
        """The best of ``roots`` (the moves the server allows) and the last full iteration's score
        for each root, best first."""
        if not roots:
            raise ValueError("no move to choose from")
        ranked: list[tuple[Move, int]] = [(m, 0) for m in roots]
        for depth in range(1, deepest + 1):
            try:
                ranked = self._root(pos, [m for m, _ in ranked], depth)
            except _OutOfBudget:
                break
            self.depth = depth
            if abs(ranked[0][1]) >= MATE - MAX_DEPTH * 2:
                break
        move, score = ranked[0]
        return move, score, ranked

    def _root(self, pos: Position, roots: Sequence[Move], depth: int) -> list[tuple[Move, int]]:
        scored: list[tuple[Move, int]] = []
        alpha = -MATE * 2
        for move in roots:
            child = make(pos, move)
            for carry in self.carries:
                child = carry(child, move)
            window = -MATE * 2 if self.exact else alpha
            if child.turn == pos.turn:
                score = self._again(child, depth, window)
            else:
                score = self._after(child, depth, window)
            score -= self._stepped(pos, move)
            scored.append((move, score))
            alpha = max(alpha, score)
        scored.sort(key=lambda item: -item[1])
        return scored

    def _after(self, child: Position, depth: int, alpha: int) -> int:
        """What a position is worth to the side that just moved into it from the root."""
        return -self._alphabeta(self._begin(child, 1), depth - 1, -MATE * 2, -alpha, 1)

    def _again(self, pos: Position, depth: int, alpha: int) -> int:
        """The same side moves once more, or leaves its second move out. There are too many
        pairs to look at them all again: past the first depth, only the best of each move."""
        best = self._after(passed(pos), depth, alpha)
        scored: list[tuple[int, Move]] = []
        for move in self.seconds.get(pos.board) or self._ordered(pos, pseudo_moves(pos), None, 0):
            child = make(pos, move)
            if is_legal(pos, move, child):
                score = self._after(child, depth, max(alpha, best))
                scored.append((score, move))
                best = max(best, score)
        scored.sort(key=lambda item: -item[0])
        self.seconds[pos.board] = [move for _, move in scored[:SECONDS]]
        return best

    def passing(self, pos: Position) -> int:
        """What leaving the second move out is worth, as deep as the last full search."""
        try:
            return self._after(passed(pos), max(1, self.depth), -MATE * 2)
        except _OutOfBudget:
            return -MATE

    # ------------------------------------------------------------- the search
    def _begin(self, pos: Position, ply: int) -> Position:
        """The turn that begins ``ply`` moves from the root: what the cards on the table do then."""
        for change in self.coming.get(ply, ()):
            pos = change(pos)
        return burn(pos)[0] if self.burns and pos.lava else pos

    def _stepped(self, pos: Position, move: Move) -> int:
        """Rules version 10: a piece on the Lava loses a tempo leaving it."""
        return LAVA_STEP if not self.burns and pos.lava and move.lands in pos.lava else 0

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
    ) -> int:
        repeat = (pos.board, pos.turn)
        if repeat in self.seen or repeat in self.path:
            return 0
        if depth <= 0:
            return self._quiesce(pos, alpha, beta, QUIESCENCE_DEPTH, ply)
        self._count()
        self.path.add(repeat)
        try:
            return self._node(pos, depth, alpha, beta, ply)
        finally:
            self.path.discard(repeat)

    def _node(
        self,
        pos: Position,
        depth: int,
        alpha: int,
        beta: int,
        ply: int,
    ) -> int:
        # the same position is another one while the table still has something to do
        key = (*_key(pos), ply if ply < self.last_change else -1)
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
            child = make(pos, move)
            if not is_legal(pos, move, child):
                continue
            legal += 1
            child = self._begin(child, ply + 1)
            score = -self._alphabeta(child, depth - 1, -beta, -alpha, ply + 1)
            score -= self._stepped(pos, move)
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
            child = self._begin(child, ply + 1)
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
            child = self._begin(child, ply + 1)
            score = -self._quiesce(child, -beta, -alpha, depth - 1, ply + 1)
            if score >= beta:
                return score
            best = max(best, score)
            alpha = max(alpha, score)
        return best


def passed(pos: Position) -> Position:
    """The position with the other side to move."""
    return replace(pos, turn=1 - pos.turn, ep=-1, second=0)
