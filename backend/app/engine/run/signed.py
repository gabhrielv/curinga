"""What the deals I signed amount to, all together. Everything that needs a number of the run reads
it here, so the rules, the fights and the view can never disagree."""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from dataclasses import replace
from typing import Any

from app.engine.events.catalog import Rarity
from app.engine.run.ascension import Change, changes
from app.engine.run.creditors import CREDITORS, Creditor
from app.engine.run.deals import (
    BENEFITS,
    NOTHING,
    PRICES,
    STYLES,
    WAITING,
    Gain,
    Term,
    to_hundreds,
)
from app.engine.run.state import Deal, RunState, ShopTerms, Stop

SHELF = {Rarity.COMMON: 8000, Rarity.RARE: 12_000, Rarity.LEGENDARY: 16_000}
SHARE = 15_000
STRIP_COST = 5000
SOOTHES = 10_000
CHIP = 1000  # the debt is paid in these
Source = dict[str, Any]  # whose a term is, as the settlement writes it


def creditor_of(run: RunState) -> Creditor:
    return CREDITORS[run.creditor]


def terms_of(deal: Deal) -> tuple[Term, ...]:
    """The two sides of a deal and its style."""
    sides: list[Term] = [BENEFITS[deal.benefit]]
    if deal.price is not None:
        sides.append(PRICES[deal.price])
    if deal.style is not None:
        sides.append(STYLES[deal.style])
    return tuple(sides)


def deals_on(run: RunState) -> tuple[Deal, ...]:
    """The deals that count in this act."""
    return tuple(deal for deal in run.deals if deal.uid not in run.off)


def at_work(run: RunState) -> Iterator[tuple[Source, Term]]:
    """Every term of my deals and of the Ascensão, and whose it is."""
    for deal in deals_on(run):
        for term in terms_of(deal):
            yield {"kind": "deal", "deal": deal.uid}, term
    for change in changes(run):
        yield {"kind": "ascension", "change": change.id}, change


def terms(run: RunState) -> tuple[Term, ...]:
    return tuple(term for _, term in at_work(run))


def total(run: RunState, name: str) -> int:
    """A number every term may add to, such as ``rest`` or ``offers``."""
    return sum(getattr(term, name) for term in terms(run))


def _changed(run: RunState, read: Callable[[Change], int]) -> int:
    return sum(read(change) for change in changes(run))


def limit_of(run: RunState) -> int:
    limit = creditor_of(run).limit + run.limit_bonus + total(run, "limit")
    return to_hundreds(limit * (100 - _changed(run, lambda change: change.limit_cut)), 100)


def sees_events(run: RunState) -> bool:
    return run.read_act == run.act or any(term.sees_events for term in terms(run))


def paid_prices(run: RunState) -> set[str]:
    return {deal.price for deal in run.deals if deal.price is not None}


# ------------------------------------------------------------------ the desk
def slots_taken(run: RunState) -> int:
    return sum(deal.style is None or STYLES[deal.style].takes_a_slot for deal in run.deals)


def has_room(run: RunState) -> bool:
    slots = creditor_of(run).slots
    return slots is None or slots_taken(run) < slots


def guarantor_of(run: RunState) -> Deal | None:
    return next((d for d in deals_on(run) if d.style is not None and STYLES[d.style].saves), None)


def bought_loss(deal: Deal) -> int:
    """What the style of this deal adds to each defeat because it was paid for."""
    return STYLES[deal.style].bought_loss if deal.style is not None and deal.bought else 0


def asks_something(deal: Deal) -> bool:
    return deal.price is not None or bought_loss(deal) > 0


def stripped(deal: Deal) -> Deal:
    """The deal with nothing asked in exchange any more."""
    return replace(deal, price=None, bought=deal.bought and not bought_loss(deal))


# ------------------------------------------------------------------ money
def owe(run: RunState, amount: int) -> RunState:
    """An automatic sum: it stops at the limit going up, and at zero going down."""
    debt = run.debt + amount
    if amount > 0:
        debt = min(debt, max(run.debt, limit_of(run)))
    return replace(run, debt=max(0, debt))


def gain(run: RunState, *gains: Gain) -> RunState:
    """Money that comes or goes at a moment of the run: what adds to the debt first."""
    gains = tuple(g for g in gains if g != NOTHING)
    if not gains:  # most moments: every deal is asked, few have something to say
        return run
    run = owe(run, sum(g.debt for g in gains if g.debt > 0))
    run = owe(run, sum(g.debt for g in gains if g.debt < 0))
    run = replace(run, fichas=max(0, run.fichas + sum(g.fichas for g in gains)))
    return promise(run, *(waiting for g in gains for waiting in g.waits))


def from_the_house(run: RunState, amount: int) -> int:
    """What the house pays when it owes me this."""
    return to_hundreds(amount * max(0, 100 + _changed(run, lambda change: change.income)), 100)


def share_of(run: RunState) -> int:
    """The Fichas of a boss's share."""
    return from_the_house(run, SHARE)


def promise(run: RunState, *waiting: str) -> RunState:
    """The next fight or shop owes this too: the same thing is never owed twice."""
    return replace(run, waiting=tuple(dict.fromkeys((*run.waiting, *waiting))))


def spent(run: RunState, until: str) -> RunState:
    """What was promised until this fight or shop has been given."""
    return replace(run, waiting=tuple(w for w in run.waiting if WAITING[w].until != until))


def waiting_for(run: RunState, until: str) -> list[Term]:
    return [WAITING[w] for w in run.waiting if WAITING[w].until == until]


# ------------------------------------------------------------------ the shop and the rest
def shop_terms(run: RunState) -> ShopTerms:
    sale = ShopTerms()
    for term in (*terms(run), *waiting_for(run, "shop")):
        sale = term.shop(sale)
    return replace(sale, offers=max(1, sale.offers))


def _charged(run: RunState, cost: int) -> int:
    return to_hundreds(cost * shop_terms(run).percent, 100)


def shelf_cost(run: RunState, benefit: str) -> int:
    """What the shop asks for this deal, and nothing in exchange."""
    rarity = BENEFITS[benefit].rarity
    assert rarity is not None
    return _charged(run, SHELF[rarity])


def haggled_cost(run: RunState, benefit: str) -> int | None:
    """What it asks with a price taken on: less by what it takes to strip one, so that neither way
    is a trick. None for a deal that never has a price."""
    if BENEFITS[benefit].no_price:
        return None
    return shelf_cost(run, benefit) - strip_cost(run)


def least_cost(run: RunState, benefit: str) -> int:
    haggled = haggled_cost(run, benefit)
    return shelf_cost(run, benefit) if haggled is None else haggled


def strip_cost(run: RunState) -> int:
    return _charged(run, STRIP_COST)


def payments(run: RunState) -> list[int]:
    """What I may pay now: thousands, the last of which may be worth more than I still owe."""
    most = (run.debt + CHIP - 1) // CHIP
    return [CHIP * n for n in range(1, most + 1) if min(CHIP * n, run.debt) <= run.fichas]


def soothes(run: RunState) -> int:
    """What a rest takes off the debt."""
    return max(0, SOOTHES + total(run, "rest"))


def styles_sold(run: RunState) -> list[str]:
    if any(change.no_styles for change in changes(run)):
        return []
    slots = creditor_of(run).slots
    return [s.id for s in STYLES.values() if s.costs and (slots or not s.only_with_slots)]


def style_cost(run: RunState, style: str) -> int:
    """What this style costs at a rest: more each time it was bought, for the ones that say so."""
    costs = STYLES[style].costs
    nth = min(run.styles_bought.count(style), len(costs) - 1)
    return costs[nth] + shop_terms(run).style_extra


# ------------------------------------------------------------------ where I am
def stops_by_id(run: RunState) -> Mapping[str, Stop]:
    return {stop.id: stop for stop in run.stops}


def here(run: RunState) -> Stop | None:
    return stops_by_id(run)[run.path[-1]] if run.path else None


def ways_on(run: RunState) -> tuple[str, ...]:
    """The stops I may go to by the ways of the map."""
    stop = here(run)
    return tuple(s.id for s in run.stops if s.floor == 1) if stop is None else stop.to


def shortcuts(run: RunState) -> tuple[str, ...]:
    """The ones of the next floor no way leads to, while I have a shortcut left."""
    stop = here(run)
    if stop is None or run.shortcuts_used >= total(run, "shortcuts"):
        return ()
    return tuple(s.id for s in run.stops if s.floor == stop.floor + 1 and s.id not in stop.to)
