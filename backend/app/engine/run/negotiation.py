"""Signing and breaking (F4 spec §5.1). The contract lies on the desk as ``paper``:

- ``offers`` benefits to choose from, and the chosen ``benefit``;
- ``prices`` to choose from (None: not shown yet; empty: nothing is asked), and the chosen one;
- ``cost`` in Fichas, of one bought at a shop, whose own paper waits in ``shop`` (``item`` is its
  place on the shelf); ``less``, what it costs there with a price taken on: only then may it be
  signed without one (None: the price, where there is one, must be taken);
- ``free``: nothing is asked in exchange; ``debt``: what the signature adds to what I owe;
  ``gives``: a deal of mine that goes in exchange for this one;
- ``back``: where the desk goes on to.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.core.types import Fact
from app.engine.events.catalog import Rarity
from app.engine.run.deals import BENEFITS, STYLES, draw_benefits, draw_prices, roll_style
from app.engine.run.signed import (
    creditor_of,
    deals_on,
    gain,
    haggled_cost,
    has_room,
    limit_of,
    paid_prices,
    shelf_cost,
    terms,
    terms_of,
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
    debt: int = 0,
    gives: int | None = None,
) -> RunState | None:
    """The contract with new benefits to choose from; None when I have every one of them."""
    rng = Rng.from_state(run.streams["deals"])
    owned = {deal.benefit for deal in run.deals}
    count = max(1, BENEFITS_SHOWN + total(run, "offers"))
    offers = draw_benefits(rng, count, owned, creditor_of(run).slots, rarities)
    if not offers:
        return None
    paper = _paper(offers=list(offers), free=free, debt=debt, gives=gives, back=back)
    return replace(run, phase=RunPhase.DEAL, paper=paper, streams=_kept(run, rng))


def contract(run: RunState, benefit: str, cost: int) -> RunState:
    """The contract of one benefit, already chosen, for these Fichas."""
    paper = _paper(offers=[benefit], cost=cost)
    return choose_benefit(replace(run, phase=RunPhase.DEAL, paper=paper), 0)


def _paper(**what: Any) -> dict[str, Any]:
    blank: dict[str, Any] = {"benefit": None, "prices": None, "price": None, "free": False}
    return {**blank, "cost": 0, "less": None, "debt": 0, "gives": None, "back": "map", **what}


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
    paper = _paper(
        offers=[benefit],
        benefit=benefit,
        prices=entry["prices"] or [],
        cost=shelf_cost(run, benefit),
        less=haggled_cost(run, benefit),
        back="shop",
        shop={**run.paper, "stock": stock},
        item=item,
    )
    return replace(run, phase=RunPhase.DEAL, paper=paper)


# ------------------------------------------------------------------ what is legal
def legal(run: RunState) -> list[RunAction]:
    paper = run.paper
    decline = RunAction("decline")
    if paper["benefit"] is None:
        return [*(RunAction("benefit", index=n) for n in range(len(paper["offers"]))), decline]
    if paper["prices"] and paper["price"] is None:
        as_it_is = [] if paper["less"] is None else _ways_to_sign(run)
        prices = (RunAction("price", index=n) for n in range(len(paper["prices"])))
        return [*prices, *as_it_is, decline]
    return [*_ways_to_sign(run), decline]


def _ways_to_sign(run: RunState) -> list[RunAction]:
    mine = _given(run)
    if has_room(mine):
        breaks: list[int | None] = [None]
    else:
        breaks = [d.uid for d in mine.deals if d.style is None or STYLES[d.style].takes_a_slot]
    ways = []
    for uid in breaks:
        cost = _due(run) + (0 if uid is None else break_cost(run, uid))
        if _may_become(run, _signed(run, uid, run.paper["price"], None), cost):
            ways.append(RunAction("sign", deal=uid))
    return ways


def _due(run: RunState) -> int:
    """The Fichas the signature takes."""
    cost, less = run.paper["cost"], run.paper["less"]
    return int(cost if less is None or run.paper["price"] is None else less)


def breakable(run: RunState) -> list[RunAction]:
    return [
        RunAction("break", deal=deal.uid)
        for deal in run.deals
        if _may_become(run, broken(run, deal.uid), break_cost(run, deal.uid))
    ]


def break_cost(run: RunState, uid: int) -> int:
    """The Fichas this deal asks to be broken."""
    deal = next(deal for deal in run.deals if deal.uid == uid)
    return sum(term.break_cost for term in terms_of(deal)) if deal in deals_on(run) else 0


def _may_become(run: RunState, after: RunState, cost: int) -> bool:
    """I can pay for it, and it does not leave me owing more than the limit. When I already do,
    for a deal I lost, it only has to make nothing worse."""
    if run.fichas < cost:
        return False
    limit = limit_of(after)
    return after.debt <= limit or (limit >= limit_of(run) and after.debt <= run.debt)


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
    price, due = run.paper["price"], _due(run)
    style = roll_style(rng, price is not None, creditor_of(run).slots)
    if style is not None and not STYLES[style].takes_a_slot:
        uid = None
    if style is not None and STYLES[style].clears_price:
        price = None
    run = replace(run, streams=_kept(run, rng), fichas=run.fichas - due)
    run = _signed(run, uid, price, style)
    deal = run.deals[-1]
    data = {"deal": deal.uid, "benefit": deal.benefit, "price": price, "style": style}
    return run, Fact("deal_signed", {**data, "broken": uid})


def _given(run: RunState) -> RunState:
    """Without the deal that goes in exchange: it is traded, not broken."""
    gives = run.paper["gives"]
    return replace(run, deals=tuple(deal for deal in run.deals if deal.uid != gives))


def _signed(run: RunState, uid: int | None, price: str | None, style: str | None) -> RunState:
    paper = run.paper
    run = _given(run)
    if uid is not None:
        run = broken(run, uid)
    deal = Deal(run.next_uid, paper["benefit"], price, style)
    return replace(
        run,
        deals=(*run.deals, deal),
        next_uid=run.next_uid + 1,
        debt=run.debt + paper["debt"],
    )


def broken(run: RunState, uid: int) -> RunState:
    """Without this deal. What breaking one gives counts the one being broken too."""
    gains = [term.broken for term in terms(run)]
    fichas = max(0, run.fichas - break_cost(run, uid))
    left = tuple(deal for deal in run.deals if deal.uid != uid)
    return gain(replace(run, deals=left, fichas=fichas), *gains)


def _kept(run: RunState, rng: Rng) -> dict[str, Any]:
    return {**run.streams, "deals": rng.snapshot()}
