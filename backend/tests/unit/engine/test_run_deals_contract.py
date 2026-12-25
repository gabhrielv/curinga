"""One battery for every deal (F4 spec §5, §10.1). It runs over the catalogs and names no entry:
a new benefit or price is tested by joining its list."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace

import pytest

from app.engine.events.catalog import Rarity
from app.engine.run.ascension import ASCENSION, COMPLICATIONS, Change
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import (
    BENEFITS,
    PRICES,
    STYLES,
    WAITING,
    Term,
    allowed,
    draw_benefits,
    draw_prices,
    roll_style,
)
from app.engine.run.map import MapRules
from app.engine.run.state import Deal, Rivals, RunState, ShopTerms
from tests.unit.engine.run_helpers import (
    BOSS,
    ELITE,
    EVENT,
    FIGHT,
    REST,
    SHOP,
    make_run,
    report,
    rng,
    terms,
)

SLOTS = CREDITORS["casa"].slots
STOPS = (FIGHT, ELITE, EVENT, SHOP, REST, BOSS)


def probes() -> list[RunState]:
    """A run just begun, one deep in debt, and one with a deal set aside."""
    deep = make_run("tip", "couvert", "coupon", debt=41_000, fichas=20_000, loyal=3)
    aside = (Deal(1, "tip", style="aside"), *deep.deals[1:])
    return [make_run(), deep, replace(deep, deals=aside, defeats_in_act=2)]


def reading(term: Term) -> list[object]:
    """Everything a term answers, on every probe."""
    out: list[object] = [
        (term.limit, term.rest, term.offers, term.sees_events, term.shortcuts, term.replays),
        (term.began_act, term.broken, term.break_cost, term.shop(ShopTerms())),
    ]
    for run in probes():
        for stop in STOPS:
            out.append((term.entered(run, stop), term.loss(run, stop, 10_000)))
            out.append(term.fight(run, stop, terms(debt=run.debt)))
            out.append(term.foes(run, stop, Rivals(1)))
            for asked in (0, 2):
                won, lost = report(asked=asked, left=1), report("lose", asked=asked, left=1)
                out.append((term.won(run, stop, won, 3000), term.lost(run, stop, lost)))
                out.append((term.ended(run, stop, won), term.ended(run, stop, lost)))
    return out


PLAIN = reading(Term(id="nothing"))
CATALOGS = {"benefit": BENEFITS, "price": PRICES, "waiting": WAITING}
CHANGES = (*ASCENSION, *COMPLICATIONS.values())
EVERY = [(kind, term) for kind, catalog in CATALOGS.items() for term in catalog.values()]


def test_counts() -> None:
    rarities = Counter(benefit.rarity for benefit in BENEFITS.values())
    assert rarities == {Rarity.COMMON: 20, Rarity.RARE: 16, Rarity.LEGENDARY: 4}
    free = [benefit for benefit in BENEFITS.values() if benefit.no_price]
    assert len(free) == 10 and all(benefit.rarity is Rarity.COMMON for benefit in free)
    assert len(PRICES) == 25 and len(STYLES) == 4 and len(CREDITORS) == 4
    for catalog in (*CATALOGS.values(), STYLES, CREDITORS):
        assert all(key == entry.id for key, entry in catalog.items())
    assert all(price.rarity is None and not price.no_price for price in PRICES.values())


@pytest.mark.parametrize(("kind", "term"), EVERY, ids=lambda x: x if isinstance(x, str) else x.id)
def test_every_term_changes_something(kind: str, term: Term) -> None:
    assert reading(term) != PLAIN


@pytest.mark.parametrize("change", CHANGES, ids=lambda change: change.id)
def test_every_change_changes_something(change: Change) -> None:
    def its_own(one: Change) -> list[object]:
        numbers = (one.income, one.limit_cut, one.no_styles, one.no_blessing, one.deals_off)
        return [numbers, one.map(MapRules())]

    assert reading(change) + its_own(change) != PLAIN + its_own(Change(id="nothing"))


def test_every_price_has_a_benefit_and_every_benefit_a_choice() -> None:
    for benefit in BENEFITS.values():
        if not benefit.no_price:
            assert sum(allowed(benefit.id, price) for price in PRICES) >= 10
    for price in PRICES:
        assert any(allowed(benefit, price) for benefit in BENEFITS)


def test_no_price_shares_its_benefits_lever() -> None:
    paying = [benefit.id for benefit in BENEFITS.values() if not benefit.no_price]
    for n in range(2000):
        benefit = paying[n % len(paying)]
        offered = draw_prices(rng(n), benefit, ())
        assert len(set(offered)) == 2
        assert all(PRICES[p].lever is not BENEFITS[benefit].lever for p in offered)
        assert offered == draw_prices(rng(n), benefit, ())


def test_a_price_already_paid_never_comes_again() -> None:
    paid = list(PRICES)[:12]
    met = {p for n in range(500) for p in draw_prices(rng(n), "tight_rope", paid)}
    assert not met & set(paid) and len(met) > 5
    assert draw_prices(rng(), "tight_rope", list(PRICES)) == ()  # O Agiota may pay them all


def test_offers_never_repeat_what_i_have() -> None:
    owned = list(BENEFITS)[:30]
    met: Counter[str] = Counter()
    for n in range(3000):
        offered = draw_benefits(rng(n), 3, (), SLOTS)
        assert len(set(offered)) == 3
        met.update(BENEFITS[b].rarity.value for b in offered if BENEFITS[b].rarity)
        assert not set(draw_benefits(rng(n), 4, owned, SLOTS)) & set(owned)
    share = {rarity: 100 * count / met.total() for rarity, count in met.items()}
    assert abs(share["common"] - 60) < 3 and abs(share["rare"] - 30) < 3
    assert draw_benefits(rng(), 3, list(BENEFITS), SLOTS) == ()


def test_a_boss_offers_only_rare_and_legendary() -> None:
    better = (Rarity.RARE, Rarity.LEGENDARY)
    for n in range(500):
        offered = draw_benefits(rng(n), 3, (), SLOTS, better)
        assert len(offered) == 3 and all(BENEFITS[b].rarity in better for b in offered)


def test_what_needs_slots_never_comes_without_them() -> None:
    met = {b for n in range(3000) for b in draw_benefits(rng(n), 3, (), None)}
    assert met == {b for b, benefit in BENEFITS.items() if not benefit.only_with_slots}


def odds(count: int, has_price: bool, slots: int | None) -> dict[str | None, float]:
    stream = rng(7, "styles")
    met = Counter(roll_style(stream, has_price, slots) for _ in range(count))
    return {style: 100 * n / count for style, n in met.items()}


def test_style_odds() -> None:
    share = odds(20_000, True, SLOTS)
    for style, chance in ((None, 80), ("cash", 8), ("clean", 5), ("guarantor", 4), ("aside", 3)):
        assert abs(share[style] - chance) < 1


def test_clean_never_falls_on_a_deal_without_a_price() -> None:
    share = odds(20_000, False, SLOTS)
    assert "clean" not in share and abs(share[None] - 80) < 1  # another style comes in its place
    share = odds(20_000, True, None)
    assert "aside" not in share and abs(share["cash"] - 11) < 1
    assert abs(share["clean"] - 5) < 1


def test_the_creditors() -> None:
    table = {c.id: (c.slots, c.limit, c.card_percent) for c in CREDITORS.values()}
    assert table == {
        "casa": (5, 50_000, 100),
        "banco": (3, 60_000, 100),
        "sociedade": (7, 45_000, 100),
        "agiota": (None, 50_000, 150),
    }
