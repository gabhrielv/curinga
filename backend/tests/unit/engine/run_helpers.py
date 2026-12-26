"""Small builders for the run's tests."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.house import HouseTerms, open_account, price
from app.engine.house.account import advance
from app.engine.run.creditors import CREDITORS
from app.engine.run.difficulty import ACTS
from app.engine.run.rules import RunRules
from app.engine.run.state import Deal, FightReport, RunAction, RunPhase, RunState, Stop

FIGHT = Stop("3-0", 3, 0, "fight", "poker")
ELITE = Stop("4-0", 4, 0, "elite", "chess")
EVENT = Stop("3-1", 3, 1, "event", event="safe")
SHOP = Stop("5-0", 5, 0, "shop")
REST = Stop("8-0", 8, 0, "rest")
BOSS = Stop("boss", 9, 0, "boss", "blackjack")
SEED = bytes(16)
LOSS = ACTS[0].defeat  # what a defeat of act 1 adds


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
    account, _ = open_account(t, SEED, {})
    account = replace(account, steps=steps)
    return [price(replace(account, asked=n)) for n in range(count)]


def worths(t: HouseTerms) -> list[int]:
    """What each step takes off a debt too big to run out."""
    account, _ = open_account(replace(t, debt=t.limit), SEED, {})
    _, facts = advance(account, 10)
    return [fact.data["paid"] for fact in facts]


# ------------------------------------------------------------------ playing the journey
RULES = RunRules()


def road(*kinds: str, foe: int = 0) -> tuple[Stop, ...]:
    """A map with one way up: "poker" is a fight, "elite chess" an elite, "shop" a shop."""
    stops = []
    for floor, what in enumerate(kinds, start=1):
        game = what.removeprefix("elite ")
        fights = game in ("blackjack", "poker", "chess")
        kind: Any = ("elite" if game != what else "fight") if fights else what
        onward = f"{floor + 1}-0" if floor < len(kinds) else "boss"
        event = "dice" if what == "event" else None
        stops.append(
            Stop(f"{floor}-0", floor, 0, kind, game if fights else None, foe, event, (onward,))
        )
    return (*stops, Stop("boss", 9, 0, "boss"))


def on_the_way(*kinds: str, benefits: tuple[str, ...] = (), **changes: Any) -> RunState:
    """A run of A Casa on the map, before the first of these stops; with none, before the boss."""
    run = RULES.start("casa", 0, 0, SEED)
    deals = tuple(Deal(uid, benefit) for uid, benefit in enumerate(benefits, start=1))
    fields: dict[str, Any] = {
        "phase": RunPhase.MAP,
        "stops": road(*(kinds or ["rest"])),
        "path": () if kinds else ("1-0",),
        "deals": deals,
        "next_uid": len(deals) + 1,
        **changes,
    }
    return replace(run, **fields)


def do(run: RunState, kind: str, **fields: Any) -> RunState:
    return RULES.apply(run, RunAction(kind, **fields)).state


def enter(run: RunState) -> RunState:
    """On to the next stop of a road."""
    (go, *_) = [a for a in RULES.legal_actions(run) if a.kind == "go"]
    return RULES.apply(run, go).state


def fought(run: RunState, result: Any = "win", **changes: Any) -> RunState:
    """The fight at hand ends like this; what is not said stays as the fight began."""
    fields: dict[str, Any] = {"debt": run.debt, "steps": 0, **changes}
    return do(run, "fight_over", report=report(result, **fields))


def kinds(run: RunState) -> set[str]:
    return {action.kind for action in RULES.legal_actions(run)}


def lines(run: RunState) -> list[dict[str, Any]]:
    return [dict(line) for line in run.settled["lines"]]


def unstyled(run: RunState) -> RunState:
    """With a stream whose next deal comes in no style."""
    return styled(run, None)


def styled(run: RunState, style: str | None) -> RunState:
    """With a stream whose next deal comes in this style."""
    (sign, *_) = [action for action in RULES.legal_actions(run) if action.kind == "sign"]
    for n in range(400):
        streams = RULES.start("casa", 0, 0, n.to_bytes(16, "big")).streams
        tried = replace(run, streams={**run.streams, "deals": streams["deals"]})
        signed = {deal.uid: deal for deal in RULES.apply(tried, sign).state.deals}
        if signed[run.next_uid].style == style:
            return tried
    raise AssertionError(f"no deal came {style}")
