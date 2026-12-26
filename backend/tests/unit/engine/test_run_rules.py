"""The journey: from the blessing to the third boss (F4 spec §3, §5.1, §6)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.core.types import EngineError
from app.engine.events.catalog import Rarity
from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.difficulty import ACTS
from app.engine.run.fight import fight_spec
from app.engine.run.signed import limit_of
from app.engine.run.state import Deal, RunAction, RunPhase, RunState
from tests.unit.engine.run_helpers import (
    LOSS,
    RULES,
    SEED,
    do,
    enter,
    fought,
    kinds,
    lines,
    on_the_way,
    report,
    styled,
    unstyled,
)


def legal(run: RunState, kind: str) -> list[RunAction]:
    return [action for action in RULES.legal_actions(run) if action.kind == kind]


def refused(run: RunState, kind: str, **fields: object) -> bool:
    with pytest.raises(EngineError) as caught:
        do(run, kind, **fields)
    return caught.value.code == "ILLEGAL_ACTION"


# ------------------------------------------------------------------ the start
def test_a_run_begins_owing_nothing() -> None:
    run = RULES.start("casa", 0, 0, SEED)
    assert (run.debt, run.fichas, limit_of(run)) == (0, 5000, 50_000)
    assert run.phase is RunPhase.BLESSING and run.act == 1 and run.stops[-1].id == "boss"
    assert [BOSSES[boss].act for boss in run.bosses] == [1, 2, 3]
    assert run == RULES.start("casa", 0, 0, SEED)


def test_an_unknown_creditor_lends_nothing() -> None:
    with pytest.raises(ValueError):
        RULES.start("nobody", 0, 0, SEED)


def test_three_blessings() -> None:
    run = RULES.start("casa", 0, 0, SEED)
    assert legal(run, "bless") == [RunAction("bless", index=n) for n in range(3)]
    rich = do(run, "bless", index=1)
    assert (rich.fichas, rich.phase) == (15_000, RunPhase.MAP)
    trusted = do(run, "bless", index=2)
    assert (limit_of(trusted), trusted.phase) == (55_000, RunPhase.MAP)
    offered = do(run, "bless", index=0)
    assert offered.phase is RunPhase.DEAL and len(offered.paper["offers"]) == 3
    assert all(BENEFITS[b].rarity is Rarity.COMMON for b in offered.paper["offers"])
    chosen = do(offered, "benefit", index=1)
    signed = do(chosen, "sign")  # nothing is asked in exchange
    assert signed.phase is RunPhase.MAP and signed.deals[0].price is None
    assert signed.deals[0].benefit == offered.paper["offers"][1]


# ------------------------------------------------------------------ the map
def test_i_go_one_floor_at_a_time_by_the_ways_there_are() -> None:
    run = replace(on_the_way("poker"), stops=RULES.start("casa", 0, 0, SEED).stops)
    assert {a.stop for a in legal(run, "go")} == {s.id for s in run.stops if s.floor == 1}
    first = run.stops[0]
    there = do(run, "go", stop=first.id)
    assert there.path == (first.id,) and there.phase is RunPhase.FIGHT
    back = fought(there)
    assert {a.stop for a in legal(back, "go")} == set(first.to)
    assert refused(back, "go", stop=first.id)
    assert refused(back, "go", stop="boss")


def test_atalho_goes_to_any_stop_of_the_next_floor_once_an_act() -> None:
    start = RULES.start("casa", 0, 0, SEED)
    run = replace(on_the_way("poker", benefits=("shortcut",)), stops=start.stops)
    here = next(s for s in run.stops if s.floor == 1)
    run = fought(do(run, "go", stop=here.id))
    above = {s.id for s in run.stops if s.floor == 2}
    assert {a.stop for a in legal(run, "go")} == above and above > set(here.to)
    far = min(above - set(here.to))
    used = fought(do(run, "go", stop=far))
    assert {a.stop for a in legal(used, "go")} == set(next(s for s in run.stops if s.id == far).to)
    straight = fought(do(run, "go", stop=here.to[0]))  # a way that was there spends nothing
    assert len(legal(straight, "go")) == len([s for s in run.stops if s.floor == 3])


# ------------------------------------------------------------------ the fights' accounts
def test_a_win_completes_the_ruler_then_the_deals_then_pays() -> None:
    run = enter(on_the_way("poker", benefits=("on_time", "tip"), debt=20_000))
    after = fought(run, debt=17_000, steps=3)
    assert after.phase is RunPhase.MAP and after.debt == 17_000 - 7000 - 5000
    told = lines(after)
    assert [line["kind"] for line in told] == ["step"] * 7 + ["deal", "house", "deal"]
    assert [line["step"] for line in told[:7]] == [4, 5, 6, 7, 8, 9, 10]
    assert told[7] == {"kind": "deal", "deal": 1, "amount": -5000, "fichas": 0}
    assert told[9] == {"kind": "deal", "deal": 2, "amount": 0, "fichas": 1000}


def test_what_is_over_zero_is_counted_after_every_deal() -> None:
    run = enter(on_the_way("poker", benefits=("small_change", "on_time")))
    house = lines(fought(enter(on_the_way("poker"))))[-1]["fichas"]
    after = fought(run, steps=8)  # 2000 of the ruler and 5000 of the deal, over a debt of zero
    assert after.debt == 0 and after.fichas == 5000 + house + 7000 // 4 // 100 * 100 + 100


def test_juros_reads_the_debt_once_it_is_settled() -> None:
    run = enter(on_the_way("poker", benefits=("interest",), debt=12_000))
    paid = [line["fichas"] for line in lines(fought(run)) if line["kind"] == "deal"]
    assert paid == [2000]  # 2,000 are left, so 48,000 are free


def test_what_deals_add_comes_before_what_they_take() -> None:
    """In any order of signing, and never past the limit."""
    for order in ((0, 1), (1, 0)):
        deals = (Deal(1, "tip", price="cards_left"), Deal(2, "coupon", style="cash"))
        run = enter(on_the_way("poker", deals=tuple(deals[i] for i in order), debt=49_800))
        after = fought(run, debt=49_800, steps=10, asked=2, left=2)
        assert after.debt == 48_000


def test_fichas_from_a_win() -> None:
    common, elite = set(), set()
    for n in range(300):
        run = RULES.start("casa", 0, 0, n.to_bytes(16, "big"))
        for what, seen in (("poker", common), ("elite poker", elite)):
            road = replace(on_the_way(what), streams=run.streams)
            seen.add(fought(enter(road)).fichas - 5000)
    assert (min(common), max(common)) == (4000, 6000) and len(common) == 21
    assert (min(elite), max(elite)) == (8000, 10_000) and len(elite) == 21


def test_an_elite_beaten_negotiates_a_deal() -> None:
    after = fought(enter(on_the_way("elite chess")))
    assert after.phase is RunPhase.DEAL and len(after.paper["offers"]) == 3
    assert do(after, "decline").phase is RunPhase.MAP


def test_a_defeat_at_exactly_the_limit_leaves_me_alive() -> None:
    after = fought(enter(on_the_way("poker", debt=50_000 - LOSS)), "lose")
    assert after.debt == 50_000 and after.phase is RunPhase.MAP and after.fichas == 5000


def test_a_defeat_past_the_limit_ends_the_run() -> None:
    after = fought(enter(on_the_way("poker", debt=50_100 - LOSS)), "lose")
    assert after.phase is RunPhase.OVER and not after.won and after.debt == 50_100
    assert lines(after)[-1]["kind"] == "collected" and not RULES.legal_actions(after)


def test_a_defeat_costs_more_in_each_act() -> None:
    for act, amount in ((1, 15_000), (2, 20_000), (3, 25_000)):
        assert fought(enter(on_the_way("poker", act=act)), "lose").debt == amount


def test_a_draw_adds_half_and_stops_at_the_limit() -> None:
    after = fought(enter(on_the_way("chess", act=2, debt=1000)), "draw")
    assert (
        after.debt == 1000 + ACTS[1].defeat // 2
        and after.fichas == 5000
        and after.defeats_in_act == 0
    )
    assert fought(enter(on_the_way("chess", debt=48_000)), "draw").debt == 50_000


def test_the_fight_pays_and_counts_in_its_own_way() -> None:
    run = enter(on_the_way("poker", benefits=("cash_desk", "loyal_client")))
    after = fought(run, "lose", purse=1500, loyal=3)
    assert (after.fichas, after.loyal) == (1500, 3)


def test_what_waits_for_a_fight_is_spent_in_it() -> None:
    run = fought(enter(on_the_way("poker", "chess", "blackjack", benefits=("comeback",))), "lose")
    assert run.waiting == ("two_free",)
    run = enter(run)
    assert run.waiting == ("two_free",)  # the fight still reads it
    assert fought(run).waiting == ()
    assert fought(run, "lose").waiting == ("two_free",)  # lost again: promised again


# ------------------------------------------------------------------ the boss
def test_the_boss() -> None:
    run = enter(on_the_way(debt=30_000))
    assert run.path[-1] == "boss" and run.phase is RunPhase.FIGHT
    won = fought(run, debt=44_000, asked=4, steps=6)
    assert (won.debt, won.phase) == (0, RunPhase.SHARE)
    lost = fought(run, "lose", debt=44_000)
    assert (lost.phase, lost.won) == (RunPhase.OVER, False)
    again = fought(run, "draw", debt=44_000, asked=4, steps=6)
    assert (again.phase, again.attempt) == (RunPhase.FIGHT, 1)
    assert (again.debt, again.asked, again.steps) == (44_000, 4, 6)


def test_the_last_boss_wins_the_run() -> None:
    after = fought(enter(on_the_way(act=3, debt=30_000)))
    assert (after.phase, after.won, after.debt) == (RunPhase.OVER, True, 0)


def test_the_share_of_the_boss() -> None:
    priced = (Deal(1, "tip", price="limit_1500"), Deal(2, "coupon", style="aside", bought=True))
    run = fought(enter(on_the_way(deals=priced, defeats_in_act=2, shortcuts_used=1)))
    rich = do(run, "share", index=0)
    assert rich.phase is RunPhase.DEAL and rich.fichas == 20_000 and rich.act == 1
    better = (Rarity.RARE, Rarity.LEGENDARY)
    assert all(BENEFITS[b].rarity in better for b in rich.paper["offers"])
    on = do(rich, "decline")
    clean = do(run, "share", index=1)
    assert [(d.price, d.bought) for d in clean.deals] == [(None, False)] * 2
    assert clean.deals[1].style == "aside"
    for after in (on, clean):
        assert (after.act, after.phase, after.path, after.debt) == (2, RunPhase.MAP, (), 0)
        assert (after.defeats_in_act, after.shortcuts_used) == (0, 0)
        assert after.stops[-1].id == "boss" and after.stops != run.stops
    nothing = fought(enter(on_the_way(benefits=("tip",))))
    assert legal(nothing, "share") == [RunAction("share", index=0)]  # no price to take away


def test_an_act_that_begins_in_debt() -> None:
    run = fought(enter(on_the_way(deals=(Deal(1, "tip", price="act_2000"),))))
    assert do(do(run, "share", index=0), "decline").debt == 2000
    assert do(run, "share", index=1).debt == 0


# ------------------------------------------------------------------ what saves me
def test_the_guarantor_saves_once_and_is_gone() -> None:
    deals = (Deal(1, "tip", style="guarantor"), Deal(2, "coupon"))
    saved = fought(enter(on_the_way("poker", "poker", deals=deals, debt=45_000)), "lose")
    assert (saved.phase, saved.debt) == (RunPhase.MAP, 50_000)
    assert [deal.uid for deal in saved.deals] == [2]
    assert fought(enter(saved), "lose").phase is RunPhase.OVER
    boss = fought(enter(on_the_way(deals=deals, debt=9000)), "lose", debt=12_000, asked=2, steps=3)
    assert (boss.phase, boss.attempt, boss.debt) == (RunPhase.FIGHT, 1, 12_000)
    assert (boss.asked, boss.steps) == (2, 3)
    assert [deal.uid for deal in boss.deals] == [2]
    safe = fought(enter(on_the_way("poker", deals=deals)), "lose")
    assert len(safe.deals) == 2  # he pays only for the defeat that would end the run


def test_a_guarantor_whose_deal_held_the_limit_up() -> None:
    deals = (Deal(1, "stretched_credit", style="guarantor"),)
    saved = fought(enter(on_the_way("poker", deals=deals, debt=52_000)), "lose")
    assert (saved.debt, limit_of(saved)) == (50_000, 50_000)


def test_recomeco_replays_a_lost_fight_as_if_it_had_not_happened() -> None:
    run = enter(on_the_way("poker", "chess", benefits=("fresh_start", "cash_desk"), debt=7000))
    lost = fought(run, "lose", debt=15_000, asked=3, steps=2, purse=100)
    assert lost.phase is RunPhase.LOST_FIGHT and kinds(lost) == {"accept", "again"}
    again = do(lost, "again")
    assert (again.phase, again.attempt) == (RunPhase.FIGHT, 1)
    assert (again.debt, again.asked, again.steps, again.fichas) == (7000, 0, 0, 5000)
    assert do(lost, "accept").debt == 15_000 + LOSS
    twice = fought(again, "lose")
    assert twice.phase is RunPhase.MAP and twice.debt == 7000 + LOSS  # once in a run
    assert fought(enter(on_the_way(benefits=("fresh_start",))), "lose").phase is RunPhase.OVER


# ------------------------------------------------------------------ negotiating
def negotiating(**changes: object) -> RunState:
    return fought(enter(on_the_way("elite poker", **changes)))  # type: ignore[arg-type]


def choose(run: RunState, benefit: str, price: str | None = None) -> RunState:
    """The negotiation as if the house had offered this."""
    paper = {**run.paper, "offers": [benefit], "benefit": None}
    run = do(replace(run, paper=paper), "benefit", index=0)
    if price is not None:
        run = replace(run, paper={**run.paper, "prices": [price]})
        run = do(run, "price", index=0)
    return run


def test_negotiating() -> None:
    run = negotiating()
    assert kinds(run) == {"benefit", "decline"}
    assert do(run, "decline").deals == () and do(run, "decline").fichas == run.fichas
    picked = choose(run, "running_tab")
    assert kinds(picked) == {"price", "decline"} and len(picked.paper["prices"]) == 2
    ready = do(picked, "price", index=1)
    assert kinds(ready) == {"sign", "decline"}
    signed = do(unstyled(ready), "sign")
    assert signed.deals == (Deal(1, "running_tab", picked.paper["prices"][1]),)
    assert signed.phase is RunPhase.MAP and signed.next_uid == 2
    assert kinds(choose(run, "tip")) == {"sign", "decline"}  # it asks for nothing in exchange


def test_boa_conversa_shows_one_more() -> None:
    assert len(negotiating(benefits=("smooth_talk",)).paper["offers"]) == 4


FULL = tuple(Deal(n, b) for n, b in enumerate(("tip", "coupon", "magnifier", "couvert", "halfway")))


def test_a_full_desk_breaks_one_to_sign() -> None:
    ready = unstyled(choose(negotiating(deals=FULL, next_uid=9), "deep_pocket"))
    assert legal(ready, "sign") == [RunAction("sign", deal=n) for n in range(5)]
    signed = do(ready, "sign", deal=2)
    assert [deal.uid for deal in signed.deals] == [0, 1, 3, 4, 9]
    lucky = do(styled(ready, "aside"), "sign", deal=2)
    assert [deal.uid for deal in lucky.deals] == [0, 1, 2, 3, 4, 9]  # it takes no place
    assert lucky.deals[-1] == Deal(9, "deep_pocket", style="aside")
    apart = (replace(FULL[0], style="aside"), *FULL[1:])
    free = unstyled(choose(negotiating(deals=apart, next_uid=9), "deep_pocket"))
    assert legal(free, "sign") == [RunAction("sign")]  # there is a place


def test_a_deal_may_come_without_its_price() -> None:
    ready = choose(negotiating(), "running_tab", "limit_1500")
    clean = do(styled(ready, "clean"), "sign").deals[0]
    assert clean == Deal(1, "running_tab", None, "clean")


WAY_OUT: dict[RunPhase, tuple[str, dict[str, int]]] = {
    RunPhase.DEAL: ("decline", {}),
    RunPhase.SHOP: ("leave", {}),
    RunPhase.REST: ("leave", {}),
    RunPhase.EVENT: ("choose", {"index": 1}),  # the dice, left alone
}


def test_a_deal_may_be_broken_in_any_phase_but_a_fight() -> None:
    deals = (Deal(1, "tip"), Deal(2, "coupon", price="break_3000"), Deal(3, "tear_up"))
    run = on_the_way("shop", "event", "elite poker", "rest", deals=deals, debt=20_000)
    seen = set()
    while run.phase is not RunPhase.SHARE:
        if run.phase is RunPhase.MAP:
            run = enter(run)
        seen.add(run.phase)
        if run.phase is RunPhase.FIGHT:
            assert "break" not in kinds(run)
            run = fought(run, debt=20_000)
            continue
        assert len(legal(run, "break")) == 3
        broken = do(run, "break", deal=2)
        assert [d.uid for d in broken.deals] == [1, 3] and broken.phase is run.phase
        assert broken.fichas == run.fichas - 3000 and broken.debt == max(0, run.debt - 6000)
        run = do(run, WAY_OUT[run.phase][0], **WAY_OUT[run.phase][1])
    assert seen >= {RunPhase.SHOP, RunPhase.EVENT, RunPhase.FIGHT, RunPhase.DEAL, RunPhase.REST}
    assert len(legal(run, "break")) == 3
    poor = replace(on_the_way("shop", deals=deals), fichas=2900)
    assert [a.deal for a in legal(poor, "break")] == [1, 3]


def test_breaking_is_refused_when_the_debt_would_pass_the_limit() -> None:
    deals = (Deal(1, "stretched_credit"), Deal(2, "tip"))
    run = on_the_way("shop", deals=deals, debt=50_100)
    assert [a.deal for a in legal(run, "break")] == [2] and refused(run, "break", deal=1)
    assert legal(replace(run, debt=50_000), "break")[0].deal == 1
    torn = replace(run, deals=(*deals, Deal(3, "tear_up")))  # breaking takes 6,000 off
    assert len(legal(torn, "break")) == 3


def test_a_price_that_lowers_the_limit_is_not_signed_above_it() -> None:
    ready = choose(negotiating(debt=0), "running_tab", "limit_1500")
    assert "sign" in kinds(replace(ready, debt=48_500))
    assert kinds(replace(ready, debt=48_600)) == {"decline"}


def test_a_limit_that_falls_under_the_debt_only_stops_the_asks() -> None:
    from app.engine.house import open_account, refusal
    from app.engine.run.fight import fight_spec

    run = on_the_way("shop", "rest", "poker", deals=(Deal(1, "tip"),), debt=51_000)
    run = do(enter(run), "leave")
    run = do(enter(run), "leave")
    fight = enter(run)
    assert fight.debt == 51_000 and fight.phase is RunPhase.FIGHT
    duel = fight_spec(fight).config.duel
    account, _ = open_account(duel.terms, SEED, {"poker.x": Rarity.COMMON})
    assert refusal(account, (), lambda card: True) == "limit"
    assert fought(fight).debt == 41_000
    assert fought(fight, "draw").debt == 51_000  # nothing more fits
    assert fought(fight, "lose").phase is RunPhase.OVER


# ------------------------------------------------------------------ the shop
def shop(**changes: object) -> RunState:
    fields = {"fichas": 40_000, "debt": 9300, **changes}
    return enter(on_the_way("shop", "poker", **fields))  # type: ignore[arg-type]


def stocked(run: RunState, *benefits: str) -> RunState:
    stock = [{"benefit": b, "prices": None, "sold": False} for b in benefits]
    return replace(run, paper={**run.paper, "stock": stock})


def test_shop() -> None:
    run = stocked(shop(), "running_tab", "couvert", "abyss")
    whole, less = [], []
    for index in range(3):
        bought = do(run, "buy", index=index)
        assert bought.phase is RunPhase.DEAL and bought.fichas == 40_000  # nothing paid yet
        back = do(bought, "decline")
        assert back.phase is RunPhase.SHOP and back.fichas == 40_000
        assert do(back, "buy", index=index).paper["prices"] == bought.paper["prices"]
        # signed as it is, it costs the whole sum and asks for nothing in exchange
        signed = do(unstyled(bought), "sign")
        whole.append(40_000 - signed.fichas)
        assert signed.deals[0].price is None
        # or less Fichas, for one of the two terms
        haggled = do(unstyled(do(bought, "price", index=1)), "sign")
        less.append(40_000 - haggled.fichas)
        assert haggled.deals[0].price == bought.paper["prices"][1]
        for after in (signed, haggled):
            assert after.phase is RunPhase.SHOP and len(after.deals) == 1
            assert index not in {a.index for a in legal(after, "buy")}
    assert (whole, less) == ([8000, 12_000, 16_000], [3000, 7000, 11_000])
    assert {a.index for a in legal(replace(run, fichas=7000), "buy")} == {0, 1}
    assert do(run, "leave").phase is RunPhase.MAP


def test_who_cannot_pay_the_whole_sum_may_only_haggle() -> None:
    bought = do(stocked(shop(fichas=7000), "couvert"), "buy", index=0)
    assert kinds(bought) == {"price", "decline"}
    assert do(unstyled(do(bought, "price", index=0)), "sign").fichas == 0
    assert not legal(stocked(shop(fichas=6900), "couvert"), "buy")


def test_a_deal_that_never_asks_for_anything_has_one_price() -> None:
    run = stocked(shop(fichas=8000), "tip")
    bought = do(run, "buy", index=0)
    assert kinds(bought) == {"sign", "decline"} and bought.paper["less"] is None
    assert do(unstyled(bought), "sign").fichas == 0
    assert not legal(replace(run, fichas=7900), "buy")


def test_haggling_and_clearing_it_costs_the_whole_sum() -> None:
    for taxes in ({}, {"benefits": ("coupon",)}, {"waiting": ("dear_shop",)}):
        run = stocked(shop(**taxes), "couvert")
        whole = do(unstyled(do(run, "buy", index=0)), "sign")
        bought = do(run, "buy", index=0)
        # not the one that makes the shop itself dearer
        index = next(n for n, price in enumerate(bought.paper["prices"]) if price != "shop_10")
        cheap = do(unstyled(do(bought, "price", index=index)), "sign")
        assert do(cheap, "strip", deal=cheap.deals[-1].uid).fichas == whole.fichas


def test_what_is_won_is_not_signed_without_its_price() -> None:
    won = fought(enter(on_the_way("elite chess")))
    won = do(replace(won, paper={**won.paper, "offers": ["couvert"]}), "benefit", index=0)
    assert kinds(won) == {"price", "decline"} and won.paper["less"] is None


def test_the_stock_is_drawn_on_the_way_in_and_never_again() -> None:
    run = shop()
    assert len(run.paper["stock"]) == 3
    paid = do(run, "pay", amount=1000)
    assert paid.paper["stock"] == run.paper["stock"]
    assert len(shop(benefits=("shop_window",)).paper["stock"]) == 4


def test_a_price_paid_meanwhile_is_not_asked_for_twice() -> None:
    run = stocked(shop(fichas=90_000), "running_tab", "halfway")
    bought = do(run, "buy", index=0)
    price = bought.paper["prices"][0]
    signed = do(unstyled(do(bought, "price", index=0)), "sign")
    stock = [dict(item) for item in signed.paper["stock"]]
    other = next(
        p for p in PRICES if PRICES[p].lever is not BENEFITS["halfway"].lever and p != price
    )
    stock[1]["prices"] = [price, other]
    again = do(replace(signed, paper={**signed.paper, "stock": stock}), "buy", index=1)
    assert price not in again.paper["prices"] and len(again.paper["prices"]) == 2


def test_every_shop_sells_the_strip() -> None:
    deals = (Deal(1, "tip"), Deal(2, "coupon", "limit_1500"), Deal(3, "couvert", "rest_2000"))
    run = shop(deals=(deals[0], replace(deals[1], benefit="halfway"), deals[2]))
    assert [a.deal for a in legal(run, "strip")] == [2, 3]
    after = do(run, "strip", deal=2)
    assert after.fichas == 35_000 and after.deals[1].price is None
    assert not legal(after, "strip")  # one a visit
    assert not legal(replace(run, fichas=4900), "strip")


def test_paying_the_debt() -> None:
    run = shop()
    assert [a.amount for a in legal(run, "pay")] == [n * 1000 for n in range(1, 11)]
    part = do(run, "pay", amount=4000)
    assert (part.debt, part.fichas) == (5300, 36_000)
    whole = do(run, "pay", amount=10_000)
    assert (whole.debt, whole.fichas) == (0, 30_700)  # one for one, to the last chip
    assert not legal(whole, "pay") and refused(run, "pay", amount=1500)
    assert [a.amount for a in legal(replace(run, fichas=2900), "pay")] == [1000, 2000]


def test_what_the_shop_charges() -> None:
    def paid(run: RunState) -> int:
        run = stocked(run, "deep_pocket")
        return run.fichas - do(unstyled(do(run, "buy", index=0)), "sign").fichas

    assert paid(shop()) == 8000
    assert paid(shop(benefits=("coupon",))) == 7200
    assert paid(shop(deals=(Deal(1, "tip", "shop_10"),))) == 8800
    angry = shop(waiting=("dear_shop",))
    assert paid(angry) == 9600 and do(angry, "leave").waiting == ()
    assert shop(benefits=("strongbox",)).fichas == 43_000


# ------------------------------------------------------------------ the rest
def rest(**changes: object) -> RunState:
    fields = {"fichas": 60_000, "debt": 24_000, **changes}
    return enter(on_the_way("rest", **fields))  # type: ignore[arg-type]


def test_rest() -> None:
    run = rest()
    slept = do(run, "soothe")
    assert slept.debt == 14_000 and kinds(slept) == {"pay", "leave"}
    assert do(rest(benefits=("good_bed",)), "soothe").debt == 9000
    assert do(rest(deals=(Deal(1, "tip", "rest_2000"),)), "soothe").debt == 16_000
    assert "soothe" not in kinds(rest(debt=0))
    deals = tuple(Deal(n, b) for n, b in enumerate(("tip", "coupon", "couvert", "halfway"), 1))
    costs = {}
    for style in ("cash", "guarantor", "aside"):
        after = do(rest(deals=deals), "style", deal=1, style=style)
        costs[style] = 60_000 - after.fichas
        assert after.deals[0] == Deal(1, "tip", style=style, bought=True)
        assert kinds(after) == {"pay", "leave", "break"}  # one thing a night
    assert costs == {"cash": 8000, "guarantor": 10_000, "aside": 10_000}
    assert refused(rest(deals=deals), "style", deal=1, style="clean")
    dressed = rest(deals=(replace(deals[0], style="cash"), *deals[1:]))
    assert {a.deal for a in legal(dressed, "style")} == {2, 3, 4}


def test_each_aside_costs_more_than_the_last() -> None:
    costs = []
    for before in range(4):
        run = rest(benefits=("tip",), styles_bought=("aside",) * before)
        costs.append(60_000 - do(run, "style", deal=1, style="aside").fichas)
    assert costs == [10_000, 20_000, 30_000, 30_000]
    dear = rest(deals=(Deal(1, "tip", "styles_2000"),))
    assert do(dear, "style", deal=1, style="cash").fichas == 50_000
    assert do(rest(benefits=("tip",)), "style", deal=1, style="aside").styles_bought == ("aside",)


def test_o_agiota_sells_no_aside_and_fills_no_desk() -> None:
    many = tuple(Deal(n, b) for n, b in enumerate(list(BENEFITS)[:12]))
    run = rest(creditor="agiota", deals=many)
    assert {a.style for a in legal(run, "style")} == {"cash", "guarantor"}
    ready = choose(negotiating(creditor="agiota", deals=many, next_uid=20), "good_bed")
    assert "sign" not in kinds(ready)  # it comes with a price, still to be chosen
    ready = do(ready, "price", index=0)
    assert legal(ready, "sign") == [RunAction("sign")]


def test_an_aside_that_was_bought_adds_3000_to_each_defeat_until_stripped() -> None:
    lucky, bought = Deal(1, "tip", style="aside"), Deal(1, "tip", style="aside", bought=True)
    assert fought(enter(on_the_way("poker", deals=(lucky,))), "lose").debt == LOSS
    assert fought(enter(on_the_way("poker", deals=(bought,))), "lose").debt == LOSS + 3000
    stripped = do(shop(deals=(bought,), debt=0), "strip", deal=1)
    assert stripped.deals == (lucky,)


# ------------------------------------------------------------------ what a client may send
def test_a_client_never_says_how_a_fight_ended() -> None:
    for data in ({"kind": "fight_over", "report": {}}, {"kind": "nothing"}, {}, {"kind": 3}):
        with pytest.raises(EngineError):
            RULES.parse_action(data)
    with pytest.raises(EngineError):
        RULES.parse_action({"kind": "pay", "amount": "1000"})
    with pytest.raises(EngineError):
        RULES.parse_action({"kind": "bless", "index": True})
    assert RULES.parse_action({"kind": "go", "stop": "1-0"}) == RunAction("go", stop="1-0")
    assert RULES.parse_action({"kind": "style", "deal": 2, "style": "cash"}) == RunAction(
        "style", deal=2, style="cash"
    )


def test_a_fight_ends_only_while_there_is_one() -> None:
    with pytest.raises(EngineError):
        RULES.apply(on_the_way("poker"), RunAction("fight_over", report=report()))
    with pytest.raises(EngineError):
        RULES.apply(enter(on_the_way("poker")), RunAction("fight_over"))


def test_a_void_fight_begins_again_as_if_it_had_not() -> None:
    """The server's word when a fight can no longer go on (the rules changed under it)."""
    fight = enter(on_the_way("poker", debt=7000))
    again = do(fight, "fight_void")
    assert again == replace(fight, attempt=1)
    assert fight_spec(again).config == fight_spec(fight).config
    with pytest.raises(EngineError):
        do(on_the_way("poker"), "fight_void")
    with pytest.raises(EngineError):
        RULES.parse_action({"kind": "fight_void"})  # never a client's
