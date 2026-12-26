"""The fifteen events (F4 spec §9): a scene with two or three choices, one of which never costs
money. A new event is one more entry; what it says is the screen's.

A choice that opens a contract is paid for with the signature, so declining it is free.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity
from app.engine.run import negotiation
from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS, STYLES, Gain, draw_benefits
from app.engine.run.difficulty import SHELF
from app.engine.run.signed import (
    asks_something,
    creditor_of,
    gain,
    limit_of,
    promise,
    stripped,
)
from app.engine.run.state import Deal, RunAction, RunState

Effect = Callable[[RunState, Rng, RunAction], RunState]
Pick = tuple[int, int | None]  # a deal, and another when the choice is about two
Picks = Callable[[RunState], Sequence[Pick]]


@dataclass(frozen=True, slots=True)
class Choice:
    id: str
    fichas: int = 0
    debt: int = 0
    effect: Effect | None = None
    picks: Picks | None = None  # the deals it may be about; none, and it is closed
    contract: tuple[Rarity, ...] = ()  # it negotiates a deal of these rarities
    free: bool = False  # and nothing is asked in exchange
    allowed: Callable[[RunState], bool] | None = None


LEAVE = Choice("leave")


@dataclass(frozen=True, slots=True)
class Event:
    id: str
    choices: tuple[Choice, ...]
    acts: tuple[int, ...] = (1, 2, 3)
    opens: Callable[[RunState, Rng], dict[str, Any]] | None = None  # what is on the table already


# ------------------------------------------------------------------ what some of them do
def _waits(name: str) -> Effect:
    return lambda run, rng, action: promise(run, name)


def _roll(run: RunState, rng: Rng, action: RunAction) -> RunState:
    return gain(run, Gain(fichas=10_000)) if rng.randbelow(2) else run


_ABOVE = {Rarity.COMMON: Rarity.RARE, Rarity.RARE: Rarity.LEGENDARY}


def _tradable(run: RunState) -> list[Pick]:
    return [(deal.uid, None) for deal in run.deals if BENEFITS[deal.benefit].rarity in _ABOVE]


def _trade(run: RunState, rng: Rng, action: RunAction) -> RunState:
    mine = _deal(run, action.deal)
    rarity = BENEFITS[mine.benefit].rarity
    assert rarity is not None
    offered = negotiation.negotiate(run, rarities=(_ABOVE[rarity],), gives=mine.uid)
    return offered or run


def _reflections(run: RunState) -> list[Pick]:
    """From each deal with a style to each one without, where it would do something."""
    return [
        (frm.uid, to.uid)
        for frm in run.deals
        for to in run.deals
        if frm.style is not None
        and to.style is None
        and (asks_something(to) or not STYLES[frm.style].clears_price)
    ]


def _reflect(run: RunState, rng: Rng, action: RunAction) -> RunState:
    frm, to = _deal(run, action.deal), _deal(run, action.other)
    assert frm.style is not None
    price = None if STYLES[frm.style].clears_price else to.price
    dressed = replace(to, price=price, style=frm.style, bought=frm.bought)
    bare = replace(frm, style=None, bought=False)
    changed = {frm.uid: bare, to.uid: dressed}
    return replace(run, deals=tuple(changed.get(deal.uid, deal) for deal in run.deals))


def _confiscate(run: RunState, rng: Rng, action: RunAction) -> RunState:
    if not run.deals:
        return run
    lost = run.deals[rng.randbelow(len(run.deals))]
    # it may have held the limit up: then the run goes on above it, until the next defeat
    return replace(run, deals=tuple(deal for deal in run.deals if deal != lost))


def _with_a_price(run: RunState) -> list[Pick]:
    return [(deal.uid, None) for deal in run.deals if asks_something(deal)]


def _wash(run: RunState, rng: Rng, action: RunAction) -> RunState:
    return replace(run, deals=tuple(stripped(d) if d.uid == action.deal else d for d in run.deals))


def _his_case(run: RunState, rng: Rng) -> dict[str, Any]:
    owned = {deal.benefit for deal in run.deals}
    drawn = draw_benefits(rng, 1, owned, creditor_of(run).slots)
    if not drawn:
        return {"benefit": None, "cost": 0}
    rarity = BENEFITS[drawn[0]].rarity
    assert rarity is not None
    return {"benefit": drawn[0], "cost": SHELF[rarity] // 2}


def _can_buy(run: RunState) -> bool:
    return run.paper["benefit"] is not None and run.fichas >= run.paper["cost"]


def _buy(run: RunState, rng: Rng, action: RunAction) -> RunState:
    return negotiation.contract(run, run.paper["benefit"], cost=run.paper["cost"])


def _read(run: RunState, rng: Rng, action: RunAction) -> RunState:
    return replace(run, read_act=run.act)


def _next_boss(run: RunState, rng: Rng) -> dict[str, Any]:
    boss = BOSSES[run.bosses[run.act]]
    return {"boss": {"id": boss.id, "game": boss.game}}


def _swap_boss(run: RunState, rng: Rng, action: RunAction) -> RunState:
    now = run.bosses[run.act]
    others = [b.id for b in BOSSES.values() if b.act == run.act + 1 and b.id != now]
    bosses = list(run.bosses)
    bosses[run.act] = others[rng.randbelow(len(others))]
    return replace(run, bosses=tuple(bosses))


def _deal(run: RunState, uid: int | None) -> Deal:
    return next(deal for deal in run.deals if deal.uid == uid)


_ALL = (
    Event("tired_dealer", (Choice("take", fichas=8000, effect=_waits("foe_card")), LEAVE)),
    Event("dice", (Choice("bet", fichas=-5000, effect=_roll), LEAVE)),
    Event("loan", (Choice("take", fichas=15_000, debt=20_000), LEAVE)),
    Event("accountant", (Choice("pay", fichas=-6000, debt=-10_000), LEAVE)),
    Event(
        "drawer",
        (
            Choice("common", contract=(Rarity.COMMON,)),
            Choice("rare", debt=6000, contract=(Rarity.RARE,)),
            LEAVE,
        ),
    ),
    Event("collector", (Choice("trade", effect=_trade, picks=_tradable), LEAVE)),
    Event("mirror", (Choice("pass", effect=_reflect, picks=_reflections), LEAVE)),
    Event("safe", (Choice("take", fichas=12_000, debt=8000), LEAVE)),
    Event("inspector", (Choice("lose", effect=_confiscate), Choice("pay", fichas=-6000))),
    Event("blind_bet", (Choice("take", effect=_waits("blind_bet")), LEAVE)),
    Event("altar", (Choice("sign", debt=12_000, contract=(Rarity.RARE,), free=True), LEAVE)),
    Event(
        "fountain",
        (
            Choice("drink", debt=-5000),
            Choice("wash", debt=3000, effect=_wash, picks=_with_a_price),
            LEAVE,
        ),
    ),
    Event(
        "peddler",
        (
            Choice(
                "buy",
                effect=_buy,
                allowed=_can_buy,
            ),
            LEAVE,
        ),
        opens=_his_case,
    ),
    Event("torn_map", (Choice("read", effect=_read), Choice("sell", fichas=5000))),
    Event(
        "wandering_teller",
        (Choice("swap", effect=_swap_boss), LEAVE),
        acts=(1, 2),
        opens=_next_boss,
    ),
)
EVENTS: Mapping[str, Event] = {event.id: event for event in _ALL}


def events_of(act: int) -> tuple[str, ...]:
    return tuple(event.id for event in EVENTS.values() if act in event.acts)


# ------------------------------------------------------------------ meeting one
def paper_of(run: RunState, event: str, rng: Rng) -> dict[str, Any]:
    """What lies on the desk as this event begins."""
    opens = EVENTS[event].opens
    return {"event": event, **(opens(run, rng) if opens is not None else {})}


def legal(run: RunState) -> list[RunAction]:
    out = []
    for index, choice in enumerate(EVENTS[run.paper["event"]].choices):
        if not _affordable(run, choice) or (choice.allowed is not None and not choice.allowed(run)):
            continue
        picks = [(None, None)] if choice.picks is None else choice.picks(run)
        out += [RunAction("choose", index=index, deal=a, other=b) for a, b in picks]
    return out


def _affordable(run: RunState, choice: Choice) -> bool:
    if run.fichas + choice.fichas < 0:
        return False
    if choice.debt < 0:
        return run.debt > 0
    return choice.debt == 0 or run.debt + choice.debt <= limit_of(run)


def choose(run: RunState, action: RunAction, rng: Rng) -> RunState:
    """The run after this choice: a contract on the desk, or still at the event, now over."""
    assert action.index is not None
    choice = EVENTS[run.paper["event"]].choices[action.index]
    if choice.contract:
        offered = negotiation.negotiate(
            run, rarities=choice.contract, free=choice.free, debt=choice.debt
        )
        return offered or run
    run = gain(run, Gain(debt=choice.debt, fichas=choice.fichas))
    return run if choice.effect is None else choice.effect(run, rng, action)
