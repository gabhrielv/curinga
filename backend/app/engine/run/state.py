"""The run's own state (F4 spec §6, §10.3): plain data, read by the deals and changed by the
rules alone."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import asdict, dataclass, field, fields
from enum import StrEnum
from typing import Any, Literal

from app.engine.core.rng import RngState
from app.engine.run.difficulty import START_FICHAS

StopKind = Literal["fight", "elite", "event", "shop", "rest", "boss"]
FIGHTS: tuple[StopKind, ...] = ("fight", "elite", "boss")
GAMES = ("blackjack", "poker", "chess")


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
class Rivals:
    """How strong the other side of a fight is."""

    cards: int  # chaos cards each starts with; one beyond the third upgrades another instead
    upgraded: int = 0
    harder: int = 0  # how many times fights were made harder (A2, the Infinito)


@dataclass(frozen=True, slots=True)
class RunState:
    creditor: str
    ascension: int = 0
    infinite: int = 0
    act: int = 1
    stops: tuple[Stop, ...] = ()
    path: tuple[str, ...] = ()  # the stops I have been to in this act
    lost: tuple[str, ...] = ()  # those of them where I lost the fight
    bosses: tuple[str, ...] = ()  # one per act
    debt: int = 0
    fichas: int = START_FICHAS
    limit_bonus: int = 0
    deals: tuple[Deal, ...] = ()
    next_uid: int = 1
    phase: RunPhase = RunPhase.BLESSING
    # Plain JSON data, both of them:
    paper: Mapping[str, Any] = field(default_factory=dict)  # what lies on the desk in this phase
    settled: Mapping[str, Any] = field(default_factory=dict)  # the last fight's account
    won: bool = False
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
    deals_due: int = 0  # negotiations still to come once the desk is clear
    read_act: int = 0  # the act whose torn map I read: its events have names
    complications: tuple[str, ...] = ()  # the Infinito's
    off: tuple[int, ...] = ()  # deals that do nothing in this act, by uid
    streams: Mapping[str, RngState] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class RunAction:
    kind: str
    index: int | None = None
    stop: str | None = None
    deal: int | None = None  # a deal's uid
    other: int | None = None  # another's, for a choice about two
    style: str | None = None
    amount: int | None = None
    report: FightReport | None = None  # of "fight_over", which only the server sends


# ------------------------------------------------------------------ to JSON and back
def to_json(state: RunState) -> dict[str, Any]:
    data = {f.name: getattr(state, f.name) for f in fields(state)}
    data["phase"] = state.phase.value
    data["stops"] = [asdict(stop) for stop in state.stops]
    data["deals"] = [asdict(deal) for deal in state.deals]
    data["streams"] = {
        name: [stream.key.hex(), stream.counter, stream.buffer.hex()]
        for name, stream in state.streams.items()
    }
    return data


def _streams(data: Mapping[str, Any]) -> dict[str, RngState]:
    return {
        name: RngState(bytes.fromhex(key), counter, bytes.fromhex(buffer))
        for name, (key, counter, buffer) in data.items()
    }


_FROM_JSON: Mapping[str, Callable[[Any], Any]] = {
    "phase": RunPhase,
    "stops": lambda stops: tuple(Stop(**{**_of(Stop, s), "to": tuple(s["to"])}) for s in stops),
    "deals": lambda deals: tuple(Deal(**_of(Deal, deal)) for deal in deals),
    "streams": _streams,
    **dict.fromkeys(
        ("path", "lost", "bosses", "styles_bought", "waiting", "complications", "off"), tuple
    ),
}


def _of(kind: Any, data: Mapping[str, Any]) -> dict[str, Any]:
    """The fields this version has. One the data lacks, saved before it existed, takes its default,
    and one that is gone is ignored."""
    return {f.name: data[f.name] for f in fields(kind) if f.name in data}


def from_json(data: Mapping[str, Any]) -> RunState:
    mine = _of(RunState, data)
    return RunState(**{name: _FROM_JSON.get(name, _same)(value) for name, value in mine.items()})


def _same(value: Any) -> Any:
    return value


def action_to_json(action: RunAction) -> dict[str, Any]:
    """Only what the action says."""
    return {name: value for name, value in asdict(action).items() if value is not None}


def action_from_json(data: Mapping[str, Any]) -> RunAction:
    report = data.get("report")
    return RunAction(**{**data, "report": report and FightReport(**report)})
