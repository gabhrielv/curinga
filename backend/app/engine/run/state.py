"""The run's own state (F4 spec §6, §10.3): plain data, read by the deals and changed by the
rules alone."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Literal

from app.engine.core.rng import RngState

StopKind = Literal["fight", "elite", "event", "shop", "rest", "boss"]
FIGHTS: tuple[StopKind, ...] = ("fight", "elite", "boss")
GAMES = ("blackjack", "poker", "chess")
START_FICHAS = 5000


@dataclass(frozen=True, slots=True)
class Stop:
    """One place of an act's map."""

    id: str  # "{floor}-{column}", or "boss"
    floor: int  # from 1; the boss is past the last one
    column: int
    kind: StopKind
    game: str | None = None  # of a fight or an elite
    foe: int = 0  # 0 to 2: who sits there (at poker, how they play)
    event: str | None = None
    to: tuple[str, ...] = ()  # the stops it leads to


class RunPhase(StrEnum):
    BLESSING = "blessing"  # one of three, before the first map
    MAP = "map"  # choosing where to go
    FIGHT = "fight"
    LOST_FIGHT = "lost_fight"  # a fight that may be played again as if it had not happened
    DEAL = "deal"  # negotiating
    SHOP = "shop"
    REST = "rest"
    EVENT = "event"
    SHARE = "share"  # the boss is beaten: what to take from it
    OVER = "over"


@dataclass(frozen=True, slots=True)
class Deal:
    """What I signed: a benefit, what I pay for it, and how it is written."""

    uid: int
    benefit: str
    price: str | None = None
    style: str | None = None
    bought: bool = False  # the style was paid for, not luck


@dataclass(frozen=True, slots=True)
class FightReport:
    """What a finished fight tells the run."""

    result: Literal["win", "draw", "lose"]
    debt: int  # when it ended, the steps not reached still to take off
    limit: int
    asked: int  # cards asked for
    steps: int  # of the ruler
    left: int = 0  # cards never played
    purse: int | None = None  # the Fichas left, when they could pay for cards
    loyal: int | None = None


@dataclass(frozen=True, slots=True)
class ShopTerms:
    percent: int = 100  # what everything costs
    offers: int = 3  # deals on the shelf
    style_extra: int = 0  # more for each style, at a rest


@dataclass(frozen=True, slots=True)
class RunState:
    creditor: str
    ascension: int = 0
    infinite: int = 0
    act: int = 1
    stops: tuple[Stop, ...] = ()
    path: tuple[str, ...] = ()  # the stops I have been to in this act
    boss: str = ""
    debt: int = 0
    fichas: int = START_FICHAS
    limit_bonus: int = 0
    deals: tuple[Deal, ...] = ()
    next_uid: int = 1
    phase: RunPhase = RunPhase.BLESSING
    paper: Mapping[str, Any] = field(default_factory=dict)  # what lies on the desk
    # The fight at hand, for a boss played again:
    attempt: int = 0
    asked: int = 0
    steps: int = 0
    # Counters of the deals:
    loyal: int = 0  # cards asked since the last free one
    defeats_in_act: int = 0
    shortcuts_used: int = 0  # in this act
    styles_bought: tuple[str, ...] = ()  # in the run
    replays_used: int = 0
    waiting: tuple[str, ...] = ()  # what the next fight or shop still owes (``deals/waiting.py``)
    streams: Mapping[str, RngState] = field(default_factory=dict)
