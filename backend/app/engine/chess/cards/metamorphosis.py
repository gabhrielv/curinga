"""Metamorfose: three changes are drawn for my pieces, I pick one and move at once."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import KINDS, WHITE, Position, color_of, kind_of, uid_of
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
from app.engine.chess.movegen import gives_check, legal_moves
from app.engine.chess.state import ChessState, Effect, Offer
from app.engine.core.rng import Rng
from app.engine.core.types import Fact, SeatId
from app.engine.events.catalog import Rarity

# What each kind may become, and for how many turns (0: for good).
FORMS: dict[str, tuple[tuple[str, int], ...]] = {
    "n": (("b", 0), ("a", 2), ("c", 2)),
    "b": (("n", 0), ("a", 2)),
    "r": (("c", 3),),
    "p": (("b", 3),),
}

IMPROVES = 150  # what a better piece near the fight is worth to the AI, in centipawns


class Metamorphosis(ChessCard):
    id = "chess.metamorphosis"
    rarity = Rarity.RARE

    def blocked(self, state: ChessState, seat: SeatId) -> str | None:
        return None if _changes(state) else "no_choice"

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        """Each offer on a piece of its own, while there are enough."""
        pool, offers = _changes(state), list[Offer]()
        while pool and len(offers) < (4 if effect.upgraded else 3):
            used = {offer.square for offer in offers}
            fresh = [offer for offer in pool if offer.square not in used] or pool
            offer = fresh[rng.randbelow(len(fresh))]
            offers.append(offer)
            pool.remove(offer)
        state, _ = update(state, effect, offers=tuple(offers))
        return state, ()

    def chosen(self, state: ChessState, effect: Effect, index: int) -> Step:
        offer = effect.offers[index]
        p = state.pos.board[offer.square]
        fact = Fact(
            "piece_transformed",
            {"square": offer.square, "from": kind_of(p), "to": offer.to, "turns": offer.turns},
        )
        if offer.turns:
            state, _ = update(
                state,
                effect,
                offers=(),
                uids=(uid_of(p),),
                data=(KINDS.index(kind_of(p)),),
                until=state.turns + 2 * offer.turns,
            )
        else:
            state = drop(state, effect)
        return replace(state, pos=turned(state.pos, {offer.square: offer.to})), (fact,)

    def undo(self, pos: Position, effect: Effect) -> Position:
        """It is itself again, wherever it stands; a pawn on the last rank is a queen for good."""
        ((uid, kind),) = zip(effect.uids, effect.data, strict=True)
        sq = square_of(pos, uid)
        form = KINDS[kind]
        if form == "p" and sq // 8 == (0, 7)[color_of(pos.board[sq])]:
            form = "q"
        return turned(pos, {sq: form})

    def reads(self, r: Reading, need: Need) -> Wish:
        """When I am worse, or have two pieces near the fight that an offer may improve. What is
        offered is drawn, so there is nothing to search yet."""
        near = sum(
            1
            for sq, p in enumerate(r.pos.board)
            if p and color_of(p) == r.color and kind_of(p) in "nbr"
            if (sq // 8 <= 4 if r.color == WHITE else sq // 8 >= 3)
        )
        return Wish(max(-r.best(), IMPROVES if near >= 2 else 0))


def _changes(state: ChessState) -> list[Offer]:
    """Every change the side to move may be offered: never one that gives check by itself, one
    that leaves its player without a move, or one on a piece another card holds."""
    pos, held = state.pos, marked(state)
    movers = {move.frm for move in legal_moves(pos)}

    def keeps_a_move(sq: int, to: str) -> bool:
        """The other pieces' moves do not depend on this one's form."""
        return bool(movers - {sq}) or bool(legal_moves(turned(pos, {sq: to})))

    return [
        Offer(sq, to, turns)
        for sq, p in enumerate(pos.board)
        if p and color_of(p) == pos.turn and uid_of(p) not in held
        for to, turns in FORMS.get(kind_of(p), ())
        if not gives_check(turned(pos, {sq: to}), pos) and keeps_a_move(sq, to)
    ]
