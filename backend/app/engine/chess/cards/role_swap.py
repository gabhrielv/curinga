"""Troca de papéis: a piece of each side, among knights, bishops and rooks, trade their forms."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import KINDS, VALUES, Position, color_of, kind_of, uid_of
from app.engine.chess.cards.base import (
    ChessCard,
    Need,
    Reading,
    Step,
    Wish,
    drop,
    marked,
    square_of,
    turned,
    update,
)
from app.engine.chess.movegen import gives_check
from app.engine.chess.sight import seen_board
from app.engine.chess.state import ChessState, Effect
from app.engine.core.rng import Rng
from app.engine.core.types import Fact, SeatId
from app.engine.events.catalog import Rarity

FORMS = "nbr"
TRIED = 4  # how many pairs the AI compares


class RoleSwap(ChessCard):
    id = "chess.role_swap"
    rarity = Rarity.RARE
    board = True
    at_once = False
    turns = 3
    turns_up = 5

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        """One piece of each side, of different forms. The table never draws a pair that would
        give check; a player's waits (``turns.py``)."""
        pos, held = state.pos, marked(state)
        mine = pos.turn if seat is None else state.colors[seat]
        sides: tuple[list[int], list[int]] = ([], [])
        for sq, p in enumerate(seen_board(state, seat)):
            if p and kind_of(p) in FORMS and uid_of(p) not in held:
                sides[color_of(p) != mine].append(sq)
        pairs = [
            (a, b)
            for a in sides[0]
            for b in sides[1]
            if kind_of(pos.board[a]) != kind_of(pos.board[b])
            and (seat is not None or not gives_check(_swapped(pos, a, b), pos))
        ]

        def gain(pair: tuple[int, int]) -> int:
            a, b = (VALUES[kind_of(pos.board[sq])] for sq in pair)
            return b - a

        best = max(pairs, key=gain, default=())
        return Need(
            2, tuple(sorted(sides[0] + sides[1])), tuple(tuple(sorted(p)) for p in pairs), best
        )

    def change(self, pos: Position, effect: Effect) -> Position:
        a, b = (square_of(pos, uid) for uid in effect.uids)
        return _swapped(pos, a, b)

    def undo(self, pos: Position, effect: Effect) -> Position:
        """Each goes back to its own form, wherever it is now."""
        back = {
            square_of(pos, uid): KINDS[k] for uid, k in zip(effect.uids, effect.data, strict=True)
        }
        back.pop(-1, None)
        return turned(pos, back)

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        """Nothing happens when one of the pair is gone, or is no longer what was promised."""
        pos = state.pos
        found = [square_of(pos, uid) for uid in effect.uids]
        forms = [kind_of(pos.board[sq]) if sq >= 0 else "" for sq in found]
        if len(set(forms)) < 2 or any(form not in FORMS or not form for form in forms):
            return drop(state, effect), (Fact("card_void", {"card_id": effect.card_id}),)
        state, effect = update(state, effect, data=tuple(KINDS.index(form) for form in forms))
        facts = tuple(
            Fact("piece_transformed", {"square": sq, "from": was, "to": now})
            for sq, was, now in zip(found, forms, reversed(forms), strict=True)
        )
        return replace(state, pos=self.change(pos, effect)), facts

    def reads(self, r: Reading, need: Need) -> Wish | None:
        """Of the pairs that trade up, the one that is still best after their answer. It lasts a
        few turns only, so it counts for half."""
        board = r.pos.board

        def trade(pair: tuple[int, ...]) -> int:
            ours, theirs = pair if color_of(board[pair[0]]) == r.color else pair[::-1]
            return VALUES[kind_of(board[theirs])] - VALUES[kind_of(board[ours])]

        up = sorted((p for p in need.sets or () if trade(p) > 0), key=trade, reverse=True)
        wishes = [Wish(r.gain(self, pair) // 2, pair) for pair in up[:TRIED]]
        return max(wishes, key=lambda wish: wish.gain, default=None)


def _swapped(pos: Position, a: int, b: int) -> Position:
    return turned(pos, {a: kind_of(pos.board[b]), b: kind_of(pos.board[a])})
