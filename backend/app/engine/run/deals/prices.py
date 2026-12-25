"""The twenty-five prices: what a deal asks in exchange (F4 spec §5.3). A new one is one more
entry; it is worth about a quarter of a benefit and never changes the rules of a game."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace

from app.engine.house import HouseTerms
from app.engine.run.deals.base import (
    NOTHING,
    Gain,
    Lever,
    LossHook,
    StopHook,
    Term,
    priced,
    selling,
    steps,
    weighing,
)
from app.engine.run.state import FIGHTS, FightReport, RunState, Stop, StopKind

CARD, STEPS, WIN, LOSS, DEBT = Lever.CARD, Lever.STEPS, Lever.WIN, Lever.LOSS, Lever.DEBT
Kinds = tuple[StopKind, ...]
ELITE: Kinds = ("elite",)
BOSS: Kinds = ("boss",)
EVENT: Kinds = ("event",)
ANY_DEFEAT: Kinds = ("fight", "elite")


def _only_commons_first(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
    return replace(terms, first_common=True)


def _cards_left(run: RunState, stop: Stop, report: FightReport) -> Gain:
    return Gain(debt=500 * report.left)


def _defeat(more: int, at: Kinds = ANY_DEFEAT) -> LossHook:
    return lambda run, stop, amount: more if stop.kind in at else 0


def _angry_shop(run: RunState, stop: Stop, report: FightReport) -> Gain:
    return Gain(waits=("dear_shop",))


def _arriving(debt: int, at: Kinds) -> StopHook:
    return lambda run, stop: Gain(debt=debt) if stop.kind in at else NOTHING


def _paid_less(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(fichas=-1000)


def _elite_paid_less(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(fichas=-2000) if stop.kind == "elite" else NOTHING


def _unasked_paid_less(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return NOTHING if report.asked else Gain(fichas=-1500)


_ALL = (
    # Cards
    Term(id="card_1_dearer", lever=CARD, fight=priced(last=1, add=500)),
    Term(id="card_3_dearer", lever=CARD, fight=priced(first=3, last=3, add=1000)),
    Term(id="card_5_dearer", lever=CARD, fight=priced(first=5, add=1000)),
    Term(id="fewer_rares", lever=CARD, fight=weighing(4, 3, 4)),
    Term(id="first_common", lever=CARD, fight=_only_commons_first),
    Term(id="cards_left", lever=CARD, ended=_cards_left),
    # The ruler
    Term(id="step_1_nothing", lever=STEPS, fight=steps(range(1, 2), times=0)),
    Term(id="step_10_nothing", lever=STEPS, fight=steps(range(10, 11), times=0)),
    Term(id="middle_steps", lever=STEPS, fight=steps(range(4, 7), add=-300)),
    # Losing
    Term(id="loss_1500", lever=LOSS, loss=_defeat(1500)),
    Term(id="loss_elite_4000", lever=LOSS, loss=_defeat(4000, at=ELITE)),
    Term(id="loss_shop", lever=LOSS, lost=_angry_shop),
    # Debt
    Term(id="limit_1500", lever=Lever.LIMIT, limit=-1500),
    Term(id="fight_500", lever=DEBT, entered=_arriving(500, at=FIGHTS)),
    Term(id="act_2000", lever=DEBT, began_act=Gain(debt=2000)),
    Term(id="boss_2000", lever=DEBT, entered=_arriving(2000, at=BOSS)),
    Term(id="event_500", lever=DEBT, entered=_arriving(500, at=EVENT)),
    # Fichas
    Term(id="win_1000", lever=WIN, won=_paid_less),
    Term(id="win_elite_2000", lever=WIN, won=_elite_paid_less),
    Term(id="win_unasked_1500", lever=WIN, won=_unasked_paid_less),
    Term(id="shop_10", lever=Lever.SHOP, shop=selling(percent=10)),
    Term(id="shop_fewer", lever=Lever.SHOP, shop=selling(offers=-1)),
    # The map and the deals
    Term(id="rest_2000", lever=Lever.REST, rest=-2000),
    Term(id="styles_2000", lever=Lever.DEALS, shop=selling(style_extra=2000)),
    Term(id="break_3000", lever=Lever.DEALS, break_cost=3000),
)
PRICES: Mapping[str, Term] = {price.id: price for price in _ALL}
