"""What each benefit, price and style does, with the spec's own numbers (F4 spec §5)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from typing import Any

import pytest

from app.engine.house import HouseTerms
from app.engine.run.deals import BENEFITS, PRICES, STYLES, WAITING, Gain, Term
from app.engine.run.state import Deal, RunState, ShopTerms, Stop
from tests.unit.engine.run_helpers import (
    BOSS,
    ELITE,
    EVENT,
    FIGHT,
    REST,
    SHOP,
    make_run,
    prices,
    report,
    terms,
    worths,
)

TEN = [1000] * 10


def fought(term: Term, run: RunState | None = None, stop: Stop = FIGHT, **t: Any) -> HouseTerms:
    return term.fight(run or make_run(), stop, terms(**t))


def with_step(step: int, worth: int) -> list[int]:
    return [worth if n == step else 1000 for n in range(1, 11)]


# ------------------------------------------------------------------ the benefits
Check = Callable[[Term], object]
BENEFIT_ROWS: list[tuple[str, Check, object]] = [
    ("first_free", lambda b: prices(fought(b)), [0, 2000, 3000, 4000, 5000]),
    ("long_menu", lambda b: fought(b).shown, 3),
    ("second_look", lambda b: fought(b).swaps, 1),
    ("fine_taste", lambda b: fought(b).weights, (60, 60, 20)),
    ("deep_pocket", lambda b: fought(b).hold, 4),
    ("loyal_client", lambda b: fought(b, make_run(loyal=4)).loyal, 4),
    ("couvert", lambda b: fought(b).gifts, 1),
    ("encore", lambda b: fought(b).returns, 1),
    ("big_debtor", lambda b: fought(b).step_per_ten, 100),
    ("stretched_credit", lambda b: b.limit, 5000),
    ("wide_step", lambda b: worths(fought(b)), [1200] * 10),
    ("halfway", lambda b: worths(fought(b)), with_step(5, 3000)),
    ("momentum", lambda b: fought(b).fresh_times, 2),
    ("head_start", lambda b: fought(b).free_steps, 1),
    ("final_stretch", lambda b: worths(fought(b)), [1000] * 7 + [2000] * 3),
    ("tip", lambda b: b.won(make_run(), FIGHT, report(), 0), Gain(fichas=1000)),
    ("coupon", lambda b: b.shop(ShopTerms()).percent, 90),
    ("shop_window", lambda b: b.shop(ShopTerms()).offers, 4),
    ("cash_desk", lambda b: fought(b, make_run(fichas=7300)).purse, 7300),
    ("consolation", lambda b: b.lost(make_run(), FIGHT, report("lose")), Gain(fichas=2000)),
    ("fresh_start", lambda b: b.replays, 1),
    ("magnifier", lambda b: b.sees_events, True),
    ("shortcut", lambda b: b.shortcuts, 1),
    ("good_bed", lambda b: b.rest, 5000),
    ("smooth_talk", lambda b: b.offers, 1),
    ("tear_up", lambda b: b.broken, Gain(debt=-6000)),
]
CARE = {  # the ones with a test of their own below
    "running_tab",
    "late_night",
    "tight_rope",
    "straight_face",
    "abyss",
    "clean_name",
    "on_time",
    "small_change",
    "interest",
    "strongbox",
    "thick_skin",
    "comeback",
    "collector",
    "creative_books",
}


@pytest.mark.parametrize(("name", "read", "expected"), BENEFIT_ROWS, ids=lambda x: str(x)[:20])
def test_a_benefit_does_what_it_says(name: str, read: Check, expected: object) -> None:
    assert read(BENEFITS[name]) == expected


def test_every_benefit_is_tested_here() -> None:
    assert {name for name, _, _ in BENEFIT_ROWS} | CARE == set(BENEFITS)
    assert not {name for name, _, _ in BENEFIT_ROWS} & CARE


def test_conta_corrida_prices_the_second_as_the_first() -> None:
    assert prices(fought(BENEFITS["running_tab"])) == [1000, 1000, 3000, 4000, 5000]


def test_fim_de_noite_halves_after_the_fifth_step() -> None:
    late = fought(BENEFITS["late_night"])
    assert prices(late, steps=4) == [1000, 2000, 3000, 4000, 5000]
    assert prices(late, steps=5) == [500, 1000, 1500, 2000, 2500]


def test_cara_de_pau_and_corda_need_more_than_half() -> None:
    face, rope = BENEFITS["straight_face"], BENEFITS["tight_rope"]
    assert prices(fought(face, debt=25_000), 2) == [1000, 2000]
    assert prices(fought(face, debt=25_100), 2) == [0, 2000]
    assert fought(rope).upgraded_over == 50


def test_abismo_halves_and_upgrades_above_80_percent() -> None:
    abyss = BENEFITS["abyss"]
    assert prices(fought(abyss, debt=40_000), 2) == [1000, 2000]
    assert prices(fought(abyss, debt=40_100), 2) == [500, 1000]
    assert fought(abyss).upgraded_over == 80
    both = BENEFITS["tight_rope"].fight(make_run(), FIGHT, fought(abyss))
    assert both.upgraded_over == 50 == abyss.fight(make_run(), FIGHT, both).upgraded_over


def test_nome_limpo_needs_a_debt_of_zero_at_the_start() -> None:
    clean = BENEFITS["clean_name"]
    assert prices(fought(clean)) == [0, 0, 3000, 4000, 5000]
    assert prices(fought(clean, debt=100), 2) == [1000, 2000]


def test_pagador_pontual_asks_for_nothing() -> None:
    on_time = BENEFITS["on_time"]
    assert on_time.won(make_run(), FIGHT, report(asked=0), 0) == Gain(debt=-5000)
    assert on_time.won(make_run(), FIGHT, report(asked=1), 0) == Gain()


def test_troco_turns_a_quarter_of_the_rest_into_fichas() -> None:
    change = BENEFITS["small_change"]
    assert change.won(make_run(), FIGHT, report(), 6000) == Gain(fichas=1500)
    assert change.won(make_run(), FIGHT, report(), 1000) == Gain(fichas=300)  # to the nearest 100
    assert change.won(make_run(), FIGHT, report(), 0) == Gain()


def test_juros_counts_whole_ten_thousands_of_free_limit() -> None:
    interest = BENEFITS["interest"]
    assert interest.won(make_run(debt=12_000), FIGHT, report(), 0) == Gain(fichas=1500)
    assert interest.won(make_run(), FIGHT, report(), 0) == Gain(fichas=2500)
    assert interest.won(make_run(debt=52_000), FIGHT, report(), 0) == Gain()  # a limit that fell


def test_cofre_gives_a_tenth_up_to_3000() -> None:
    strongbox = BENEFITS["strongbox"]
    assert strongbox.entered(make_run(fichas=12_000), SHOP) == Gain(fichas=1200)
    assert strongbox.entered(make_run(fichas=12_400), SHOP) == Gain(fichas=1200)
    assert strongbox.entered(make_run(fichas=90_000), SHOP) == Gain(fichas=3000)
    assert strongbox.entered(make_run(fichas=12_000), REST) == Gain()


def test_casca_grossa_halves_the_first_defeat_of_each_act() -> None:
    skin, harsher = BENEFITS["thick_skin"], PRICES["loss_2000"]
    assert skin.loss(make_run(), FIGHT, 10_000) == -5000
    assert skin.loss(make_run(defeats_in_act=1), FIGHT, 10_000) == 0
    # what another deal adds is worked out from the act's own sum too, never from the half
    assert harsher.loss(make_run(), FIGHT, 10_000) == 2000


def test_revanche_frees_two_cards_in_the_next_fight_only() -> None:
    gain = BENEFITS["comeback"].lost(make_run(), FIGHT, report("lose"))
    (waiting,) = gain.waits
    assert WAITING[waiting].until == "fight"
    assert prices(WAITING[waiting].fight(make_run(), FIGHT, terms())) == [0, 0, 3000, 4000, 5000]
    assert prices(fought(BENEFITS["comeback"]), 2) == [1000, 2000]


def test_colecionador_counts_every_deal() -> None:
    run = make_run("collector", "tip", "coupon")
    assert BENEFITS["collector"].won(run, FIGHT, report(), 0) == Gain(debt=-900)


def test_contabilidade_counts_the_deals_set_aside_and_never_comes_with_agiota() -> None:
    books = BENEFITS["creative_books"]
    deals = tuple(Deal(n, "tip", style="aside" if n < 3 else "cash") for n in range(4))
    assert books.won(make_run(deals=deals), FIGHT, report(), 0) == Gain(debt=-4500)
    assert books.only_with_slots


def test_reta_final_and_a_last_step_that_pays_nothing() -> None:
    run = make_run()
    first = PRICES["step_10_nothing"].fight(run, FIGHT, fought(BENEFITS["final_stretch"]))
    second = BENEFITS["final_stretch"].fight(run, FIGHT, fought(PRICES["step_10_nothing"]))
    assert worths(first) == worths(second) == [1000] * 7 + [2000, 2000, 0]


# -------------------------------------------------------------------- the prices
def left_over(p: Term) -> list[Gain]:
    return [p.ended(make_run(), FIGHT, report(r, left=2)) for r in ("win", "draw", "lose")]


PRICE_ROWS: list[tuple[str, Check, object]] = [
    ("card_1_dearer", lambda p: prices(fought(p)), [1500, 2000, 3000, 4000, 5000]),
    ("card_3_dearer", lambda p: prices(fought(p)), [1000, 2000, 4000, 4000, 5000]),
    ("card_5_dearer", lambda p: prices(fought(p), 6), [1000, 2000, 3000, 4000, 6000, 7000]),
    ("fewer_rares", lambda p: fought(p).weights, (240, 90, 40)),
    ("first_common", lambda p: fought(p).first_common, True),
    ("cards_left", left_over, [Gain(debt=1000)] * 3),
    ("step_1_nothing", lambda p: worths(fought(p)), with_step(1, 0)),
    ("step_10_nothing", lambda p: worths(fought(p)), with_step(10, 0)),
    ("middle_steps", lambda p: worths(fought(p)), [1000] * 3 + [700] * 3 + [1000] * 4),
    ("loss_2000", lambda p: p.loss(make_run(), FIGHT, 10_000), 2000),
    (
        "loss_elite_4000",
        lambda p: [p.loss(make_run(), stop, 10_000) for stop in (FIGHT, ELITE)],
        [0, 4000],
    ),
    (
        "loss_shop",
        lambda p: [
            WAITING[w].shop(ShopTerms()).percent
            for w in p.lost(make_run(), FIGHT, report("lose")).waits
            if WAITING[w].until == "shop"
        ],
        [120],
    ),
    ("limit_1500", lambda p: p.limit, -1500),
    (
        "fight_500",
        lambda p: [p.entered(make_run(), s).debt for s in (FIGHT, ELITE, BOSS, EVENT, SHOP)],
        [500, 500, 500, 0, 0],
    ),
    ("act_2000", lambda p: p.began_act, Gain(debt=2000)),
    (
        "boss_2000",
        lambda p: [p.entered(make_run(), s).debt for s in (FIGHT, ELITE, BOSS)],
        [0, 0, 2000],
    ),
    ("event_500", lambda p: [p.entered(make_run(), s).debt for s in (EVENT, FIGHT)], [500, 0]),
    ("win_1000", lambda p: p.won(make_run(), FIGHT, report(), 0), Gain(fichas=-1000)),
    (
        "win_elite_2000",
        lambda p: [p.won(make_run(), s, report(), 0).fichas for s in (FIGHT, ELITE)],
        [0, -2000],
    ),
    (
        "win_unasked_1500",
        lambda p: [p.won(make_run(), FIGHT, report(asked=n), 0).fichas for n in (0, 1)],
        [-1500, 0],
    ),
    ("shop_10", lambda p: p.shop(ShopTerms()).percent, 110),
    ("shop_fewer", lambda p: p.shop(ShopTerms()).offers, 2),
    ("rest_2000", lambda p: p.rest, -2000),
    ("styles_2000", lambda p: p.shop(ShopTerms()).style_extra, 2000),
    ("break_3000", lambda p: p.break_cost, 3000),
]


@pytest.mark.parametrize(("name", "read", "expected"), PRICE_ROWS, ids=lambda x: str(x)[:20])
def test_a_price_costs_what_it_says(name: str, read: Check, expected: object) -> None:
    assert read(PRICES[name]) == expected


def test_every_price_is_tested_here() -> None:
    assert {name for name, _, _ in PRICE_ROWS} == set(PRICES)


# -------------------------------------------------------------------- the styles
def test_the_styles() -> None:
    cash, clean = STYLES["cash"], STYLES["clean"]
    guarantor, aside = STYLES["guarantor"], STYLES["aside"]
    assert cash.won(make_run(), FIGHT, report(), 0) == Gain(debt=-2000)
    assert (cash.costs, clean.costs, guarantor.costs) == ((8000,), (), (10_000,))
    assert aside.costs == (10_000, 20_000, 30_000)
    assert clean.clears_price and guarantor.saves and not aside.takes_a_slot
    assert aside.bought_loss == 3000 and cash.bought_loss == guarantor.bought_loss == 0


def test_hooks_never_change_the_run_they_read() -> None:
    run = make_run("collector", debt=9000)
    before = replace(run)
    for term in (*BENEFITS.values(), *PRICES.values(), *STYLES.values()):
        term.fight(run, FIGHT, terms())
        term.won(run, ELITE, report(), 500)
        term.entered(run, SHOP)
    assert run == before
