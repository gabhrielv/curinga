"""Small builders for the run's tests."""

from __future__ import annotations

from typing import Any

from app.engine.core.rng import Rng
from app.engine.house import HouseTerms, open_account, price
from app.engine.house.account import advance
from app.engine.run.creditors import CREDITORS
from app.engine.run.state import Deal, FightReport, RunPhase, RunState, Stop

FIGHT = Stop("3-0", 3, 0, "fight", "poker")
ELITE = Stop("4-0", 4, 0, "elite", "chess")
EVENT = Stop("3-1", 3, 1, "event", event="safe")
SHOP = Stop("5-0", 5, 0, "shop")
REST = Stop("8-0", 8, 0, "rest")
BOSS = Stop("boss", 9, 0, "boss", "blackjack")
SEED = bytes(16)


def rng(n: int = 0, purpose: str = "deals") -> Rng:
    return Rng.from_seed(n.to_bytes(16, "big"), purpose)


def make_run(*benefits: str, **changes: Any) -> RunState:
    """A run in act 1 with these benefits signed, none with a price."""
    deals = tuple(Deal(uid, benefit) for uid, benefit in enumerate(benefits, start=1))
    fields: dict[str, Any] = {
        "creditor": "casa",
        "deals": deals,
        "next_uid": len(deals) + 1,
        "fichas": 5000,
        "phase": RunPhase.MAP,
        **changes,
    }
    return RunState(**fields)


def terms(**changes: Any) -> HouseTerms:
    fields: dict[str, Any] = {"debt": 0, "limit": CREDITORS["casa"].limit, "base": 1000, **changes}
    return HouseTerms(**fields)


def report(result: Any = "win", **changes: Any) -> FightReport:
    fields: dict[str, Any] = {"debt": 0, "limit": 50_000, "asked": 0, "steps": 10, **changes}
    return FightReport(result=result, **fields)


def prices(t: HouseTerms, count: int = 5, steps: int = 0) -> list[int]:
    """What the first cards of a fight cost, asked at this debt with this many steps done."""
    from dataclasses import replace

    account, _ = open_account(t, SEED, {})
    account = replace(account, steps=steps)
    return [price(replace(account, asked=n)) for n in range(count)]


def worths(t: HouseTerms) -> list[int]:
    """What each step takes off a debt too big to run out."""
    from dataclasses import replace

    account, _ = open_account(replace(t, debt=t.limit), SEED, {})
    _, facts = advance(account, 10)
    return [fact.data["paid"] for fact in facts]
