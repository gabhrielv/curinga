"""Immutable state, config and actions for the 21 (blackjack) engine."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Literal

from app.engine.core.rng import RngState
from app.engine.core.types import SeatId
from app.engine.events.catalog import ActiveEvent
from app.engine.events.draft import DraftState
from app.engine.events.modes import EventsMode as EventsMode  # re-exported for the 21
from app.engine.house import Account, Duel

MAX_DECKS = 8  # bounds the shoe built on every reshuffle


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
    min_bet: int = 10  # a bet goes from here up to the seat's chips
    decks: int = 6
    reshuffle_at: float = 0.75
    events_mode: EventsMode = EventsMode.OFF
    chosen_events: tuple[str, ...] = ()
    initial_hands: tuple[tuple[str, ...], ...] = ()  # chaos cards per seat (room series)
    # A run's fight and its bosses (F4 spec §6.3, §7). A room sets none of these:
    duel: Duel | None = None
    seat_chips: tuple[int, ...] = ()  # per seat, instead of starting_chips
    min_bet_doubles_every: int = 0  # rounds (0 = never)
    dealer_offset: int = 4  # the dealer stands this far under the limit
    limit_moves_every: int = 0  # rounds between two rounds with a limit of 19 or 25 (0 = never)

    def __post_init__(self) -> None:
        if not 1 <= self.seats <= 6:
            raise ValueError("seats must be 1..6")
        if not 1 <= self.total_rounds <= 50:
            raise ValueError("total_rounds must be 1..50")
        if not 1 <= self.decks <= MAX_DECKS:
            raise ValueError(f"decks must be 1..{MAX_DECKS}")
        if self.min_bet <= 0:
            raise ValueError("min_bet must be positive")
        if self.starting_chips < self.min_bet:
            raise ValueError("starting_chips must cover the minimum bet")
        if not 0 < self.reshuffle_at <= 1:  # also rejects NaN
            raise ValueError("reshuffle_at must be in (0, 1]")
        if self.initial_hands and len(self.initial_hands) != self.seats:
            raise ValueError("initial_hands must have one entry per seat")
        if self.seat_chips and len(self.seat_chips) != self.seats:
            raise ValueError("seat_chips must have one entry per seat")
        if any(chips < self.min_bet for chips in self.seat_chips):
            raise ValueError("every seat must cover the minimum bet")
        if min(self.min_bet_doubles_every, self.dealer_offset, self.limit_moves_every) < 0:
            raise ValueError("a boss's rule counts from zero")
        if self.duel is not None:
            if not 0 <= self.duel.seat < self.seats or self.seats < 2:
                raise ValueError("a duel needs its player and a rival")
            if self.events_mode is not EventsMode.RANDOM or self.initial_hands:
                raise ValueError("a duel has every card, and its hands come from the house")


@dataclass(frozen=True, slots=True)
class ChaosPlay:
    """A chaos card played this round. Public: what it showed its owner is not
    here."""

    card_id: str  # the base id, also for an upgraded card
    seat: SeatId
    params: Mapping[str, Any] = field(default_factory=dict)
    hand: int | None = None  # which hand of its owner it is for (None: the table or the seat)
    upgraded: bool = False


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
    drew: bool = False  # took a card after the deal; the bust insurance keeps it
    surrendered: bool = False  # Bandeira branca: gave the hand up for half its bet
    busted: bool = False  # out for good, whatever the limit becomes later
    # What chaos cards left on this hand (a split leaves them on its first half):
    gala: int = 1  # Rodada de gala: what its win is multiplied by
    five_pays: int = 0  # Regra dos cinco: what five cards win per chip (0 = off)
    jokers_due: int = 0  # Curinga: how many of its next cards are jokers
    insured: int = 0  # Seguro de estouro+: busts it may still drop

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
    chaos_hand: tuple[str, ...] = ()
    pending_discard: bool = False
    # Carta amaldiçoada+: the extra bet the dealer's cursed card owes this seat this round.
    # Secret until the round settles: it says the dealer's hole card may be the cursed one.
    curse_bonus: int = 0
    # This round only:
    sees_hole: bool = False  # Carta virada
    next_seen: int | None = None  # Carta virada+: the shoe position this seat was shown; secret
    free_split: bool = False  # Divisão livre: any two cards split, up to 4 hands
    split_aces_play: bool = False  # Divisão livre+: a split ace draws on


@dataclass(frozen=True, slots=True)
class HandOutcome:
    cards: tuple[str, ...]
    bet: int
    total: int
    outcome: str  # blackjack | win | push | lose | bust | surrender | five_card
    cursed: bool
    delta: int
    doubled: bool = False
    cursed_at: int | None = None
    toll: int = 0  # the extra bet the cursed card took, before the seat's delta is clamped
    jokers: tuple[int, ...] = ()  # what each Curinga joker in ``cards`` counted
    multiplier: int = 1  # Rodada de gala: this hand's win paid this many times over


@dataclass(frozen=True, slots=True)
class SeatOutcome:
    seat: SeatId
    bet: int | None  # the initial bet of the betting phase (before a double or a split)
    delta: int
    hands: tuple[HandOutcome, ...]
    bonus: int = 0  # Carta amaldiçoada+ paid by the dealer's cursed card (already in delta)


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
    dealer_peeked: bool = False  # the upcard could make a natural
    plays: tuple[ChaosPlay, ...] = ()  # the chaos cards played in the round
    target: int = 21  # the limit it was settled by, and what the dealer stood on
    dealer_threshold: int = 17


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
    active: tuple[ActiveEvent, ...]  # the collective cards at work, oldest first
    draft: DraftState
    deck_rng: RngState
    events_rng: RngState
    draft_rng: RngState
    secret_rng: RngState  # hidden event values (e.g. where the cursed card sits)
    curse_index: int | None = None  # shoe position of the cursed card; secret
    last_round: RoundResult | None = None
    draft_awards: tuple[tuple[SeatId, str], ...] = field(default_factory=tuple)
    plays: tuple[ChaosPlay, ...] = ()  # the chaos cards played this round, in order
    # A run's fight:
    house: Account | None = None
    table_target: int = 21  # this round's limit before any card
    next_target: int | None = None  # the next round's, once announced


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
    "ask_card",
    "take_card",
    "swap_cards",
    "timeout",
]


@dataclass(frozen=True, slots=True)
class Action:
    kind: ActionKind
    seat: SeatId
    amount: int = 0  # bet
    index: int = 0  # play_card / discard_card / take_card
    choice: int = 0  # play_card: the pick a card asks for (0 = none)
    hand: int = -1  # play_card: which of my hands the card is for (-1 = none named)
    pay: str = "debt"  # ask_card: what pays for it
