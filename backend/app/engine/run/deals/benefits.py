"""The forty benefits (F4 spec §5.2). A new one is one more entry."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace

from app.engine.events.catalog import Rarity
from app.engine.house import HouseTerms
from app.engine.run.deals.base import (
    NOTHING,
    Gain,
    Lever,
    Term,
    both,
    more,
    priced,
    selling,
    steps,
    to_hundreds,
    upgraded,
    weighing,
)
from app.engine.run.state import FightReport, RunState, Stop

C, R, L = Rarity.COMMON, Rarity.RARE, Rarity.LEGENDARY
CARD, STEPS, WIN, LOSS = Lever.CARD, Lever.STEPS, Lever.WIN, Lever.LOSS
TEN_THOUSAND = 10_000


# ------------------------------------------------------------------ the ones that think
def _loyal(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
    return replace(terms, loyal=run.loyal)


def _clean_name(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
    return terms if terms.debt else priced(last=2, percent=0)(run, stop, terms)


def _purse(run: RunState, stop: Stop, terms: HouseTerms) -> HouseTerms:
    return replace(terms, purse=run.fichas)


def _on_time(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return NOTHING if report.asked else Gain(debt=-5000)


def _small_change(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(fichas=to_hundreds(over, 4))


def _interest(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(fichas=500 * (max(0, report.limit - run.debt) // TEN_THOUSAND))


def _tip(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(fichas=1000)


def _collector(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(debt=-300 * len(run.deals))


def _creative_books(run: RunState, stop: Stop, report: FightReport, over: int) -> Gain:
    return Gain(debt=-1500 * sum(deal.style == "aside" for deal in run.deals))


def _strongbox(run: RunState, stop: Stop) -> Gain:
    return Gain(fichas=min(3000, to_hundreds(run.fichas, 10))) if stop.kind == "shop" else NOTHING


def _thick_skin(run: RunState, stop: Stop, amount: int) -> int:
    return 0 if run.defeats_in_act else amount // 2 - amount


def _comeback(run: RunState, stop: Stop, report: FightReport) -> Gain:
    return Gain(waits=("two_free",))


def _consolation(run: RunState, stop: Stop, report: FightReport) -> Gain:
    return Gain(fichas=2000)


_ALL = (
    # Asking for cards
    Term(id="first_free", rarity=R, lever=CARD, fight=priced(last=1, percent=0)),
    Term(id="running_tab", rarity=C, lever=CARD, fight=priced(first=2, last=2, as_card=1)),
    Term(id="long_menu", rarity=C, lever=CARD, fight=more(shown=1)),
    Term(id="second_look", rarity=C, lever=CARD, no_price=True, fight=more(swaps=1)),
    Term(id="fine_taste", rarity=R, lever=CARD, fight=weighing(1, 2, 2)),
    Term(id="deep_pocket", rarity=C, lever=CARD, no_price=True, fight=more(hold=1)),
    Term(id="loyal_client", rarity=R, lever=CARD, fight=_loyal),
    Term(id="couvert", rarity=R, lever=CARD, fight=more(gifts=1)),
    Term(id="late_night", rarity=R, lever=CARD, fight=priced(percent=50, after_step=5)),
    Term(id="encore", rarity=L, lever=CARD, fight=more(returns=1)),
    # Owing much
    Term(id="tight_rope", rarity=R, lever=CARD, fight=upgraded(over=50)),
    Term(id="big_debtor", rarity=R, lever=STEPS, fight=more(step_per_ten=100)),
    Term(id="stretched_credit", rarity=C, lever=Lever.LIMIT, no_price=True, limit=5000),
    Term(id="straight_face", rarity=C, lever=CARD, fight=priced(last=1, percent=0, over=50)),
    Term(
        id="abyss", rarity=L, lever=CARD, fight=both(priced(percent=50, over=80), upgraded(over=80))
    ),
    # Owing little
    Term(id="clean_name", rarity=R, lever=CARD, fight=_clean_name),
    Term(id="on_time", rarity=C, lever=WIN, won=_on_time),
    Term(id="small_change", rarity=C, lever=WIN, no_price=True, won=_small_change),
    Term(id="interest", rarity=R, lever=WIN, won=_interest),
    # The ruler
    Term(id="wide_step", rarity=C, lever=STEPS, fight=steps(range(1, 11), add=200)),
    Term(id="halfway", rarity=C, lever=STEPS, fight=steps(range(5, 6), add=2000)),
    Term(
        id="momentum",
        rarity=R,
        lever=STEPS,
        fight=lambda run, stop, terms: replace(terms, fresh_times=terms.fresh_times * 2),
    ),
    Term(id="head_start", rarity=C, lever=STEPS, no_price=True, fight=more(free_steps=1)),
    Term(id="final_stretch", rarity=C, lever=STEPS, fight=steps(range(8, 11), times=2)),
    # Fichas and the shop
    Term(id="tip", rarity=C, lever=WIN, no_price=True, won=_tip),
    Term(id="coupon", rarity=C, lever=Lever.SHOP, no_price=True, shop=selling(percent=-10)),
    Term(id="strongbox", rarity=R, lever=Lever.SHOP, entered=_strongbox),
    Term(id="shop_window", rarity=C, lever=Lever.SHOP, no_price=True, shop=selling(offers=1)),
    Term(id="cash_desk", rarity=R, lever=CARD, fight=_purse),
    # Losing
    Term(id="thick_skin", rarity=R, lever=LOSS, loss=_thick_skin),
    Term(id="comeback", rarity=C, lever=LOSS, lost=_comeback),
    Term(id="consolation", rarity=C, lever=LOSS, no_price=True, lost=_consolation),
    Term(id="fresh_start", rarity=L, lever=LOSS, replays=1),
    # The map
    Term(id="magnifier", rarity=C, lever=Lever.MAP, no_price=True, sees_events=True),
    Term(id="shortcut", rarity=R, lever=Lever.MAP, shortcuts=1),
    Term(id="good_bed", rarity=C, lever=Lever.REST, rest=5000),
    # The deals themselves
    Term(id="smooth_talk", rarity=R, lever=Lever.DEALS, offers=1),
    Term(id="collector", rarity=R, lever=WIN, won=_collector),
    Term(id="creative_books", rarity=L, lever=WIN, only_with_slots=True, won=_creative_books),
    Term(id="tear_up", rarity=C, lever=Lever.DEALS, broken=Gain(debt=-6000)),
)
BENEFITS: Mapping[str, Term] = {benefit.id: benefit for benefit in _ALL}
