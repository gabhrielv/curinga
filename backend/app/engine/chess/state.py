"""Immutable state, config and actions for the chess engine (spec F3 §3, §5)."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

from app.engine.chess.board import Position
from app.engine.core.rng import RngState
from app.engine.core.types import SeatId
from app.engine.events.modes import EventsMode
from app.engine.events.scheduler import SchedulerState

CHESS_CLOCK_STEPS = 20  # the chaos clock climbs 5% per quiet boundary (spec F3 §4.1)
CHESS_CLOCK_GRACE = 5  # and draws nothing at the first five boundaries
DEAL_EVERY = 15  # full moves between two cards dealt to each person (spec F3 §4.1)
HAND_MAX = 2  # a chess hand holds two cards; one more is lost


class Phase(StrEnum):
    PLAYING = "playing"
    OVER = "over"


class HandRule(StrEnum):
    """How chaos cards reach a hand in chess (spec F3 §4.1, the mockup's rule; no Draft)."""

    NONE = "none"
    DEAL = "deal"  # two people: one card at the start and one every 15 full moves, 2 at most
    ICE = "ice"  # a person facing the AI: one Ice card at the start, no more


@dataclass(frozen=True, slots=True)
class ChessConfig:
    clock_ms: int = 600_000  # per side; 0 = no clock
    increment_ms: int = 5_000
    white: SeatId | None = None  # the seat that plays white; None = drawn from the seed
    events_mode: EventsMode = EventsMode.OFF  # chess plays its chaos on (RANDOM) or OFF
    hand: HandRule = HandRule.NONE
    hand_seats: tuple[SeatId, ...] = ()  # the seats that get cards (people, never the AI)
    takeback_seats: tuple[SeatId, ...] = ()  # humans facing a bot: one takeback each
    draw_offers: bool = False  # only between two humans
    seats: int = 2

    def __post_init__(self) -> None:
        if self.seats != 2:
            raise ValueError("chess is played by two seats")
        if self.clock_ms < 0 or self.increment_ms < 0:
            raise ValueError("clock values must be non-negative")
        if self.white not in (None, 0, 1):
            raise ValueError("white must be seat 0 or 1")
        if self.events_mode not in (EventsMode.OFF, EventsMode.RANDOM):
            raise ValueError("chess plays its chaos on or off")
        if any(seat not in (0, 1) for seat in (*self.hand_seats, *self.takeback_seats)):
            raise ValueError("hand_seats and takeback_seats must name seats 0 or 1")


@dataclass(frozen=True, slots=True)
class Ply:
    """One move of the public history (spec F3 §5.4)."""

    color: int
    piece: str  # kind of the moved piece, before any promotion
    frm: int
    to: int  # the square played
    lands: int  # where the piece ended (one further after an Ice slide)
    board: tuple[int, ...]  # the position right after the move
    capture: str = ""  # kind taken, "" for none
    promotion: str = ""
    castle: str = ""  # "O-O" or "O-O-O"
    hint: str = ""  # the file or rank that tells two pieces apart
    check: bool = False
    mate: bool = False
    fork: tuple[int, ...] = ()  # squares the moved piece forks
    knocked: str = ""  # kind the Ice's slide knocked out on the landing square, "" for none


@dataclass(frozen=True, slots=True)
class Temp:
    """A piece the chaos changed for a while (Troca de papéis, Metamorfose): it goes back to
    ``kind`` (with ``extra`` grafted atoms) when the history reaches ``at`` plies."""

    uid: int
    kind: str
    extra: int
    at: int


@dataclass(frozen=True, slots=True)
class Swap:
    """One side's half of a Troca de papéis, waiting for the start of the other side's turn."""

    color: int
    rolls: tuple[int, int]
    at: int


@dataclass(frozen=True, slots=True)
class Offer:
    """A Metamorfose offer: the piece on ``square`` becomes ``kind`` (+ ``extra`` atoms) for
    ``turns`` of its owner's turns, or for good when ``turns`` is 0."""

    kind: str  # swap | upgrade | graft
    square: int
    to: str
    extra: int
    turns: int


@dataclass(frozen=True, slots=True)
class Result:
    winners: tuple[SeatId, ...]  # both seats on a draw
    reason: str  # checkmate | resign | time | forfeit | stalemate | repetition | fifty | material
    # | agreement | time_vs_material


@dataclass(frozen=True, slots=True)
class ChessState:
    config: ChessConfig
    phase: Phase
    pos: Position
    colors: tuple[int, int]  # the colour of seat 0 and of seat 1
    clocks: tuple[int, int]  # ms left per seat
    history: tuple[Ply, ...]
    seen: tuple[tuple[object, ...], ...]  # the repetition key of every position so far
    scheduler: SchedulerState
    hands: tuple[tuple[str, ...], tuple[str, ...]]  # chaos hands per seat
    events_rng: RngState
    deal_rng: RngState  # the cards dealt to the hands (the "draft" stream)
    secret_rng: RngState
    turn_facts: tuple[str, ...] = ()  # public fact names since the last boundary
    draw_offer: SeatId | None = None
    undo: ChessState | None = None  # the state before the last move of a takeback seat
    takebacks_used: tuple[SeatId, ...] = ()
    opening: tuple[str, str] | None = None  # (ECO, name) of the last named position reached
    result: Result | None = None
    # Chaos (spec F3 §4): what the cards left on the board, keyed by piece id and history length.
    burning: tuple[tuple[int, int], ...] = ()  # (piece id, plies at which the Lava takes it)
    burned: tuple[tuple[int, str], ...] = ()  # (colour, kind) of every piece the Lava took
    temps: tuple[Temp, ...] = ()
    swaps: tuple[Swap, ...] = ()
    offers: tuple[tuple[Offer, ...], tuple[Offer, ...]] = ((), ())  # pending, per seat
    offer_at: tuple[int, int] = (-1, -1)  # plies at which each seat gets its offers
    offer_rolls: tuple[int, ...] = ()
    offer_count: int = 3  # offers per seat: 4 for a Metamorfose+
    fog: tuple[SeatId, ...] = ()  # seats in the Fog
    fog_since: int = -1  # plies when the Fog came
    fog_board: tuple[int, ...] = ()  # the board as everyone last saw it before the Fog
    # Escudo: the next piece each seat moves gets shielded (the marks live in ``pos.shielded``)
    shield_next: tuple[bool, bool] = (False, False)
    # Pressa: each seat's next move is followed by a second one, which may capture if upgraded
    haste: tuple[bool, bool] = (False, False)
    haste_captures: tuple[bool, bool] = (False, False)
    hasting: SeatId | None = None  # the seat making the second move of its Pressa now
    hasted: int = 0  # first moves that kept the turn: the chaos counts plies by turn


ActionKind = Literal[
    "move",
    "metamorph",
    "play_card",
    "resign",
    "offer_draw",
    "accept_draw",
    "takeback",
    "flag",
    "forfeit",
]


@dataclass(frozen=True, slots=True)
class Action:
    kind: ActionKind
    seat: SeatId
    frm: int = -1
    to: int = -1
    promotion: str = ""
    index: int = 0  # a chaos card in my hand, or a Metamorfose offer
    elapsed_ms: int = 0  # set by the server from its own clock, never by a client
