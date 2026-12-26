"""A run saved by another version of the game (F4 spec §10.4). It is opened from its saved state,
never replayed, so new rules cannot lose it: what was added since takes its default, and what was
taken away leaves the run, a deal for its price at the shop."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity
from app.engine.run.ascension import COMPLICATIONS
from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS, PRICES, STYLES, WAITING
from app.engine.run.difficulty import SHELF
from app.engine.run.events import EVENTS, events_of
from app.engine.run.state import Deal, RunPhase, RunState, Stop

# The benefits taken out of the game, with the rarity each had: what is given back for it.
RETIRED: dict[str, Rarity] = {}


def known(run: RunState, streams: tuple[str, ...]) -> RunState:
    """The run with only what this version has, and everything this version needs."""
    given_back = sum(
        SHELF[RETIRED.get(deal.benefit, Rarity.COMMON)]
        for deal in run.deals
        if deal.benefit not in BENEFITS
    )
    deals = tuple(_known_deal(deal) for deal in run.deals if deal.benefit in BENEFITS)
    mine = {deal.uid for deal in deals}
    key = run.streams["map"].key[:16]  # any would do: it only has to be this run's own
    added = {name: Rng.from_seed(key, name).snapshot() for name in streams}
    return replace(
        run,
        deals=deals,
        off=tuple(uid for uid in run.off if uid in mine),
        fichas=run.fichas + given_back,
        stops=tuple(_known_stop(stop, run.act) for stop in run.stops),
        bosses=tuple(_known_boss(boss, act) for act, boss in enumerate(run.bosses, start=1)),
        waiting=tuple(name for name in run.waiting if name in WAITING),
        complications=tuple(name for name in run.complications if name in COMPLICATIONS),
        styles_bought=tuple(name for name in run.styles_bought if name in STYLES),
        paper=_known_paper(run.paper),
        settled={},  # the last fight's account names what I had signed then
        streams={**added, **run.streams},
    )


def _known_deal(deal: Deal) -> Deal:
    if deal.price not in PRICES:
        deal = replace(deal, price=None)
    return deal if deal.style in STYLES else replace(deal, style=None, bought=False)


def _known_stop(stop: Stop, act: int) -> Stop:
    if stop.event is None or stop.event in EVENTS:
        return stop
    return replace(stop, event=events_of(act)[0])


def _known_boss(boss: str, act: int) -> str:
    return boss if boss in BOSSES else next(b.id for b in BOSSES.values() if b.act == act)


def _known_paper(paper: Mapping[str, Any]) -> dict[str, Any]:
    """A shelf without the deals that are gone; prices that are gone are drawn again."""
    paper = dict(paper)
    if "offers" in paper:
        paper.setdefault("less", None)  # until version 3 a deal had one cost, with its price
    if "shop" in paper:
        paper["shop"] = _known_paper(paper["shop"])
    if "stock" in paper:
        paper["stock"] = [
            entry if set(entry["prices"] or ()) <= PRICES.keys() else {**entry, "prices": None}
            for entry in paper["stock"]
            if entry["benefit"] in BENEFITS
        ]
    return paper


def outdated(run: RunState) -> bool:
    """What lies on the desk, as it was saved, is about something that is gone."""
    paper = run.paper
    if run.phase is RunPhase.EVENT:
        benefit = paper.get("benefit")
        gone = benefit is not None and benefit not in BENEFITS
        boss = paper.get("boss")
        return paper["event"] not in EVENTS or gone or bool(boss and boss["id"] not in BOSSES)
    if run.phase is RunPhase.DEAL:
        shelf = [entry["benefit"] for entry in paper.get("shop", {}).get("stock", ())]
        named = {paper["benefit"], *paper["offers"], *shelf} - {None}
        prices = {paper["price"], *(paper["prices"] or ())} - {None}
        return not (named <= BENEFITS.keys() and prices <= PRICES.keys())
    return False
