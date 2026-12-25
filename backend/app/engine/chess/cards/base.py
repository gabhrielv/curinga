"""What a chess chaos card is (wave 1 spec §12.8).

A card describes itself: what it asks the player, how it changes the board's physics, for how
long, and what it does at each moment of a match. ``turns.py`` runs every card by these hooks and
nothing else in the game names one, so a new card is one more file in this folder and one more
line in its ``__init__``.

Everything has a default. The least a card writes is ``id``, ``rarity`` and ``change``.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any, ClassVar, Protocol

from app.engine.chess.board import Position, uid_of, with_kind
from app.engine.chess.movegen import Move
from app.engine.chess.state import FOREVER, ChessState, Effect
from app.engine.core.rng import Rng
from app.engine.core.types import Fact, SeatId
from app.engine.events.catalog import Rarity

Step = tuple[ChessState, tuple[Fact, ...]]


@dataclass(frozen=True, slots=True)
class Need:
    """What a card asks for when it is played: ``count`` squares among the options."""

    count: int = 0  # 0: it asks for nothing
    options: tuple[int, ...] = ()
    sets: tuple[tuple[int, ...], ...] | None = None  # the valid choices; None: any of the options
    suggest: tuple[int, ...] = ()

    @property
    def possible(self) -> bool:
        return len(self.options) >= self.count and self.sets != ()

    def allows(self, squares: tuple[int, ...]) -> bool:
        chosen = set(squares)
        return (
            len(squares) == len(chosen) == self.count
            and chosen <= set(self.options)
            and (self.sets is None or any(chosen == set(s) for s in self.sets))
        )


@dataclass(frozen=True, slots=True)
class Wish:
    """What a card is worth to the AI now, in centipawns, and the squares it would play it on."""

    gain: int
    squares: tuple[int, ...] = ()


class Reading(Protocol):
    """What a card may ask the AI that holds it (``bots/chess_cards.py``)."""

    pos: Position  # the board as this player sees it, with its turn begun
    color: int
    up: bool  # the card in hand is the upgraded one

    def best(self) -> int:
        """What the position is worth without the card."""

    def move(self) -> Move | None:
        """The move that goes with it."""

    def gain(self, card: ChessCard, squares: tuple[int, ...]) -> int:
        """How much more the best move is worth with the card played on these squares."""


@dataclass(slots=True)
class Glance:
    """A ``Reading`` of the board as it stands, with no search: enough for a card that only
    weighs squares."""

    pos: Position
    color: int
    up: bool = False

    def best(self) -> int:
        return 0

    def move(self) -> Move | None:
        return None

    def gain(self, card: ChessCard, squares: tuple[int, ...]) -> int:
        return 0


class ChessCard:
    id: ClassVar[str]
    rarity: ClassVar[Rarity]
    board: ClassVar[bool] = False  # it changes the board for both sides: the table may draw it
    at_once: ClassVar[bool] = True  # played from a hand it acts in this move, else a turn later
    terrain: ClassVar[bool] = False  # it covers squares: one such card at a time
    saves: ClassVar[bool] = False  # it may answer a checkmate
    uncovers: ClassVar[bool] = False  # its end may uncover a check on the side to move
    turns: ClassVar[int] = 0  # how many turns it lasts; 0: until something else ends it
    turns_up: ClassVar[int | None] = None  # the same for the upgraded card, when it differs

    # ---------------------------------------------------------------- before it is played
    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        """What it asks ``seat`` for (None: what the table may draw)."""
        return Need()

    def blocked(self, state: ChessState, seat: SeatId) -> str | None:
        """A reason of its own not to be played now, by code."""
        return None

    def draw(self, state: ChessState, rng: Rng) -> tuple[int, ...] | None:
        """What the table picks for it; None when it cannot be drawn now."""
        need = self.need(state, None, False)
        if not need.possible:
            return None
        if need.sets is not None:
            return need.sets[rng.randbelow(len(need.sets))]
        left = list(need.options)
        return tuple(sorted(left.pop(rng.randbelow(len(left))) for _ in range(need.count)))

    # ------------------------------------------------------------------- what it changes
    def change(self, pos: Position, effect: Effect) -> Position:
        """The board with the card acting on it, as its player's turn begins or goes on."""
        return pos

    def undo(self, pos: Position, effect: Effect) -> Position:
        """The board once the card is over."""
        return pos

    def carry(self, pos: Position, move: Move, up: bool) -> Position:
        """The board right after the move the card was played for, for one that acts through it."""
        return pos

    # --------------------------------------------------------------- moments of the match
    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step:
        return replace(state, pos=self.change(state.pos, effect)), ()

    def moved(self, state: ChessState, effect: Effect, move: Move, seat: SeatId) -> Step:
        """After each move while it is live."""
        return state, ()

    def chosen(self, state: ChessState, effect: Effect, index: int) -> Step:
        """Its player picked one of ``effect.offers``."""
        return drop(state, effect), ()

    def end(self, state: ChessState, effect: Effect) -> Step:
        return replace(state, pos=self.undo(state.pos, effect)), ()

    # -------------------------------------------------------------------- how long it lasts
    def until(self, at: int, up: bool) -> int:
        """The turn at whose start it ends, for a card that starts at ``at``."""
        turns = self.turns if not up or self.turns_up is None else self.turns_up
        return at + 2 * turns if turns else FOREVER

    def over(self, state: ChessState, effect: Effect) -> bool:
        """Is it done before its time? A card that marks pieces is, once none of them is left."""
        return bool(effect.uids) and all(square_of(state.pos, uid) < 0 for uid in effect.uids)

    # ------------------------------------------------------------------------ for the AI
    def reads(self, r: Reading, need: Need) -> Wish | None:
        """What the card is worth to the AI now; None: not worth a thought. By default, how much
        better its best move is with the card on the board, which is enough for any card whose
        whole effect is in ``change`` or ``carry`` and shows within a move or two."""
        return Wish(r.gain(self, need.suggest), need.suggest)


# ------------------------------------------------------------------ what the cards share
def square_of(pos: Position, uid: int) -> int:
    """Where a piece stands now, or -1 when it left the board."""
    return next((sq for sq, p in enumerate(pos.board) if p and uid_of(p) == uid), -1)


def turned(pos: Position, changes: dict[int, str]) -> Position:
    """The position with the pieces on these squares in another form."""
    board = list(pos.board)
    for sq, kind in changes.items():
        board[sq] = with_kind(board[sq], kind)
    return replace(pos, board=tuple(board))


def update(state: ChessState, effect: Effect, **changes: Any) -> tuple[ChessState, Effect]:
    new = replace(effect, **changes)
    effects = tuple(new if e == effect else e for e in state.effects)
    return replace(state, effects=effects), new


def drop(state: ChessState, effect: Effect) -> ChessState:
    return replace(state, effects=tuple(e for e in state.effects if e != effect))


def marked(state: ChessState) -> frozenset[int]:
    """The pieces some card holds in another form, or is about to: no other card changes them."""
    return frozenset(uid for e in state.effects if e.data or e.at > state.turns for uid in e.uids)
