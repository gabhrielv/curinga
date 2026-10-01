"""Immutable state, config and actions for the 21 (blackjack) engine."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal

from app.engine.core.rng import RngState
from app.engine.core.types import SeatId
from app.engine.events.draft import DraftState
from app.engine.events.scheduler import SchedulerState

MAX_DECKS = 8  # bounds the shoe built on every reshuffle


class EventsMode(StrEnum):
    OFF = "off"
    CHOSEN = "chosen"
    RANDOM = "random"
    DRAFT = "draft"


class Phase(StrEnum):
    BETTING = "betting"
    PLAYING = "playing"
    ROUND_END = "round_end"  # transient inside apply(); never visible outside
    DISCARDING = "discarding"
    OVER = "over"


@dataclass(frozen=True, slots=True)
class BlackjackConfig:
    seats: int
    total_rounds: int = 10
    starting_chips: int = 1000
    min_bet: int = 10
    max_bet: int = 500
    decks: int = 6
    reshuffle_at: float = 0.75
    events_mode: EventsMode = EventsMode.OFF
    chosen_events: tuple[str, ...] = ()
    initial_hands: tuple[tuple[str, ...], ...] = ()  # chaos cards per seat (room series)

    def __post_init__(self) -> None:
        if not 1 <= self.seats <= 6:
            raise ValueError("seats must be 1..6")
        if not 1 <= self.total_rounds <= 50:
            raise ValueError("total_rounds must be 1..50")
        if not 1 <= self.decks <= MAX_DECKS:
            raise ValueError(f"decks must be 1..{MAX_DECKS}")
        if not 0 < self.min_bet <= self.max_bet:
            raise ValueError("bets need 0 < min_bet <= max_bet")
        if self.starting_chips < self.min_bet:
            raise ValueError("starting_chips must cover the minimum bet")
        if not 0 < self.reshuffle_at <= 1:  # also rejects NaN
            raise ValueError("reshuffle_at must be in (0, 1]")
        if self.initial_hands and len(self.initial_hands) != self.seats:
            raise ValueError("initial_hands must have one entry per seat")


@dataclass(frozen=True, slots=True)
class PlayerHand:
    cards: tuple[str, ...]
    bet: int
    doubled: bool = False
    stood: bool = False
    from_split: bool = False
    split_aces: bool = False
    cursed_at: int | None = None  # index of the cursed card inside ``cards``
    bust_pending: bool = False  # busted with insurance available: waiting for a decision

    @property
    def cursed(self) -> bool:
        return self.cursed_at is not None


@dataclass(frozen=True, slots=True)
class Seat:
    seat: SeatId
    chips: int
    eliminated: bool = False
    bet: int | None = None
    hands: tuple[PlayerHand, ...] = ()
    insurance_uses: int = 0
    insurance_granted: bool = False
    chaos_hand: tuple[str, ...] = ()
    pending_discard: bool = False


@dataclass(frozen=True, slots=True)
class HandOutcome:
    cards: tuple[str, ...]
    bet: int
    total: int
    outcome: str  # blackjack | win | push | lose | bust
    cursed: bool
    delta: int


@dataclass(frozen=True, slots=True)
class SeatOutcome:
    seat: SeatId
    bet: int | None  # the initial bet of the betting phase (before a double or a split)
    delta: int
    hands: tuple[HandOutcome, ...]


@dataclass(frozen=True, slots=True)
class RoundResult:
    """The public outcome of a settled round (the hole card is revealed at settlement)."""

    round_no: int
    deltas: tuple[int, ...]  # chips won/lost per seat in the last round
    dealer_cards: tuple[str, ...]
    dealer_total: int
    dealer_busted: bool
    dealer_natural: bool
    seats: tuple[SeatOutcome, ...]


@dataclass(frozen=True, slots=True)
class BlackjackState:
    config: BlackjackConfig
    phase: Phase
    round_no: int
    seats: tuple[Seat, ...]
    dealer: tuple[str, ...]
    dealer_revealed: bool
    shoe: tuple[str, ...]
    shoe_pos: int
    turn: tuple[SeatId, int] | None
    scheduler: SchedulerState
    draft: DraftState
    deck_rng: RngState
    events_rng: RngState
    draft_rng: RngState
    secret_rng: RngState  # hidden event values (e.g. where the cursed card sits)
    curse_index: int | None = None  # shoe position of the cursed card; secret
    round_facts: tuple[str, ...] = ()  # fact names since the last boundary (for on_fact triggers)
    last_round: RoundResult | None = None
    draft_awards: tuple[tuple[SeatId, str], ...] = field(default_factory=tuple)


ActionKind = Literal[
    "bet",
    "hit",
    "stand",
    "double",
    "split",
    "use_insurance",
    "accept_bust",
    "play_card",
    "discard_card",
    "timeout",
]


@dataclass(frozen=True, slots=True)
class Action:
    kind: ActionKind
    seat: SeatId
    amount: int = 0  # bet
    index: int = 0  # play_card / discard_card
