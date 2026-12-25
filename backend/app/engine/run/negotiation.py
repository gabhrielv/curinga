"""Signing and breaking (F4 spec §5.1). The contract lies on the desk as ``paper``:

- ``offers`` benefits to choose from, and the chosen ``benefit``;
- ``prices`` to choose from (None: not shown yet; empty: nothing is asked), and the chosen one;
- ``cost`` in Fichas, of one bought at a shop, whose own paper waits in ``shop`` (``item`` is its
  place on the shelf);
- ``free``: nothing is asked in exchange; ``back``: where the desk goes on to.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.core.types import Fact
from app.engine.events.catalog import Rarity
from app.engine.run.deals import BENEFITS, PRICES, STYLES, draw_benefits, draw_prices, roll_style
from app.engine.run.signed import (
    creditor_of,
    gain,
    has_room,
    limit_of,
    paid_prices,
    shelf_cost,
    signed,
    total,
)
from app.engine.run.state import Deal, RunAction, RunPhase, RunState

BENEFITS_SHOWN = 3


def negotiate(
    run: RunState,
    *,
    back: str = "map",
    rarities: Sequence[Rarity] | None = None,
    free: bool = False,
) -> RunState | None:
    """The contract with new benefits to choose from; None when I have every one of them."""
    rng = Rng.from_state(run.streams["deals"])
    owned = {deal.benefit for deal in run.deals}
    count = BENEFITS_SHOWN + total(run, "offers")
    offers = draw_benefits(rng, count, owned, creditor_of(run).slots, rarities)
    if not offers:
        return None
    paper = {
        "offers": list(offers),
        "benefit": None,
        "prices": None,
        "price": None,
        "free": free,
        "cost": 0,
        "back": back,
    }
    return replace(run, phase=RunPhase.DEAL, paper=paper, streams=_kept(run, rng))


def buy(run: RunState, item: int) -> RunState:
    """The contract of a deal on the shelf. Its prices are drawn once: only one I pay meanwhile is
    changed for another."""
    stock = [dict(entry) for entry in run.paper["stock"]]
    entry = stock[item]
    benefit = entry["benefit"]
    paid = paid_prices(run)
    if not BENEFITS[benefit].no_price and (entry["prices"] is None or paid & set(entry["prices"])):
        rng = Rng.from_state(run.streams["deals"])
        entry["prices"] = list(draw_prices(rng, benefit, paid))
        run = replace(run, streams=_kept(run, rng))
    paper = {
        "offers": [benefit],
        "benefit": benefit,
        "prices": entry["prices"] or [],
        "price": None,
        "free": False,
        "cost": shelf_cost(run, benefit),
        "back": "shop",
        "shop": {**run.paper, "stock": stock},
        "item": item,
    }
    return replace(run, phase=RunPhase.DEAL, paper=paper)


# ------------------------------------------------------------------ what is legal
def legal(run: RunState) -> list[RunAction]:
    paper = run.paper
    decline = RunAction("decline")
    if paper["benefit"] is None:
        return [*(RunAction("benefit", index=n) for n in range(len(paper["offers"]))), decline]
    if paper["prices"] and paper["price"] is None:
        return [*(RunAction("price", index=n) for n in range(len(paper["prices"]))), decline]
    return [*_ways_to_sign(run), decline]


def _ways_to_sign(run: RunState) -> list[RunAction]:
    ways: list[RunAction] = []
    if has_room(run):
        if _may_become(run, _with_the_deal(run), run.paper["cost"]):
            ways.append(RunAction("sign"))
        return ways
    for deal in run.deals:
        if deal.style is not None and not STYLES[deal.style].takes_a_slot:
            continue
        cost = run.paper["cost"] + break_cost(deal)
        if _may_become(run, _with_the_deal(broken(run, deal.uid)), cost):
            ways.append(RunAction("sign", deal=deal.uid))
    return ways


def breakable(run: RunState) -> list[RunAction]:
    return [
        RunAction("break", deal=deal.uid)
        for deal in run.deals
        if _may_become(run, broken(run, deal.uid), break_cost(deal))
    ]


def break_cost(deal: Deal) -> int:
    return PRICES[deal.price].break_cost if deal.price is not None else 0


def _may_become(run: RunState, after: RunState, cost: int) -> bool:
    """I can pay for it, and it does not bring the limit down under what I owe."""
    fell = limit_of(after) < limit_of(run)
    return run.fichas >= cost and not (fell and after.debt > limit_of(after))


# ------------------------------------------------------------------ what is done
def choose_benefit(run: RunState, index: int) -> RunState:
    benefit = run.paper["offers"][index]
    prices: list[str] = []
    if not (run.paper["free"] or BENEFITS[benefit].no_price):
        rng = Rng.from_state(run.streams["deals"])
        prices = list(draw_prices(rng, benefit, paid_prices(run)))
        run = replace(run, streams=_kept(run, rng))
    return replace(run, paper={**run.paper, "benefit": benefit, "prices": prices})


def choose_price(run: RunState, index: int) -> RunState:
    return replace(run, paper={**run.paper, "price": run.paper["prices"][index]})


def sign(run: RunState, uid: int | None) -> tuple[RunState, Fact]:
    """My name on it. Only now does luck say whether it comes in a style; one that takes no place
    keeps the deal I was going to break."""
    rng = Rng.from_state(run.streams["deals"])
    price = run.paper["price"]
    style = roll_style(rng, price is not None, creditor_of(run).slots)
    run = replace(run, streams=_kept(run, rng), fichas=run.fichas - run.paper["cost"])
    if uid is not None and style is not None and not STYLES[style].takes_a_slot:
        uid = None
    if uid is not None:
        run = broken(run, uid)
    if style is not None and STYLES[style].clears_price:
        price = None
    run = _with_the_deal(run, price, style)
    deal = run.deals[-1]
    data = {"deal": deal.uid, "benefit": deal.benefit, "price": price, "style": style}
    return run, Fact("deal_signed", {**data, "broken": uid})


def broken(run: RunState, uid: int) -> RunState:
    """Without this deal. What breaking one gives counts the one being broken too."""
    deal = next(deal for deal in run.deals if deal.uid == uid)
    gains = [term.broken for _, term in signed(run)]
    run = replace(
        run,
        deals=tuple(other for other in run.deals if other.uid != uid),
        fichas=max(0, run.fichas - break_cost(deal)),
    )
    return gain(run, *gains)


def _with_the_deal(run: RunState, price: Any = ..., style: str | None = None) -> RunState:
    price = run.paper["price"] if price is ... else price
    deal = Deal(run.next_uid, run.paper["benefit"], price, style)
    return replace(run, deals=(*run.deals, deal), next_uid=run.next_uid + 1)


def _kept(run: RunState, rng: Rng) -> dict[str, Any]:
    return {**run.streams, "deals": rng.snapshot()}
