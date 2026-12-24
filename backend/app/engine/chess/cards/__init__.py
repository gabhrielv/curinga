"""The chess chaos cards: one file each, listed here (wave 1 spec §12.8)."""

from __future__ import annotations

from app.engine.chess.cards.base import ChessCard, Need, Step
from app.engine.chess.cards.coronation import Coronation
from app.engine.chess.cards.fog import Fog
from app.engine.chess.cards.haste import Haste
from app.engine.chess.cards.ice import Ice
from app.engine.chess.cards.lava import Lava
from app.engine.chess.cards.metamorphosis import Metamorphosis
from app.engine.chess.cards.mutation import Mutation
from app.engine.chess.cards.role_swap import RoleSwap
from app.engine.chess.cards.sand import Sand
from app.engine.chess.cards.shield import Shield
from app.engine.chess.cards.wall import Wall

CHESS_DECK: tuple[ChessCard, ...] = (
    Lava(),
    Ice(),
    Wall(),
    Coronation(),
    RoleSwap(),
    Shield(),
    Haste(),
    Mutation(),
    Metamorphosis(),
    Fog(),
    Sand(),
)

__all__ = ["CHESS_DECK", "ChessCard", "Need", "Step"]
