"""Immutable state, config and actions for the poker (No-Limit Texas Hold'em) engine."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal

from app.engine.core.rng import RngState
from app.engine.core.types import SeatId
from app.engine.events.modes import EventsMode
from app.engine.house import Account, Duel

# (small, big) per level (spec F2 §3.2); past the table each level doubles the previous one.
BLIND_LEVELS: tuple[tuple[int, int], ...] = (
    (10, 20),
    (15, 30),
    (25, 50),
    (50, 100),
    (75, 150),
    (100, 200),
    (150, 300),
    (200, 400),
    (300, 600),
    (400, 800),
    (600, 1200),
    (800, 1600),
    (1000, 2000),
)
MAX_SEATS = 6
MAX_HAND_LIMIT = 500
RECENT_HANDS = 3  # finished hands kept public, so a client stages every one of them
# The chaos hand (spec F2 §3.5): every player still in the match gets a card at hand 3 and then
# every 4 hands (7, 11, 15...), holding at most 2; a full hand gets nothing and spends no draw.
CARD_FIRST_HAND = 3
CARD_EVERY = 4
HAND_CAP = 2


def blinds_at(level: int) -> tuple[int, int]:
    """(small, big) of a 0-based level."""
    if level < len(BLIND_LEVELS):
        return BLIND_LEVELS[level]
    small, big = BLIND_LEVELS[-1]
    factor = 2 ** (level - len(BLIND_LEVELS) + 1)
    return small * factor, big * factor


class Phase(StrEnum):
    BETTING = "betting"
    HAND_END = "hand_end"  # transient inside apply(); never visible outside
    OVER = "over"


class Street(StrEnum):
    PREFLOP = "preflop"
    FLOP = "flop"
    TURN = "turn"
    RIVER = "river"


BOARD_SIZE = {Street.PREFLOP: 0, Street.FLOP: 3, Street.TURN: 4, Street.RIVER: 5}
NEXT_STREET = {Street.PREFLOP: Street.FLOP, Street.FLOP: Street.TURN, Street.TURN: Street.RIVER}


@dataclass(frozen=True, slots=True)
class PokerConfig:
    seats: int
    starting_chips: int = 1000
    hand_limit: int = 0  # 0 = no limit: play until one player has every chip
    hands_per_level: int = 10  # blind speed: slow 15, normal 10, turbo 5
    events_mode: EventsMode = EventsMode.OFF  # poker chaos is on (RANDOM) or off, nothing else
    # A run's fight and its bosses (F4 spec §6.3, §7). A room sets none of these:
    duel: Duel | None = None
    seat_chips: tuple[int, ...] = ()  # per seat, instead of starting_chips
    peek_every: int = 0  # hands between two in which the foe sees one of my cards (0 = never)
    gift_on_ask: bool = False  # each card I ask for deals one to the foe

    def __post_init__(self) -> None:
        if not 2 <= self.seats <= MAX_SEATS:
            raise ValueError(f"seats must be 2..{MAX_SEATS}")
        if self.starting_chips < 2 * BLIND_LEVELS[0][1]:
            raise ValueError("starting_chips must cover two big blinds")
        if not 0 <= self.hand_limit <= MAX_HAND_LIMIT:
            raise ValueError(f"hand_limit must be 0..{MAX_HAND_LIMIT}")
        if self.hands_per_level < 1:
            raise ValueError("hands_per_level must be positive")
        if self.events_mode not in (EventsMode.OFF, EventsMode.RANDOM):
            raise ValueError("poker chaos is either on (random) or off")
        if self.seat_chips and len(self.seat_chips) != self.seats:
            raise ValueError("seat_chips must have one entry per seat")
        if any(chips < 2 * BLIND_LEVELS[0][1] for chips in self.seat_chips):
            raise ValueError("every seat must cover two big blinds")
        if self.peek_every < 0:
            raise ValueError("peek_every counts from zero")
        if self.duel is not None:
            if not 0 <= self.duel.seat < self.seats:
                raise ValueError("a duel needs its player at the table")
            if self.events_mode is not EventsMode.RANDOM:
                raise ValueError("a duel is played with chaos cards")


@dataclass(frozen=True, slots=True)
class Stats:
    """Public per-match counts, built only from public actions (spec F2 §6.1)."""

    hands: int = 0  # hands dealt in
    vpip: int = 0  # hands with chips put in voluntarily before the flop
    pfr: int = 0  # hands with a raise before the flop
    showdowns: int = 0  # hands shown at a showdown


@dataclass(frozen=True, slots=True)
class Player:
    seat: SeatId
    chips: int  # behind: not in the pot yet
    eliminated: bool = False
    hole: tuple[str, ...] = ()  # secret: only the seat itself sees it
    folded: bool = False
    bet: int = 0  # put in during the current street
    invested: int = 0  # put in during the whole hand (side pots)
    acted: bool = False  # acted since the street's last full raise
    voluntary: bool = False  # counted for VPIP this hand
    raised_pre: bool = False  # counted for PFR this hand
    stats: Stats = field(default_factory=Stats)
    chaos_hand: tuple[str, ...] = ()  # secret: only the seat itself sees which cards
    wild: str | None = None  # this hand: the board card that is this seat's own wild (public)
    wild2: str | None = None  # this hand: a Coringa+'s second board card (public)
    pick: tuple[str, ...] = ()  # secret: a Três cartas+'s two cards, until the owner keeps one
    # secret, this hand: the deck index and code of each card a Raio-X showed this seat
    xray: tuple[tuple[int, str], ...] = ()

    @property
    def in_hand(self) -> bool:
        return bool(self.hole) and not self.folded

    @property
    def all_in(self) -> bool:
        return self.in_hand and self.chips == 0


@dataclass(frozen=True, slots=True)
class PublicAction:
    """One line of the hand's public history (blinds included)."""

    seat: SeatId
    kind: str  # small_blind | big_blind | fold | check | call | raise | all_in
    amount: int  # the seat's total bet for the street after the action
    street: Street
    timed_out: bool = False  # the server played it because the seat's clock ran out


@dataclass(frozen=True, slots=True)
class ShownHand:
    seat: SeatId
    cards: tuple[str, ...]  # 2, or 3 with Três cartas
    category: str
    best: tuple[str, ...]
    wild: str | None = None  # the seat's own wild, which it was evaluated with
    wild_as: str | None = None  # what that wild stood for in ``best`` (see HandValue.wild_as)
    wild2: str | None = None  # a Coringa+'s second wild
    wild2_as: str | None = None
    stepped: bool = False  # Degrau: it counted one category up (``category`` stays the real one)
    stepped_rank: str | None = None  # Degrau: the category it counted as (none above five)
    # Degrau, not upgraded: another shown hand held that category for real, so it ranked below it
    step_sank: bool = False


@dataclass(frozen=True, slots=True)
class PotResult:
    amount: int
    winners: tuple[SeatId, ...]
    eligible: tuple[SeatId, ...]
    shares: tuple[int, ...]  # what each winner took, aligned with winners (odd chips included)


@dataclass(frozen=True, slots=True)
class HandResult:
    """The public outcome of a finished hand (spec F2 §7.2). Folded cards never appear."""

    hand_no: int
    board: tuple[str, ...]
    inverted: bool
    shown: tuple[ShownHand, ...]
    pots: tuple[PotResult, ...]
    deltas: tuple[int, ...]
    eliminated: tuple[SeatId, ...]
    refunds: tuple[tuple[SeatId, int], ...] = ()  # Rede: (seat, chips back), as the facts say


@dataclass(frozen=True, slots=True)
class SpyMark:
    """One Espiã played this hand (one per seat: the same-type rule). Who spied whom is public."""

    spy: SeatId
    target: SeatId
    card: int  # secret: the index of the target's hole card the spy sees
    both: bool = False  # Espiã+: the spy sees both of them
    # secret: the codes the spy saw, as they were (a Troca afterwards does not change them)
    seen: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class ChaosPlay:
    """A chaos card played this hand. ``at`` is ``len(history)`` when it was played, so a seat
    can tell it already played one this turn."""

    card_id: str  # the base id, also for an upgraded card
    owner: SeatId
    street: Street
    at: int
    upgraded: bool = False


@dataclass(frozen=True, slots=True)
class Cap:
    """Mordaça (wave 1 spec §11.3): the table's bet after the action it went with. It holds until
    ``street`` ends, or until the hand ends for a Mordaça+ (``hand``), which lets later streets bet
    and raise up to it."""

    owner: SeatId
    amount: int
    street: Street
    hand: bool = False


@dataclass(frozen=True, slots=True)
class PokerState:
    config: PokerConfig
    phase: Phase
    hand_no: int
    button: SeatId
    players: tuple[Player, ...]
    deck: tuple[str, ...]  # this hand's shuffled deck; secret
    deck_pos: int
    board: tuple[str, ...]
    street: Street
    to_act: SeatId | None
    current_bet: int
    min_raise: int  # size of the street's last full raise (at least the big blind)
    blinds: tuple[int, int]  # this hand's (small, big)
    sb_seat: SeatId | None
    bb_seat: SeatId | None
    hand_start_chips: tuple[int, ...]
    history: tuple[PublicAction, ...]
    deck_rng: RngState
    draft_rng: RngState  # the cards dealt to the chaos hands
    secret_rng: RngState  # the card each Espiã sees
    # This hand's chaos; all of it ends with the hand.
    plays: tuple[ChaosPlay, ...] = ()
    spies: tuple[SpyMark, ...] = ()
    inverted: bool = False  # this hand's pots go to the weakest hand
    inverted_next: bool = False  # Mão invertida+: the next hand starts inverted too
    cap: Cap | None = None  # Mordaça: the most anyone may bet while it holds
    nets: tuple[tuple[SeatId, int], ...] = ()  # Rede: (seat, quarters back on a lost showdown)
    steps: tuple[tuple[SeatId, bool], ...] = ()  # Degrau: (seat, upgraded)
    last_hand: HandResult | None = None
    recent_hands: tuple[HandResult, ...] = ()  # the last RECENT_HANDS results, oldest first
    # A run's fight:
    house: Account | None = None
    peek: int | None = None  # this hand: which of my cards the foe sees


ActionKind = Literal[
    "fold",
    "check",
    "call",
    "raise",
    "all_in",
    "play_card",
    "pick_card",
    "ask_card",
    "take_card",
    "swap_cards",
    "timeout",
]


@dataclass(frozen=True, slots=True)
class Action:
    kind: ActionKind
    seat: SeatId
    amount: int = 0  # raise: the seat's total bet for the street
    index: int = 0  # play_card: which card of the seat's chaos hand; take_card: which on offer
    card: str = ""  # play_card: the board card a Coringa makes wild, or the hole card a Troca drops
    card2: str = ""  # play_card: a Coringa+'s second board card
    target: int = -1  # play_card: the seat an Espiã looks at
    gag: int = -1  # call, raise, all_in: the chaos-hand index of the Mordaça that goes with it
    pay: str = "debt"  # ask_card: what pays for it
    timed_out: bool = False  # set by the server's timeout only; parse_action never reads it
