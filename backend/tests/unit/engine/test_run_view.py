"""What the player sees of their run, and what never leaves the server (F4 spec §10.2)."""

from __future__ import annotations

import json
from dataclasses import replace

from app.engine.run.bosses import BOSSES
from app.engine.run.deals import BENEFITS
from app.engine.run.difficulty import BOSSES as BOSS_LINES
from app.engine.run.difficulty import SOOTHES
from app.engine.run.signed import soothes
from app.engine.run.state import Deal, RunPhase, RunState, from_json, to_json
from tests.unit.engine.run_helpers import LOSS, RULES, SEED, do, enter, fought, lines, on_the_way


def text(run: RunState) -> str:
    return json.dumps(RULES.view(run))  # and it is plain data


def test_the_view_shows_the_whole_desk() -> None:
    deals = (Deal(1, "tip", "break_3000"), Deal(2, "coupon", style="aside"))
    run = on_the_way("blackjack", "elite poker", "shop", deals=deals, debt=9000, loyal=2)
    view = RULES.view(run)
    assert (view["creditor"], view["act"], view["phase"]) == ("casa", 1, "map")
    assert (view["debt"], view["limit"], view["fichas"]) == (9000, 50_000, 5000)
    assert (view["slots"], view["used"], view["loyal"]) == (5, 1, 2)
    assert view["open"] == ["1-0"] and view["path"] == []
    first, elite, shop, boss = view["map"]
    assert (first["kind"], first["game"]) == ("fight", "blackjack")
    assert first["foes"] == [{"name": "cautious", "style": "cautious"}] and first["foe_cards"] == 0
    assert len(elite["foes"]) == 2 and elite["foe_cards"] == 1
    assert shop["foes"] is None and boss["game"] == view["boss"]["game"]
    assert view["boss"]["id"] == run.bosses[0]
    assert view["defeat"] == LOSS
    assert [deal["uid"] for deal in view["deals"]] == [1, 2]
    assert view["deals"][0]["break_cost"] == 3000


def test_a_stop_says_what_it_gives_and_costs() -> None:
    deals = (Deal(1, "good_bed"), Deal(2, "tip", price="loss_1500"))
    run = on_the_way("poker", "elite chess", "rest", "shop", deals=deals)
    fight, elite, rest, shop, boss = RULES.view(run)["map"]
    assert (fight["pays"], elite["pays"]) == ([4000, 6000], [8000, 10_000])
    assert fight["loss"] == elite["loss"] == LOSS + 1500  # with what my deals make of it
    assert rest["soothes"] == soothes(run) > SOOTHES
    for stop in (rest, shop, boss):
        assert stop["pays"] is None and stop["loss"] is None
    assert fight["soothes"] is None
    hard = replace(run, waiting=("blind_bet",))
    first, second, *_ = RULES.view(hard)["map"]
    assert first["loss"] > second["loss"]  # the promise is for the next fight alone
    beaten = fought(enter(run), "lose")
    assert beaten.debt == fight["loss"]


def test_the_boss_says_how_many_cards_the_debt_still_allows() -> None:
    run = on_the_way("poker", debt=45_000)
    fight, boss = RULES.view(run)["map"]
    assert (fight["asks"], boss["asks"]) == (None, 2)  # 1,000 and 2,000 of the 5,000 left
    deeper = on_the_way("poker", debt=45_000, deals=(Deal(1, "tip", "boss_2000"),))
    assert RULES.view(deeper)["map"][-1]["asks"] == 2  # with the 2,000 of getting there
    deeper = replace(deeper, debt=46_000)
    assert RULES.view(deeper)["map"][-1]["asks"] == 1


def test_the_view_hides() -> None:
    run = on_the_way("event", "poker", "shop")
    hidden = RULES.view(run)["map"][0]
    assert hidden["kind"] == "event" and hidden["event"] is None
    seen = on_the_way("event", "poker", "shop", benefits=("magnifier",))
    assert RULES.view(seen)["map"][0]["event"] == "dice"
    inside = enter(run)
    assert RULES.view(inside)["map"][0]["event"] == "dice"  # where I have been, I know
    for state in (run, inside, enter(do(inside, "choose", index=1))):
        told = text(state)
        for stream in state.streams.values():
            assert stream.key.hex() not in told
        assert "streams" not in told and "seed" not in told
        for boss in state.bosses[1:]:
            assert boss not in told  # the next acts keep their own


def test_the_fights_i_lost_are_marked_until_the_act_ends() -> None:
    run = fought(enter(on_the_way("poker", "chess", "blackjack")), "lose")
    run = fought(enter(run), "win")
    assert RULES.view(run)["lost"] == ["1-0"]
    run = fought(enter(run), "lose")
    assert RULES.view(run)["lost"] == ["1-0", "3-0"]
    assert from_json(to_json(run)) == run
    beaten = fought(enter(on_the_way(lost=("1-0",))))
    assert RULES.view(beaten)["lost"] == ["1-0"]
    assert (
        RULES.view(do(do(beaten, "share", index=0), "decline"))["lost"] == []
    )  # another act, another map
    ended = fought(enter(on_the_way("poker", debt=50_000)), "lose")
    assert ended.phase is RunPhase.OVER and RULES.view(ended)["lost"] == ["1-0"]


def test_the_next_offers_are_nowhere() -> None:
    """The stock and the prices exist only once they are drawn, and are shown only once asked."""
    run = enter(on_the_way("shop", fichas=40_000))
    view = RULES.view(run)["paper"]
    shown = {"benefit", "cost", "less", "sold"}
    assert [set(item) for item in view["stock"]] == [shown] * 3
    for item in view["stock"]:
        haggled = None if BENEFITS[item["benefit"]].no_price else item["cost"] - view["strip_cost"]
        assert item["less"] == haggled
    back = do(do(run, "buy", index=0), "decline")
    assert [set(item) for item in RULES.view(back)["paper"]["stock"]] == [shown] * 3
    contract = RULES.view(do(run, "buy", index=0))["paper"]
    assert (contract["cost"], contract["less"]) == (
        view["stock"][0]["cost"],
        view["stock"][0]["less"],
    )


def test_the_view_offers_what_is_legal() -> None:
    run = enter(on_the_way("shop", fichas=40_000, debt=3500, deals=(Deal(1, "tip", "limit_1500"),)))
    view = RULES.view(run)
    assert view["pay_max"] == 4000 and {"kind": "strip", "deal": 1} in view["legal"]
    assert not any(action["kind"] == "pay" for action in view["legal"])
    assert {"kind": "leave"} in view["legal"]


def test_the_rest_and_the_share_say_what_they_give() -> None:
    rest = RULES.view(enter(on_the_way("rest", benefits=("good_bed",), debt=20_000)))["paper"]
    assert rest["soothe"] == 15_000 and not rest["used"]
    assert rest["styles"] == [
        {"style": "cash", "cost": 8000},
        {"style": "guarantor", "cost": 10_000},
        {"style": "aside", "cost": 10_000},
    ]
    share = RULES.view(fought(enter(on_the_way())))["paper"]
    assert share == {"fichas": 15_000}


def test_a_lost_fight_says_what_accepting_costs() -> None:
    run = enter(on_the_way("poker", benefits=("fresh_start",), debt=7000))
    assert RULES.view(fought(run, "lose"))["paper"] == {"debt": 7000 + LOSS, "over": False}
    deep = enter(on_the_way("poker", benefits=("fresh_start",), debt=47_000))
    assert RULES.view(fought(deep, "lose"))["paper"] == {"debt": 47_000 + LOSS, "over": True}


def test_the_settlement_facts_add_up_to_the_new_debt() -> None:
    deals = (Deal(1, "tip", "loss_1500"), Deal(2, "on_time", style="guarantor"))
    for result in ("win", "draw", "lose"):
        for debt in (0, 3000, 26_000, 45_000):
            run = enter(on_the_way("poker", deals=deals, debt=debt))
            after = fought(run, result, debt=debt, steps=4)
            told = lines(after)
            assert debt + sum(line["amount"] for line in told) == after.debt
            assert 5000 + sum(line["fichas"] for line in told) == after.fichas
            assert RULES.view(after)["settled"]["result"] == result
    assert RULES.view(enter(replace(after, stops=run.stops, path=())))["settled"] == {}


def test_the_state_goes_to_json_and_back() -> None:
    run = RULES.start("agiota", 3, 0, SEED)
    seen = [run, do(run, "bless", index=0)]
    seen.append(enter(on_the_way("shop", deals=(Deal(1, "tip", "act_2000", "cash", True),))))
    seen.append(fought(enter(on_the_way("elite poker")), steps=3))
    for state in seen:
        data = json.loads(json.dumps(to_json(state)))
        assert from_json(data) == state
    assert seen[1].phase is RunPhase.DEAL


def test_every_boss_may_stand_on_the_map() -> None:
    for boss in BOSSES.values():
        bosses = tuple(boss.id if act == boss.act else "" for act in (1, 2, 3))
        view = RULES.view(on_the_way("poker", act=boss.act, bosses=bosses))
        assert (view["boss"]["id"], view["boss"]["game"]) == (boss.id, boss.game)
        assert view["map"][-1]["foe_cards"] == 2


def test_a_boss_comes_with_the_numbers_its_rule_is_told_with() -> None:
    def told(boss: str) -> dict[str, int]:
        run = on_the_way(bosses=(boss,) * 3)
        return dict(RULES.view(run)["boss"]["numbers"])

    assert told("gravedigger") == {"every": BOSS_LINES["gravedigger"].every}
    assert told("landlady") == {"stands": 18}  # the dealer, 17 at the other tables
    assert told("baron") == {}
    # an event may tell who the next one is; what an older run kept of it had no numbers
    paper = {"event": "torn_map", "boss": {"id": "magnate", "game": "poker"}}
    ahead = replace(on_the_way(), phase=RunPhase.EVENT, paper=paper)
    assert RULES.view(ahead)["paper"]["boss"]["numbers"] == {"every": BOSS_LINES["magnate"].every}
