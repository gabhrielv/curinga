"""What was promised for later: it waits for the next fight or shop, acts there once and is gone
(F4 spec §5, §9)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Literal

from app.engine.run.deals.base import Gain, Term, priced, selling
from app.engine.run.state import FightReport, Rivals, RunState, Stop


@dataclass(frozen=True, slots=True, kw_only=True)
class Waiting(Term):
    until: Literal["fight", "shop"]  # a boss is a fight too


def _one_more_card(run: RunState, stop: Stop, rivals: Rivals) -> Rivals:
    return replace(rivals, cards=rivals.cards + 1)


def _a_deal(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(deals=1)


def _double(run: RunState, stop: Stop, amount: int) -> int:
    return amount


_ALL = (
    Waiting(id="two_free", until="fight", fight=priced(last=2, percent=0)),
    Waiting(id="foe_card", until="fight", foes=_one_more_card),
    Waiting(id="blind_bet", until="fight", won=_a_deal, loss=_double),
    Waiting(id="dear_shop", until="shop", shop=selling(percent=20)),
)
WAITING: Mapping[str, Waiting] = {waiting.id: waiting for waiting in _ALL}
