"""What the player sees of their run (F4 spec §10.2). Never here: the name of an event not yet
opened (but with the Lupa), the stock and the offers to come, the bosses of the next acts, what a
rival holds, any random stream."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, replace
from typing import Any

from app.engine.core.types import View
from app.engine.run import difficulty
from app.engine.run.ascension import changes
from app.engine.run.bosses import BOSSES, Boss
from app.engine.run.difficulty import PAYS
from app.engine.run.events import EVENTS
from app.engine.run.fight import cards_in_reach, table_at
from app.engine.run.negotiation import break_cost
from app.engine.run.settlement import defeat_costs, settle
from app.engine.run.signed import (
    creditor_of,
    from_the_house,
    haggled_cost,
    here,
    limit_of,
    sees_events,
    share_of,
    shelf_cost,
    shortcuts,
    slots_taken,
    soothes,
    strip_cost,
    style_cost,
    styles_sold,
    ways_on,
)
from app.engine.run.state import (
    FIGHTS,
    Deal,
    FightReport,
    RunAction,
    RunPhase,
    RunState,
    Stop,
    action_to_json,
)


def render(run: RunState, legal: Sequence[RunAction]) -> View:
    boss = BOSSES[run.bosses[run.act - 1]]
    return {
        "creditor": run.creditor,
        "ascension": run.ascension,
        "infinite": run.infinite,
        "act": run.act,
        "phase": run.phase.value,
        "won": run.won,
        "debt": run.debt,
        "limit": limit_of(run),
        "fichas": run.fichas,
        "slots": creditor_of(run).slots,
        "used": slots_taken(run),
        "changes": [change.id for change in changes(run)],
        "deals": [_deal(run, deal) for deal in run.deals],
        "loyal": run.loyal,
        "waiting": list(run.waiting),
        "boss": _boss(boss),
        "map": [_stop(run, stop) for stop in run.stops],
        "path": list(run.path),
        "lost": list(run.lost),
        "open": [*ways_on(run), *shortcuts(run)] if run.phase is RunPhase.MAP else [],
        "defeat": difficulty.ACTS[run.act - 1].defeat,
        "settled": dict(run.settled),
        "paper": _PAPERS[run.phase](run) if run.phase in _PAPERS else {},
        # every decision, but the payments: there is one for each thousand up to ``pay_max``
        "legal": [action_to_json(action) for action in legal if action.kind != "pay"],
        "pay_max": max((a.amount or 0 for a in legal if a.kind == "pay"), default=0),
    }


def _deal(run: RunState, deal: Deal) -> dict[str, Any]:
    off = deal.uid in run.off
    return {**asdict(deal), "off": off, "break_cost": break_cost(run, deal.uid)}


def _boss(boss: Boss) -> dict[str, Any]:
    return {"id": boss.id, "game": boss.game, "numbers": boss.numbers}


def _stop(run: RunState, stop: Stop) -> dict[str, Any]:
    known = stop.id in run.path or sees_events(run)
    out = {
        "id": stop.id,
        "floor": stop.floor,
        "column": stop.column,
        "kind": stop.kind,
        "game": stop.game,
        "event": stop.event if known else None,
        "to": list(stop.to),
        "foes": None,
        "foe_cards": 0,
        "pays": None,  # the house's Fichas for a win, the least and the most
        "loss": None,  # what a defeat adds to the debt
        "soothes": soothes(run) if stop.kind == "rest" else None,
        "asks": cards_in_reach(run, stop) if stop.kind == "boss" else None,  # cards, by the debt
    }
    if stop.kind in FIGHTS:
        # what was promised is for the next fight, not for the ones after it
        soon = stop.id in run.path or stop.id in ways_on(run) or stop.id in shortcuts(run)
        then = run if soon else replace(run, waiting=())
        table = table_at(then, stop)
        if stop.kind != "boss":
            out["pays"] = [from_the_house(run, amount) for amount in PAYS[stop.kind]]
            out["loss"] = sum(cost["amount"] for cost in defeat_costs(then, stop))
        out["game"] = table.game
        out["foes"] = [asdict(foe) for foe in table.foes]
        out["foe_cards"] = table.foe_cards
    return out


# ------------------------------------------------------------------ the paper on the desk
def _contract(run: RunState) -> dict[str, Any]:
    shown = ("offers", "benefit", "prices", "price", "free", "cost", "less", "debt", "gives")
    return {name: run.paper[name] for name in shown}


def _shop(run: RunState) -> dict[str, Any]:
    return {
        "stock": [
            {
                "benefit": entry["benefit"],
                "cost": shelf_cost(run, entry["benefit"]),
                "less": haggled_cost(run, entry["benefit"]),
                "sold": entry["sold"],
            }
            for entry in run.paper["stock"]
        ],
        "strip_cost": strip_cost(run),
        "stripped": run.paper["stripped"],
    }


def _rest(run: RunState) -> dict[str, Any]:
    return {
        "used": run.paper["used"],
        "soothe": soothes(run),
        "styles": [{"style": s, "cost": style_cost(run, s)} for s in styles_sold(run)],
    }


def _event(run: RunState) -> dict[str, Any]:
    choices = EVENTS[run.paper["event"]].choices
    shown = [{"id": c.id, "fichas": c.fichas, "debt": c.debt} for c in choices]
    paper = {**run.paper, "choices": shown}
    if "boss" in paper:
        paper["boss"] = _boss(BOSSES[paper["boss"]["id"]])
    return paper


def _lost(run: RunState) -> dict[str, Any]:
    """What it costs to let the defeat stand."""
    stop = here(run)
    assert stop is not None
    after = settle(replace(run, paper={}), stop, FightReport(**run.paper["report"]))
    return {"debt": after.debt, "over": after.phase is RunPhase.OVER}


_PAPERS: Mapping[RunPhase, Callable[[RunState], dict[str, Any]]] = {
    RunPhase.DEAL: _contract,
    RunPhase.SHOP: _shop,
    RunPhase.REST: _rest,
    RunPhase.EVENT: _event,
    RunPhase.LOST_FIGHT: _lost,
    RunPhase.SHARE: lambda run: {"fichas": share_of(run)},
}
