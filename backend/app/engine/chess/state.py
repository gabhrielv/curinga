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
class Result:
    winners: tuple[SeatId, ...]  # both seats on a draw
    reason: str  # checkmate | resign | time | forfeit | stalemate | repetition | fifty | material
    # | agreement | time_vs_material


FOREVER = 1 << 30


@dataclass(frozen=True, slots=True)
class Offer:
    """One form a card offers for one piece."""

    square: int
    to: str  # the kind it would become
    turns: int  # for how many of its owner's turns; 0: for good


@dataclass(frozen=True, slots=True)
class Veil:
    """What hides one side's half from the other (Névoa)."""

    seat: SeatId  # who does not see
    since: int  # the moves made before it came: every later one of the hidden half is masked
    board: tuple[int, ...]  # the board as that seat last saw it
    burned: int = 0  # the pieces the Lava had taken by then


@dataclass(frozen=True, slots=True)
class Effect:
    """A chaos card on the board, announced or live (wave 1 spec §12). Time is counted in turns
    begun by either side (``ChessState.turns``), and both ends are the start of a turn of the
    side whose turns the card counts."""

    card_id: str  # always the base id
    owner: SeatId | None  # None: drawn by the table
    at: int  # the turn it starts at: announced until then
    until: int = FOREVER  # the turn it ends at
    upgraded: bool = False
    squares: tuple[int, ...] = ()  # what was picked, or drawn by the table
    uids: tuple[int, ...] = ()  # the pieces it marks
    data: tuple[int, ...] = ()  # the card's own; with it, the pieces marked are in another form
    offers: tuple[Offer, ...] = ()  # its player picks one of these before moving


@dataclass(frozen=True, slots=True)
class CardPlay:
    """A card as it entered the match, for the score book and the table."""

    card_id: str
    seat: SeatId | None  # None: the table drew it
    ply: int  # the moves made before it
    squares: tuple[int, ...] = ()
    upgraded: bool = False
    pieces: bool = False  # the squares were those of pieces, not ground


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
    fog: tuple[SeatId, ...] = ()  # seats in the Fog
    fog_since: int = -1  # plies when the Fog came
    fog_board: tuple[int, ...] = ()  # the board as everyone last saw it before the Fog
    # Rules version 11 (wave 1 spec §12): the ten cards.
    turns: int = 0  # turns begun by either side since the first (a Pressa's two moves are one)
    effects: tuple[Effect, ...] = ()
    played: tuple[str, ...] = ()  # the cards played this turn, by base id
    plays: tuple[CardPlay, ...] = ()
    chaos_steps: int = 0  # full moves the table has waited to draw
    last_drawn: str = ""  # the last card the table drew
    veils: tuple[Veil, ...] = ()
    began: ChessState | None = None  # this turn's start, for the takeback


ActionKind = Literal[
    "move",
    "play_card",
    "choose",
    "end_turn",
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
    index: int = 0  # a chaos card in my hand
    squares: tuple[int, ...] = ()  # what I picked for it
    elapsed_ms: int = 0  # set by the server from its own clock, never by a client
