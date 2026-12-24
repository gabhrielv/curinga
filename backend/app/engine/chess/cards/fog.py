"""Névoa: my half of the board is hidden from the other side during its next reply, from this
move on."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import VALUES, kind_of
from app.engine.chess.cards.base import ChessCard, Need, Reading, Step, Wish
from app.engine.chess.cards.ground import moves_of
from app.engine.chess.movegen import CAPTURE, make
from app.engine.chess.sight import HALF
from app.engine.chess.state import ChessState, Effect, Veil
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity

UNSEEN = 40  # what each point a hidden threat may win is worth to the AI, in centipawns


class Fog(ChessCard):
    id = "chess.fog"
    rarity = Rarity.RARE
    turns = 1
    turns_up = 2

    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        assert effect.owner is not None  # a personal card
        veil = Veil(1 - effect.owner, len(state.history), state.pos.board, len(state.burned))
        return replace(state, veils=(*state.veils, veil)), ()

    def end(self, state: ChessState, effect: Effect) -> Step:
        return replace(state, veils=tuple(v for v in state.veils if v.seat == effect.owner)), ()

    def reads(self, r: Reading, need: Need) -> Wish | None:
        """When my move makes a threat from my own half: unseen, it is likely to be carried out."""
        move = r.move()
        if move is None or move.lands not in HALF[r.color]:
            return None
        after = make(r.pos, move)
        mine = VALUES[kind_of(after.board[move.lands])]
        threats = [
            VALUES[kind_of(after.board[m.to])] - mine
            for m in moves_of(after, r.color)
            if m.frm == move.lands and m.flags & CAPTURE and after.board[m.to]
        ]
        gain = max(threats, default=0)
        return Wish(UNSEEN * gain) if gain > 0 else None
