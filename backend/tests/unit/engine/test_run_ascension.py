"""Ten levels of Ascensão and the Infinito's ten complications (F4 spec §8)."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest

from app.engine.run import difficulty
from app.engine.run.ascension import ASCENSION, COMPLICATIONS, changes, map_rules
from app.engine.run.fight import FightSpec, fight_spec
from app.engine.run.signed import limit_of
from app.engine.run.state import Deal, RunPhase, RunState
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
)


def spec(what: str = "", **changes: Any) -> FightSpec:
    return fight_spec(enter(on_the_way(*([what] if what else []), **changes)))


def cards(what: str = "", **changes: Any) -> tuple[int, int]:
    duel = spec(what, **changes).config.duel
    return duel.foe_cards, duel.foe_upgraded


def with_only(complication: str, **more: Any) -> dict[str, Any]:
    """A10 leaves everything it changes: these runs have the complication alone."""
    return {"complications": (complication,), **more}


# ------------------------------------------------------------------ the levels
def test_there_are_ten_of_each() -> None:
    assert [change.id for change in ASCENSION] == [f"a{n}" for n in range(1, 11)]
    assert len(COMPLICATIONS) == 10


def test_a1_elites_hold_one_card_more() -> None:
    assert cards("elite poker", ascension=1) == (2, 0) and cards("elite poker") == (1, 0)
    assert cards("poker", ascension=1) == (0, 0)


def test_a2_harder_fights() -> None:
    def style(what: str, act: int, level: int) -> str:
        return spec(what, act=act, ascension=level).foes[0].style

    assert [style("blackjack", act, 2) for act in (1, 2, 3)] == ["watchful", "watchful", "sharp"]
    assert [style("chess", act, 2) for act in (1, 2, 3)] == ["casual", "casual", "club"]
    assert style("elite chess", 1, 2) == "club"
    assert spec("poker", ascension=2).config.seat_chips == (1000, 1250)
    assert spec("elite poker", ascension=2).config.seat_chips == (1000, 1250, 1250)
    boss = spec(ascension=2, act=3, bosses=("", "", "magnate"))
    chips = difficulty.BOSSES["magnate"].chips
    assert chips is not None and boss.config.seat_chips == (1000, chips * 125 // 100)
    assert spec("poker", ascension=1).config.seat_chips == ()


def test_a3_a_dearer_shop() -> None:
    run = enter(on_the_way("shop", ascension=3, deals=(Deal(1, "tip", "limit_1500"),)))
    assert RULES.view(run)["paper"]["strip_cost"] == 6000


def test_a4_dearer_defeats() -> None:
    lost = fought(enter(on_the_way("poker", ascension=4)), "lose")
    assert lost.debt == LOSS + 3000
    assert lines(lost)[-1] == {"kind": "ascension", "change": "a4", "amount": 3000, "fichas": 0}
    halved = fought(enter(on_the_way("poker", ascension=4, benefits=("thick_skin",))), "lose")
    assert halved.debt == LOSS // 2 + 3000  # only the act's own sum is halved
    assert fought(enter(on_the_way("poker", ascension=4)), "draw").debt == LOSS // 2


def test_a5_a_smaller_hand() -> None:
    assert spec("poker", ascension=5).config.duel.terms.hold == 2
    assert spec("poker", ascension=5, benefits=("deep_pocket",)).config.duel.terms.hold == 3


def test_a6_fewer_rests() -> None:
    assert map_rules(on_the_way("poker", ascension=5)).weights["rest"] == 10
    assert map_rules(on_the_way("poker", ascension=6)).weights["rest"] == 4

    def rests(level: int) -> int:
        maps = [RULES.start("casa", level, 0, n.to_bytes(16, "big")).stops for n in range(300)]
        return sum(stop.kind == "rest" and stop.floor < 8 for stops in maps for stop in stops)

    assert rests(6) < 0.6 * rests(5)


def test_a7_bosses_hold_three_cards_one_upgraded() -> None:
    assert cards() == (2, 0) and cards(ascension=6) == (2, 0)
    assert cards(ascension=7) == (3, 1) and spec(ascension=7).config.duel.foe_deals


def test_a8_a_smaller_shelf_and_a9_a_shorter_talk() -> None:
    def shown(level: int, **changes: Any) -> int:
        won = fought(enter(on_the_way("elite poker", ascension=level, **changes)))
        return len(won.paper["offers"])

    assert len(enter(on_the_way("shop", ascension=8)).paper["stock"]) == 2
    assert (shown(8), shown(9)) == (3, 2)
    assert shown(9, benefits=("smooth_talk",)) == 3


def test_ascension_adds_up() -> None:
    assert [len(changes(on_the_way("poker", ascension=n))) for n in (0, 4, 10)] == [0, 4, 10]
    base = on_the_way("poker", ascension=10)
    assert limit_of(base) == 40_000
    # 20 % less after every other change
    richer = replace(base, limit_bonus=5000, deals=(Deal(1, "tip", "limit_1500"),))
    assert limit_of(richer) == (50_000 + 5000 - 1500) * 8 // 10
    assert limit_of(replace(base, complications=("limit",))) == 37_600


def test_a_card_beyond_the_third_becomes_an_upgrade() -> None:
    assert cards("elite poker", act=3) == (3, 0)
    assert cards("elite poker", act=3, ascension=1) == (3, 1)
    more = {"act": 3, "ascension": 1, "complications": ("foe_cards",)}
    assert cards("elite poker", **more) == cards("elite chess", **more) == (3, 2)
    assert cards("elite chess", **{**more, "complications": ("foe_cards",) * 3}) == (3, 3)


# ------------------------------------------------------------------ the Infinito
def test_infinite_draws_without_repeating_up_to_ten() -> None:
    twelve = RULES.start("casa", 10, 12, SEED).complications
    assert len(twelve) == 12 and set(twelve[:10]) == set(COMPLICATIONS)
    assert len(set(twelve[10:])) == 2
    assert RULES.start("casa", 10, 0, SEED).complications == ()
    ones = {RULES.start("casa", 10, 1, n.to_bytes(16, "big")).complications for n in range(200)}
    assert ones == {(name,) for name in COMPLICATIONS}


def test_what_each_complication_does() -> None:
    assert cards("poker", **with_only("foe_cards")) == (1, 0)
    assert cards(**with_only("foe_cards")) == (2, 0)
    assert limit_of(on_the_way("poker", **with_only("limit"))) == 47_000
    assert cards(**with_only("boss_cards")) == (3, 0)
    assert cards(**with_only("boss_cards"), ascension=7) == (3, 2)
    assert map_rules(on_the_way("poker", **with_only("early_elites"))).elite_from == 2
    dear = enter(
        on_the_way("shop", **with_only("dear_shop"), deals=(Deal(1, "tip", "limit_1500"),))
    )
    assert RULES.view(dear)["paper"]["strip_cost"] == 5800  # 5,750 to the nearest hundred
    assert spec("blackjack", **with_only("harder")).foes[0].style == "watchful"
    twice = spec("blackjack", **with_only("harder"), ascension=2)
    assert twice.foes[0].style == "sharp"
    assert spec("poker", **with_only("harder"), ascension=2).config.seat_chips == (1000, 1500)


def test_fewer_fichas() -> None:
    plain, less = (
        fought(enter(on_the_way("poker", complications=c, benefits=("tip",))))
        for c in ((), ("fewer_fichas",))
    )
    house, cut = (
        next(line["fichas"] for line in lines(run) if line["kind"] == "house")
        for run in (plain, less)
    )
    assert cut == (house * 75 + 5000) // 10_000 * 100
    assert less.fichas == 5000 + cut + 1000  # a deal keeps its word
    share = fought(enter(on_the_way(**with_only("fewer_fichas"))))
    assert RULES.view(share)["paper"]["fichas"] == 11_300
    assert do(share, "share", index=0).fichas == 5000 + 11_300


def test_a_rest_that_sells_no_styles() -> None:
    run = enter(
        on_the_way("rest", **with_only("no_styles"), benefits=("tip",), fichas=90_000, debt=9)
    )
    assert "style" not in kinds(run) and "soothe" in kinds(run)
    assert RULES.view(run)["paper"]["styles"] == []


def test_no_blessing() -> None:
    for n in range(300):
        run = RULES.start("casa", 10, 3, n.to_bytes(16, "big"))
        expected = RunPhase.MAP if "no_blessing" in run.complications else RunPhase.BLESSING
        assert run.phase is expected


def next_act(run: RunState) -> RunState:
    after = do(fought(run), "share", index=0)
    return do(after, "decline")


def test_a_disabled_deal_does_nothing_for_the_act_and_is_named_in_the_view() -> None:
    deals = (Deal(1, "stretched_credit", style="aside"), Deal(2, "stretched_credit"))
    run = enter(on_the_way(**with_only("deal_off"), deals=deals))
    assert run.off == ()
    seen = set()
    for n in range(40):
        streams = RULES.start("casa", 10, 1, n.to_bytes(16, "big")).streams
        after = next_act(replace(run, streams=streams))
        assert len(after.off) == 1 and limit_of(after) == 55_000
        off = {deal["uid"]: deal["off"] for deal in RULES.view(after)["deals"]}
        assert off == {uid: uid in after.off for uid in (1, 2)}
        seen.update(after.off)
        third = next_act(enter(replace(after, path=("1-0",), stops=run.stops)))
        assert len(third.off) == 1  # another draw for each act
    assert seen == {1, 2}


def test_a_deal_that_is_off_keeps_its_place() -> None:
    full = tuple(
        Deal(n, b) for n, b in enumerate(("tip", "coupon", "magnifier", "halfway", "couvert"))
    )
    run = on_the_way("poker", deals=full, off=(3,))
    assert RULES.view(run)["used"] == 5
    assert fight_spec(enter(run)).config.duel.terms.step_base == (1000,) * 10
    seen = on_the_way("event", benefits=("magnifier",))
    assert RULES.view(seen)["map"][0]["event"] == "dice"
    assert RULES.view(replace(seen, off=(1,)))["map"][0]["event"] is None


@pytest.mark.parametrize("creditor", ["casa", "banco", "sociedade", "agiota"])
def test_the_ladder_is_one_for_every_creditor(creditor: str) -> None:
    run = RULES.start(creditor, 10, 2, SEED)
    assert len(changes(run)) == 12
    assert RULES.view(run)["changes"] == [change.id for change in changes(run)]
