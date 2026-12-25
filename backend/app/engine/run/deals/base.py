"""What a deal is made of (F4 spec §5, §10.1).

A benefit, a price or a style is one ``Term``: its id, its lever and the moments of a run it
touches. Every field has a default that does nothing, so an entry of a catalog writes only what it
is, and nothing outside this folder names one.

A hook answers with a change, never with a new run, and works from the numbers it is given alone:
the order the deals were signed in never matters.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
from enum import StrEnum
from typing import Any

from app.engine.events.catalog import Rarity
from app.engine.house import HouseTerms, PriceRule
from app.engine.run.state import FightReport, Rivals, RunState, ShopTerms, Stop


class Lever(StrEnum):
    """What a term moves. The two sides of a deal never move the same one."""

    CARD = "card"
    STEPS = "steps"
    WIN = "win"
    LOSS = "loss"
    LIMIT = "limit"
    SHOP = "shop"
    REST = "rest"
    MAP = "map"
    DEALS = "deals"
    DEBT = "debt"


@dataclass(frozen=True, slots=True)
class Gain:
    debt: int = 0  # below zero, it takes off
    fichas: int = 0
    waits: tuple[str, ...] = ()  # what the next fight or shop will owe
    deals: int = 0  # negotiations to come


NOTHING = Gain()
FightHook = Callable[[RunState, Stop, HouseTerms], HouseTerms]
FoesHook = Callable[[RunState, Stop, Rivals], Rivals]
ShopHook = Callable[[ShopTerms], ShopTerms]
ReportHook = Callable[[RunState, Stop, FightReport], Gain]
WonHook = Callable[[RunState, Stop, FightReport, int], Gain]
LossHook = Callable[[RunState, Stop, int], int]
StopHook = Callable[[RunState, Stop], Gain]


def _same_fight(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
    return terms


def _same_foes(run: RunState, stop: Stop, rivals: Rivals) -> Rivals:
    return rivals


def _same_shop(terms: ShopTerms) -> ShopTerms:
    return terms


def _no_report(run: RunState, stop: Stop, report: FightReport) -> Gain:
    return NOTHING


def _no_win(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return NOTHING


def _no_loss(run: RunState, stop: Stop, amount: int) -> int:
    return 0


def _no_stop(run: RunState, stop: Stop) -> Gain:
    return NOTHING


@dataclass(frozen=True, slots=True, kw_only=True)
class Term:
    id: str
    lever: Lever = Lever.DEALS
    rarity: Rarity | None = None  # a benefit's
    no_price: bool = False  # it comes with nothing in exchange
    only_with_slots: bool = False  # it means nothing with O Agiota
    # What it is worth at all times:
    limit: int = 0
    rest: int = 0  # more taken off at a rest
    offers: int = 0  # more benefits shown when negotiating
    sees_events: bool = False
    shortcuts: int = 0  # per act
    replays: int = 0  # per run
    began_act: Gain = NOTHING
    broken: Gain = NOTHING  # whenever a deal is broken
    break_cost: int = 0  # Fichas to break the deal it belongs to
    # What it does at each moment:
    fight: FightHook = _same_fight
    foes: FoesHook = _same_foes
    shop: ShopHook = _same_shop
    entered: StopHook = _no_stop
    won: WonHook = _no_win  # never at a boss; the last number: what was left once the debt was zero
    lost: ReportHook = _no_report
    ended: ReportHook = _no_report  # won, drawn or lost
    loss: LossHook = _no_loss  # what a defeat adds beyond the act's own sum, which it is given


# ------------------------------------------------------------------ how a fight is changed
def more(**changes: Any) -> FightHook:
    """Adds to these numbers of the fight."""

    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        return replace(terms, **{name: getattr(terms, name) + n for name, n in changes.items()})

    return hook


def priced(**rule: Any) -> FightHook:
    """One more rule on what cards cost."""

    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        return replace(terms, prices=(*terms.prices, PriceRule(**rule)))

    return hook


def steps(numbers: range, *, add: int = 0, times: int = 1) -> FightHook:
    """These steps of the ruler, from 1, are worth more, less or nothing."""

    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        base = tuple(n + add if i in numbers else n for i, n in enumerate(terms.step_base, 1))
        each = tuple(n * times if i in numbers else n for i, n in enumerate(terms.step_times, 1))
        return replace(terms, step_base=base, step_times=each)

    return hook


def weighing(common: int, rare: int, legendary: int) -> FightHook:
    """The weight of each rarity times these."""

    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        c, r, legend = terms.weights
        return replace(terms, weights=(c * common, r * rare, legend * legendary))

    return hook


def upgraded(over: int) -> FightHook:
    """Cards come upgraded while more than this % of the limit is owed."""

    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        other = terms.upgraded_over
        return replace(terms, upgraded_over=over if other is None else min(over, other))

    return hook


def both(*hooks: FightHook) -> FightHook:
    def hook(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
        for each in hooks:
            terms = each(run, stop, terms)
        return terms

    return hook


def selling(percent: int = 0, offers: int = 0, style_extra: int = 0) -> ShopHook:
    def hook(terms: ShopTerms) -> ShopTerms:
        return ShopTerms(
            percent=terms.percent + percent,
            offers=terms.offers + offers,
            style_extra=terms.style_extra + style_extra,
        )

    return hook


def to_hundreds(amount: int, over: int = 1) -> int:
    """``amount / over`` to the nearest 100, halves up."""
    return (2 * amount + 100 * over) // (200 * over) * 100
