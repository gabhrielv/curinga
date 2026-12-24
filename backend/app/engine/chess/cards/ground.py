"""What the cards that cover squares share: which squares they may take, how near the fight each
one is, and how the table draws them."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import replace

from app.engine.chess.board import BLACK, WHITE, Position
from app.engine.chess.cards.base import ChessCard, Need, Reading, Step, Wish, update
from app.engine.chess.movegen import Move, attacked, pseudo_moves
from app.engine.chess.sight import nameable, seen_board
from app.engine.chess.state import ChessState, Effect
from app.engine.core.rng import Rng
from app.engine.core.types import SeatId

# Where the table draws, half by half: white's side (ranks 3 and 4), then black's (5 and 6).
HALVES = (tuple(range(40, 48)) + tuple(range(32, 40)), tuple(range(24, 32)) + tuple(range(16, 24)))
SHORTLIST = 5  # the most contested squares of a half...
PICK_AMONG = 3  # ...of which each pick takes one of the first three
CONTESTED, ATTACKED, NEIGHBOUR, DRAW = 300, 120, 60, 81
COVERED_MOVE = 26  # what each move it spoils is worth to the AI, in centipawns


def near(a: int, b: int) -> bool:
    return max(abs(a // 8 - b // 8), abs(a % 8 - b % 8)) <= 1


def open_squares(
    state: ChessState, seat: SeatId | None = None, beside: int | None = None
) -> tuple[int, ...]:
    """The squares ``seat`` may cover: empty, seen by it, with no terrain on them, live or
    announced, and never next to a king, but for the king of colour ``beside``."""
    pos = state.pos
    taken = set(pos.ice | pos.lava | pos.walls)
    for effect in state.effects:
        if effect.at > state.turns:
            taken.update(effect.squares)
    kings = [k for color, k in enumerate(pos.kings) if k >= 0 and color != beside]
    return tuple(
        sq
        for sq in sorted(nameable(state, seat))
        if not pos.board[sq] and sq not in taken and not any(near(sq, k) for k in kings)
    )


def contest(pos: Position, squares: Iterable[int]) -> dict[int, int]:
    """How near the fight each square is: attacked by both sides 300, by one 120, plus 60 for
    every piece around it."""
    board = pos.board
    out: dict[int, int] = {}
    for sq in squares:
        sides = attacked(board, sq, WHITE) + attacked(board, sq, BLACK)
        around = sum(1 for t in range(64) if board[t] and near(sq, t))
        out[sq] = (0, ATTACKED, CONTESTED)[sides] + NEIGHBOUR * around
    return out


def nearest(scores: dict[int, int], count: int) -> tuple[int, ...]:
    """The squares nearest the fight, the centre first among equals."""

    def rank(sq: int) -> tuple[int, int, int]:
        r, f = divmod(sq, 8)
        return -scores[sq], abs(2 * r - 7) + abs(2 * f - 7), sq

    return tuple(sorted(sorted(scores, key=rank)[:count]))


def draw_near_the_fight(
    state: ChessState, rng: Rng, per_half: tuple[int, int]
) -> tuple[int, ...] | None:
    """The table's own squares, among the most contested of each half; None without room."""
    scores = contest(state.pos, open_squares(state))
    picked: list[int] = []
    for half, count in zip(HALVES, per_half, strict=True):
        drawn = [
            (scores[sq] + rng.randbelow(DRAW), i, sq) for i, sq in enumerate(half) if sq in scores
        ]
        shortlist = [sq for _, _, sq in sorted(drawn, key=lambda d: (-d[0], d[1]))[:SHORTLIST]]
        if len(shortlist) < count:
            return None
        for _ in range(count):
            picked.append(shortlist.pop(rng.randbelow(min(PICK_AMONG, len(shortlist)))))
    return tuple(sorted(picked))


def moves_of(pos: Position, color: int) -> list[Move]:
    """Every move a side has on the board, whoever is to move."""
    return pseudo_moves(pos if pos.turn == color else replace(pos, turn=color, ep=-1, second=0))


class Ground(ChessCard):
    """A card that covers squares for some turns: Lava, Gelo, and any that comes later."""

    board = True
    at_once = False
    terrain = True
    count = 4
    count_up = 6

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        count = self.count_up if up else self.count
        options = open_squares(state, seat)
        seen = replace(state.pos, board=seen_board(state, seat))
        return Need(count, options, None, nearest(contest(seen, options), count))

    def draw(self, state: ChessState, rng: Rng) -> tuple[int, ...] | None:
        return draw_near_the_fight(state, rng, (self.count // 2, self.count - self.count // 2))

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        """A square a king stands on now is not covered."""
        kept = tuple(sq for sq in effect.squares if sq not in state.pos.kings)
        state, effect = update(state, effect, squares=kept)
        return replace(state, pos=self.change(state.pos, effect)), ()

    def reads(self, r: Reading, need: Need) -> Wish:
        """The squares the other side goes to more than I do."""
        worth = dict.fromkeys(need.options, 0)
        for color, sign in ((r.color, -1), (1 - r.color, 1)):
            for move in moves_of(r.pos, color):
                if move.lands in worth:
                    worth[move.lands] += sign
        best = sorted(worth, key=lambda sq: (-worth[sq], sq))[: need.count]
        return Wish(COVERED_MOVE * sum(worth[sq] for sq in best), tuple(best))
