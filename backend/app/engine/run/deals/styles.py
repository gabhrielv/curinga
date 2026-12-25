"""The four styles a deal may be written in (F4 spec §5.4)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from app.engine.core.rng import Rng
from app.engine.run.deals.base import Gain, Term
from app.engine.run.state import FightReport, RunState, Stop


@dataclass(frozen=True, slots=True, kw_only=True)
class Style(Term):
    chance: int  # in %, when a deal is signed
    costs: tuple[int, ...]  # Fichas at a rest, the first time and each one after; none: not sold
    clears_price: bool = False
    saves: bool = False  # once, from the defeat that would end the run; the deal is lost
    takes_a_slot: bool = True
    bought_loss: int = 0  # a defeat adds this when the style was paid for


def _cash(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(debt=-2000)


CASH = Style(id="cash", chance=8, costs=(8000,), won=_cash)
CLEAN = Style(id="clean", chance=5, costs=(), clears_price=True)
_ALL = (
    CASH,
    CLEAN,
    Style(id="guarantor", chance=4, costs=(10_000,), saves=True),
    Style(
        id="aside",
        chance=3,
        costs=(10_000, 20_000, 30_000),
        takes_a_slot=False,
        bought_loss=3000,
        only_with_slots=True,
    ),
)
STYLES: Mapping[str, Style] = {style.id: style for style in _ALL}


def roll_style(rng: Rng, has_price: bool, slots: int | None) -> str | None:
    """The style a deal comes in as it is signed, most often none. One that means nothing without
    slots turns into cash; a clean one on a deal with no price is drawn again among the others."""
    plain = 100 - sum(style.chance for style in _ALL)
    index = rng.weighted_index([style.chance for style in _ALL] + [plain])
    if index == len(_ALL):
        return None
    style = _ALL[index]
    if style.clears_price and not has_price:
        others = [other for other in _ALL if not other.clears_price]
        style = others[rng.weighted_index([other.chance for other in others])]
    if style.only_with_slots and slots is None:
        style = CASH
    return style.id
