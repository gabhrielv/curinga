"""The fifteen events, with the spec's own numbers (F4 spec §9)."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace
from typing import Any

import pytest

from app.engine.core.types import EngineError
from app.engine.events.catalog import Rarity
from app.engine.house import open_account, refusal
from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS
from app.engine.run.events import EVENTS, events_of
from app.engine.run.fight import fight_spec
from app.engine.run.signed import limit_of
from app.engine.run.state import Deal, RunAction, RunPhase, RunState
from tests.unit.engine.run_helpers import (
    LOSS,
    RULES,
    do,
    enter,
    fought,
    kinds,
    lines,
    on_the_way,
    unstyled,
)


def meeting(event: str, *then: str, n: int = 0, **changes: Any) -> RunState:
    """Standing before this event, with 20,000 Fichas and 20,000 owed."""
    run = on_the_way("event", *then, **{"fichas": 20_000, "debt": 20_000, **changes})
    first, *rest = run.stops
    seeded = RULES.start("casa", 0, 0, n.to_bytes(16, "big")).streams
    return enter(replace(run, stops=(replace(first, event=event), *rest), streams=seeded))


def index_of(event: str, choice: str) -> int:
    return [c.id for c in EVENTS[event].choices].index(choice)


def pick(run: RunState, choice: str, **fields: Any) -> RunState:
    event = run.paper["event"]
    return do(run, "choose", index=index_of(event, choice), **fields)


def open_choices(run: RunState) -> set[str]:
    event = EVENTS[run.paper["event"]]
    return {
        event.choices[a.index].id
        for a in RULES.legal_actions(run)
        if a.kind == "choose" and a.index is not None
    }


Money = tuple[int, int]
PLAIN: list[tuple[str, str, Money]] = [  # what is left of 20,000 Fichas and 20,000 owed
    ("tired_dealer", "take", (28_000, 20_000)),
    ("loan", "take", (35_000, 40_000)),
    ("accountant", "pay", (14_000, 10_000)),
    ("safe", "take", (32_000, 28_000)),
    ("inspector", "pay", (14_000, 20_000)),
    ("blind_bet", "take", (20_000, 20_000)),
    ("fountain", "drink", (20_000, 15_000)),
    ("torn_map", "sell", (25_000, 20_000)),
]


@pytest.mark.parametrize(("event", "choice", "left"), PLAIN)
def test_what_a_choice_costs_and_gives(event: str, choice: str, left: Money) -> None:
    after = pick(meeting(event), choice)
    assert (after.fichas, after.debt) == left and after.phase is RunPhase.MAP


def test_there_are_fifteen() -> None:
    assert len(EVENTS) == 15 and all(key == event.id for key, event in EVENTS.items())
    assert all(2 <= len(event.choices) <= 3 for event in EVENTS.values())


def test_every_event_has_a_way_out_that_costs_nothing() -> None:
    for event in EVENTS:
        if event == "wandering_teller":
            assert "leave" in open_choices(meeting(event))
        poor = meeting(event, fichas=0, debt=50_000)
        assert open_choices(poor), event
        for choice in open_choices(poor):
            after = pick(poor, choice)
            if after.phase is RunPhase.DEAL:
                assert "decline" in kinds(after)
            assert after.fichas >= 0 and after.debt <= 50_000


def test_a_choice_i_cannot_pay_or_that_passes_the_limit_is_not_legal() -> None:
    assert open_choices(meeting("loan", debt=30_000)) == {"take", "leave"}
    assert open_choices(meeting("loan", debt=30_100)) == {"leave"}
    assert open_choices(meeting("accountant", fichas=6000)) == {"pay", "leave"}
    assert open_choices(meeting("accountant", fichas=5900)) == {"leave"}
    assert open_choices(meeting("accountant", debt=0)) == {"leave"}  # nothing to take off
    assert open_choices(meeting("dice", fichas=4900)) == {"leave"}
    assert open_choices(meeting("inspector", fichas=5900)) == {"lose"}
    with pytest.raises(EngineError):
        pick(meeting("loan", debt=30_100), "take")


def test_the_dice_double_half_of_the_time() -> None:
    ends = Counter(pick(meeting("dice", n=n), "bet").fichas for n in range(4000))
    assert set(ends) == {15_000, 25_000}
    assert 0.48 <= ends[25_000] / 4000 <= 0.52


def test_the_tired_dealer_gives_the_next_foe_a_card() -> None:
    run = pick(meeting("tired_dealer", "poker", "chess"), "take")
    fight = enter(run)
    assert fight_spec(fight).config.duel.foe_cards == 1
    assert fight_spec(enter(fought(fight))).config.duel.foe_cards == 0


def test_the_forgotten_drawer() -> None:
    run = meeting("drawer")
    common = pick(run, "common")
    assert common.phase is RunPhase.DEAL and common.debt == 20_000
    assert {BENEFITS[b].rarity for b in common.paper["offers"]} == {Rarity.COMMON}
    rare = pick(run, "rare")
    assert {BENEFITS[b].rarity for b in rare.paper["offers"]} == {Rarity.RARE}
    assert do(rare, "decline").debt == 20_000  # the 6,000 come with the signature
    signed = sign_first(rare)
    assert signed.debt == 26_000 and len(signed.deals) == 1
    assert open_choices(meeting("drawer", debt=44_100)) == {"common", "leave"}


def sign_first(run: RunState) -> RunState:
    run = do(run, "benefit", index=0)
    if "price" in kinds(run):
        run = do(run, "price", index=0)
    return do(unstyled(run), "sign")


def test_the_altar_asks_for_nothing_but_debt() -> None:
    altar = pick(meeting("altar"), "sign")
    assert {BENEFITS[b].rarity for b in altar.paper["offers"]} == {Rarity.RARE}
    signed = sign_first(altar)
    assert signed.debt == 32_000 and signed.deals[0].price is None


def test_the_collector_trades_one_deal_for_a_rarer() -> None:
    deals = (Deal(1, "tip"), Deal(2, "couvert", "limit_1500"), Deal(3, "encore"))
    run = meeting("collector", deals=deals, next_uid=4)
    trades = [a.deal for a in RULES.legal_actions(run) if a.kind == "choose" and a.deal]
    assert trades == [1, 2]  # there is nothing above a legendary
    for uid, rarity in ((1, Rarity.RARE), (2, Rarity.LEGENDARY)):
        offered = pick(run, "trade", deal=uid)
        assert {BENEFITS[b].rarity for b in offered.paper["offers"]} == {rarity}
        assert do(offered, "decline").deals == deals  # he gives mine back
        signed = sign_first(offered)
        assert uid not in {d.uid for d in signed.deals} and len(signed.deals) == 3
    full = tuple(
        Deal(n, b) for n, b in enumerate(("tip", "coupon", "magnifier", "halfway", "tear_up"))
    )
    traded = sign_first(pick(meeting("collector", deals=full, next_uid=9), "trade", deal=0))
    assert [d.uid for d in traded.deals] == [1, 2, 3, 4, 9]  # its place is free, and
    assert traded.debt == 20_000  # nothing was broken, so nothing is taken off


def test_the_mirror_passes_a_style_on() -> None:
    deals = (
        Deal(1, "tip", style="aside", bought=True),
        Deal(2, "couvert", "limit_1500"),
        Deal(3, "coupon", style="cash"),
    )
    run = meeting("mirror", deals=deals)
    ways = {(a.deal, a.other) for a in RULES.legal_actions(run) if a.kind == "choose" and a.deal}
    assert ways == {(1, 2), (3, 2)}  # a deal holds one style
    after = pick(run, "pass", deal=1, other=2)
    assert after.deals == (
        Deal(1, "tip"),
        Deal(2, "couvert", "limit_1500", "aside", True),
        deals[2],
    )
    clean = (Deal(1, "tip", style="clean"), Deal(2, "couvert", "limit_1500"))
    after = pick(meeting("mirror", deals=clean), "pass", deal=1, other=2)
    assert after.deals == (Deal(1, "tip"), Deal(2, "couvert", None, "clean"))
    assert open_choices(meeting("mirror")) == {"leave"}


def test_the_fiscal_takes_a_drawn_deal_or_6000() -> None:
    deals = tuple(Deal(n, b) for n, b in enumerate(("tip", "coupon", "stretched_credit")))
    lost = Counter()
    for n in range(300):
        after = pick(meeting("inspector", deals=deals, n=n), "lose")
        (gone,) = {d.uid for d in deals} - {d.uid for d in after.deals}
        lost[gone] += 1
    assert len(lost) == 3 and min(lost.values()) > 70
    assert pick(meeting("inspector"), "lose").phase is RunPhase.MAP  # nothing to take
    deep = meeting("inspector", deals=(deals[2],), debt=54_000)
    after = pick(deep, "lose")
    assert after.debt == 54_000 > limit_of(after) and after.phase is RunPhase.MAP


def test_above_the_limit_the_run_goes_on_until_the_next_defeat() -> None:
    above = on_the_way("poker", "shop", debt=54_000, fichas=30_000, deals=(Deal(1, "tip"),))
    fight = enter(above)
    terms = fight_spec(fight).config.duel.terms
    account, _ = open_account(terms, bytes(16), {"poker.x": Rarity.COMMON})
    assert refusal(account, (), lambda card: True) == "limit"  # nothing can be asked for
    assert fought(fight, "lose").phase is RunPhase.OVER
    assert fought(fight, "draw").debt == 54_000  # and nothing else adds to it
    won = fought(fight)
    assert won.debt == 44_000 and enter(won).phase is RunPhase.SHOP
    shop = enter(replace(won, debt=54_000))
    assert "break" in kinds(shop)  # a deal that does not hold the limit can still go
    assert do(shop, "pay", amount=4000).debt == limit_of(shop)


def test_the_blind_bet_waits_for_the_next_fight() -> None:
    run = pick(meeting("blind_bet", "rest", "poker", "chess"), "take")
    run = do(enter(run), "leave")
    fight = enter(run)
    won = fought(fight)
    assert won.phase is RunPhase.DEAL and won.waiting == ()
    assert do(won, "decline").phase is RunPhase.MAP
    lost = fought(fight, "lose")
    assert lost.debt == 20_000 + 2 * LOSS and lost.waiting == ()
    assert lines(lost)[-1] == {
        "kind": "promise",
        "promise": "blind_bet",
        "amount": LOSS,
        "fichas": 0,
    }
    drawn = fought(fight, "draw")
    assert drawn.phase is RunPhase.MAP and drawn.waiting == ()


def test_the_blind_bet_at_an_elite_and_at_the_boss() -> None:
    elite = fought(enter(pick(meeting("blind_bet", "elite poker"), "take")))
    second = do(elite, "decline")
    assert elite.phase is second.phase is RunPhase.DEAL  # the elite's, then the bet's
    assert do(second, "decline").phase is RunPhase.MAP
    boss = fought(enter(pick(meeting("blind_bet", debt=0), "take")))
    assert boss.phase is RunPhase.SHARE
    after = do(do(boss, "share", index=0), "decline")
    assert (after.act, after.phase) == (2, RunPhase.DEAL)
    assert do(after, "decline").phase is RunPhase.MAP


def test_the_fountain_washes_a_price_away() -> None:
    deals = (
        Deal(1, "tip"),
        Deal(2, "couvert", "limit_1500"),
        Deal(3, "coupon", None, "aside", True),
    )
    run = meeting("fountain", deals=deals)
    assert [a.deal for a in RULES.legal_actions(run) if a.kind == "choose" and a.deal] == [2, 3]
    after = pick(run, "wash", deal=2)
    assert after.deals[1] == Deal(2, "couvert") and after.debt == 23_000
    assert open_choices(meeting("fountain", deals=deals, debt=48_000)) == {"drink", "leave"}


def test_the_peddler_sells_one_at_half() -> None:
    half = {Rarity.COMMON: 4000, Rarity.RARE: 6000, Rarity.LEGENDARY: 8000}
    met = Counter()
    for n in range(200):
        run = meeting("peddler", n=n)
        benefit = BENEFITS[run.paper["benefit"]]
        assert benefit.rarity is not None
        met[benefit.rarity] += 1
        assert RULES.view(run)["paper"]["cost"] == half[benefit.rarity]
        bought = pick(run, "buy")
        assert bought.phase is RunPhase.DEAL and bought.paper["benefit"] == benefit.id
        assert do(bought, "decline").fichas == 20_000
        if "price" in kinds(bought):
            bought = do(bought, "price", index=0)
        signed = do(unstyled(bought), "sign")
        assert signed.fichas == 20_000 - half[benefit.rarity] and signed.phase is RunPhase.MAP
    assert set(met) == set(Rarity)
    poor = meeting("peddler", fichas=3900)
    assert open_choices(poor) == {"leave"}
    every = tuple(Deal(n, b) for n, b in enumerate(BENEFITS))
    assert open_choices(meeting("peddler", deals=every, creditor="agiota")) == {"leave"}


def test_the_torn_map_shows_this_acts_events() -> None:
    run = on_the_way("event", "event", "poker")
    after = pick(replace_event(run, "torn_map"), "read")
    assert [stop["event"] for stop in RULES.view(after)["map"][:2]] == ["torn_map", "dice"]
    beyond = replace(after, act=2, path=())
    assert RULES.view(beyond)["map"][1]["event"] is None


def replace_event(run: RunState, event: str) -> RunState:
    first, *rest = run.stops
    return enter(replace(run, stops=(replace(first, event=event), *rest)))


def test_the_fortune_teller_swaps_the_next_boss() -> None:
    swapped = Counter()
    for n in range(60):
        run = meeting("wandering_teller", n=n, bosses=("baron", "landlady", "magnate"))
        boss = RULES.view(run)["paper"]["boss"]
        assert (boss["id"], boss["game"]) == ("landlady", "blackjack")
        after = pick(run, "swap")
        assert after.bosses[0] == "baron" and after.bosses[2] == "magnate"
        assert BOSSES[after.bosses[1]].act == 2
        swapped[after.bosses[1]] += 1
    assert set(swapped) == {"baron", "ice_queen"}


def test_the_fortune_teller_is_not_in_act_3() -> None:
    assert set(events_of(1)) == set(events_of(2)) == set(EVENTS)
    assert set(events_of(3)) == set(EVENTS) - {"wandering_teller"}


def test_what_an_event_did_is_told() -> None:
    deals = (Deal(1, "tip"),)
    run = meeting("inspector", deals=deals)
    (fact,) = RULES.apply(run, RunAction("choose", index=0)).facts
    assert fact.name == "event_over" and fact.data["lost"] == ["tip"]
    run = meeting("safe")
    (fact,) = RULES.apply(run, RunAction("choose", index=0)).facts
    assert (fact.data["choice"], fact.data["fichas"], fact.data["debt"]) == ("take", 12_000, 8000)


def test_the_view_of_an_event_says_its_choices() -> None:
    paper = RULES.view(meeting("loan"))["paper"]
    assert paper["event"] == "loan"
    assert paper["choices"] == [
        {"id": "take", "fichas": 15_000, "debt": 20_000},
        {"id": "leave", "fichas": 0, "debt": 0},
    ]
