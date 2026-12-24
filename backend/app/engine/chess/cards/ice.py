"""Gelo: it holds the pieces it forms under, and whoever stops on it slides one square more."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position, color_of
from app.engine.chess.cards.ground import Ground
from app.engine.chess.movegen import legal_moves
from app.engine.chess.state import Effect
from app.engine.events.catalog import Rarity


class Ice(Ground):
    id = "chess.ice"
    rarity = Rarity.COMMON
    turns = 4

    def change(self, pos: Position, effect: Effect) -> Position:
        """It never leaves the side to move without a move: then that side's pieces stay free."""
        squares = frozenset(effect.squares)
        held = frozenset(sq for sq in squares if pos.board[sq])
        pos = replace(pos, ice=pos.ice | squares, locked=pos.locked | held)
        if held and not legal_moves(pos):
            mine = frozenset(sq for sq in held if color_of(pos.board[sq]) == pos.turn)
            pos = replace(pos, locked=pos.locked - mine)
        return pos

    def undo(self, pos: Position, effect: Effect) -> Position:
        squares = frozenset(effect.squares)
        return replace(pos, ice=pos.ice - squares, locked=pos.locked - squares)
