"""What a seat sees of the board (Névoa, spec F3 §4.7). A seat behind a veil does not see the other
side's pieces on that side's own half. Whatever is shown or offered to a seat is worked out from
here, so that nothing it reads tells where a hidden piece is."""

from __future__ import annotations

from collections.abc import Sequence

from app.engine.chess.board import color_of
from app.engine.chess.state import ChessState, Phase, Veil
from app.engine.core.types import SeatId

# Each colour's half of the board: what the Fog hides of that colour. White: ranks 1-4; black: 5-8.
HALF = (frozenset(range(32, 64)), frozenset(range(0, 32)))
# The squares a seat in the Fog may name for a card, by its own colour: its first three ranks. On
# the fourth, a square refused beside a hidden king would tell where the king stands.
CLEAR = (frozenset(range(40, 64)), frozenset(range(0, 24)))
EVERYWHERE = frozenset(range(64))


def veil_of(state: ChessState, seat: SeatId | None) -> Veil | None:
    """The veil over this seat's eyes; the end of the match lifts it."""
    if state.phase is not Phase.PLAYING:
        return None
    return next((veil for veil in state.veils if veil.seat == seat), None)


def hidden_from(state: ChessState, seat: SeatId | None) -> int | None:
    """The colour whose half this seat does not see, or None."""
    return None if seat is None or veil_of(state, seat) is None else 1 - state.colors[seat]


def unseen(board: Sequence[int], sq: int, hidden: int | None) -> bool:
    """Is the piece on ``sq`` one the Fog hides: the hidden colour's, on its own half?"""
    p = board[sq]
    return hidden is not None and bool(p) and color_of(p) == hidden and sq in HALF[hidden]


def masked(board: Sequence[int], hidden: int | None) -> tuple[int, ...]:
    if hidden is None:
        return tuple(board)
    return tuple(0 if unseen(board, sq, hidden) else p for sq, p in enumerate(board))


def seen_board(state: ChessState, seat: SeatId | None) -> tuple[int, ...]:
    return masked(state.pos.board, hidden_from(state, seat))


def nameable(state: ChessState, seat: SeatId | None) -> frozenset[int]:
    """The empty squares this seat may pick for a card, as far as the Fog goes."""
    hidden = hidden_from(state, seat)
    return EVERYWHERE if hidden is None else CLEAR[1 - hidden]
