"""The poker table's tests run on real server views (frontend/src/games/poker/fixtures/views.json).
When the engine changes what a view says, the fixtures must be written again, or the table would be
tested against views the server no longer sends. Each scenario must also still show the path it is
named after: a rule change that, say, stops a Coringa from reaching the showdown fails here, not in
a frontend test that quietly reads a view without it."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest

import scripts.poker_view_fixtures as fixtures
from app.engine.poker.events import (
    INVERTED_HAND,
    POKER_CARDS,
    SPY_CARD,
    THREE_CARDS,
    WAVE1_POKER_CARDS,
    WILD_CARD,
)

Scenario = dict[str, Any]
View = dict[str, Any]


@pytest.fixture(scope="module")
def text() -> str:
    return fixtures.build()


@pytest.fixture(scope="module")
def scenarios(text: str) -> dict[str, Scenario]:
    data: dict[str, Scenario] = json.loads(text)
    return data


def test_the_table_fixtures_match_what_the_engine_sends_now(text: str) -> None:
    out = fixtures.OUT
    hint = "run `uv run python -m scripts.poker_view_fixtures`"
    assert out.exists(), hint
    if out.read_text() != text:  # no assert: pytest's diff of the whole file never finishes
        disk, now = json.loads(out.read_text()), json.loads(text)
        stale = sorted(n for n in disk.keys() | now.keys() if disk.get(n) != now.get(n))
        pytest.fail(f"views.json is out of date in {stale}: {hint}", pytrace=False)


def test_every_card_path_the_table_tells_has_a_scenario(scenarios: dict[str, Scenario]) -> None:
    # The names on disk, not the ones just built (those always equal SCENARIOS).
    assert set(json.loads(fixtures.OUT.read_text())) == set(fixtures.SCENARIOS)
    for wanted in (
        "spy_multiway",
        "spy_multiway_target",
        "spy_multiway_bystander",
        "spy_heads_up",
        "spy_on_three_cards",
        "wild_on_the_flop",
        "wild_preflop",
        "three_cards",
        "three_cards_mine",
        "inverted_hand",
        "showdown_two_wilds",
        "chaos_hands",
        *WAVE1_NAMES,
    ):
        assert wanted in scenarios


# Plan 2026-12-03-poker-wave1-table, Task 4: a server view for every path of the wave 1 cards.
WAVE1_NAMES = (
    "swap_mine",
    "swap_bot",
    "burn_mine",
    "burn_then_turn",
    "xray_mine",
    "xray_other",
    "xray_then_burn",
    "xray_dealt",
    "gag_armable",
    "gag_mine",
    "gag_bot",
    "gag_round_over",
    "net_mine",
    "net_lost",
    "step_mine",
    "step_held_win",
    "step_sank",
    "step_bot",
)


def test_the_wave1_scenarios_show_what_their_line_says(scenarios: dict[str, Scenario]) -> None:
    last = {name: scenarios[name]["views"][-1] for name in WAVE1_NAMES}
    assert last["gag_armable"]["you"]["gag"] == 0 and last["gag_armable"]["you"]["to_call"] == 40
    assert last["gag_bot"]["cap"] == {"owner": 1, "amount": 60, "hand": False}
    assert set(last["gag_bot"]["you"]["legal"]) == {"fold", "call"}
    assert last["gag_round_over"]["cap"] is None and last["gag_round_over"]["street"] == "flop"
    assert last["xray_mine"]["you"]["xray"] == [{"card": "JH", "coming": True}]
    assert last["xray_dealt"]["board"][3] == "JH"
    assert last["xray_then_burn"]["you"]["xray"] == [{"card": "JH", "coming": False}]
    assert "JH" not in last["xray_then_burn"]["board"]
    assert last["xray_other"]["you"]["xray"] == []
    assert last["net_mine"]["you"]["net"] == 30
    assert last["net_lost"]["last_hand"]["refunds"] == [{"seat": 1, "amount": 30}]
    shown = {
        name: {s["seat"]: s for s in last[name]["last_hand"]["shown"]}
        for name in ("step_held_win", "step_sank", "step_bot")
    }
    assert shown["step_held_win"][1]["stepped_rank"] == "two_pair"
    assert not shown["step_held_win"][1]["step_sank"]
    assert shown["step_sank"][1]["step_sank"] is True
    assert shown["step_bot"][1]["stepped_rank"] == "two_pair"


def test_every_improved_card_is_played_by_me_and_by_another(scenarios: dict[str, Scenario]) -> None:
    """The run's cards with a "+": the table is told both sides of each."""
    mine: set[str] = set()
    theirs: set[str] = set()
    for scenario in scenarios.values():
        for view in scenario["views"]:
            for play in view["events"]["active"]:
                if play["upgraded"]:
                    (mine if play["owner"] == scenario["seat"] else theirs).add(play["id"])
    cards = {card.id for card in (*POKER_CARDS, *WAVE1_POKER_CARDS)}
    assert mine == cards
    assert theirs == cards


def test_the_improved_scenarios_show_what_their_line_says(scenarios: dict[str, Scenario]) -> None:
    last = {name: sc["views"][-1] for name, sc in scenarios.items() if name.startswith("plus_")}
    step = {name: scenarios[name]["steps"] for name in last}
    # both of my cards go, and the two next ones come
    was, now = scenarios["plus_swap_mine"]["views"][0], last["plus_swap_mine"]
    assert not set(was["you"]["hole"]) & set(now["you"]["hole"])
    # the wild is two board cards
    me = scenarios["plus_wild_mine"]["seat"]
    asked = scenarios["plus_wild_mine"]["views"][step["plus_wild_mine"].index(f"{me}:check") - 2]
    assert asked["you"]["needs"][0] == {"card": asked["board"], "card2": asked["board"]}
    shown = next(s for s in last["plus_wild_mine"]["last_hand"]["shown"] if s["seat"] == me)
    assert shown["wild"] and shown["wild2"] and shown["wild"] != shown["wild2"]
    # two cards to keep one of, before anything else
    three = scenarios["plus_three_mine"]
    picking = next(v for v in three["views"] if v["you"]["pick"])
    assert len(picking["you"]["pick"]) == 2 and picking["you"]["legal"] == ["pick_card"]
    assert last["plus_three_mine"]["you"]["hole"][2] == picking["you"]["pick"][1]
    # both cards of the one I spied
    assert last["plus_spy_mine"]["you"]["spied"]["both"]
    assert len(last["plus_spy_mine"]["you"]["spied"]["cards"]) == 2
    # the first of the two cards I saw is on the board, the other is still to come
    assert [x["coming"] for x in last["plus_xray_mine"]["you"]["xray"]] == [False, True]
    # the hand after an improved inverted one starts upside down
    turned = last["plus_inverted_mine"]
    assert turned["hand"] == 4 and turned["inverted"] and not turned["inverted_next"]
    # the cap outlives its round
    assert last["plus_gag_mine"]["cap"]["hand"] and last["plus_gag_mine"]["street"] == "flop"
    # three quarters come back
    assert last["plus_net_mine"]["last_hand"]["refunds"] == [{"seat": 1, "amount": 45}]
    # the stepped hand beats a real one of its category
    stepped = {s["seat"]: s for s in last["plus_step_mine"]["last_hand"]["shown"]}
    assert stepped[1]["stepped_rank"] == stepped[0]["rank"] and not stepped[1]["step_sank"]
    assert _winners(last["plus_step_mine"]["last_hand"]) == {1}


def test_each_view_is_what_the_scenario_seat_receives(scenarios: dict[str, Scenario]) -> None:
    """``steps[i]`` names the action that led to ``views[i]`` (the first is the start), so a
    frontend test can pick a view by name."""
    for name, scenario in scenarios.items():
        assert scenario["about"], name
        assert scenario["steps"][0] == "start", name
        assert len(scenario["steps"]) == len(scenario["views"]) >= 2, name
        for view in scenario["views"]:
            assert view["game"] == "poker", name
            if scenario["seat"] is None:  # a spectator
                assert view["you"] is None, name
            else:
                assert view["you"]["seat"] == scenario["seat"], name


def _played(view: View, card_id: str) -> list[int]:
    return [card["owner"] for card in view["events"]["active"] if card["id"] == card_id]


def _last_with(views: list[View], test: Any) -> View:
    found = [view for view in views if test(view)]
    assert found, "no view shows it"
    return found[-1]


def test_a_multiway_espia_asks_whom_to_spy_and_shows_the_spy_one_card(
    scenarios: dict[str, Scenario],
) -> None:
    scenario = scenarios["spy_multiway"]
    me, views = scenario["seat"], scenario["views"]
    asked = _last_with(views, lambda v: any("target" in need for need in v["you"]["needs"]))
    targets = next(need["target"] for need in asked["you"]["needs"] if "target" in need)
    assert len(targets) >= 2 and me not in targets
    spied = _last_with(views, lambda v: v["you"]["spied"] is not None)
    target = spied["you"]["spied"]["seat"]
    assert target in targets
    assert spied["spies"] == [{"spy": me, "target": target, "both": False}]
    assert _played(spied, SPY_CARD) == [me]
    assert sum(seat["in_hand"] for seat in spied["seats"]) >= 3
    # The card the spy sees is one of the target's own, as the target's view of the same play says.
    target_views = scenarios["spy_multiway_target"]["views"]
    assert scenarios["spy_multiway_target"]["seat"] == target
    assert spied["you"]["spied"]["card"] in target_views[-1]["you"]["hole"]


def test_the_target_and_a_bystander_of_a_multiway_espia_see_who_spied_whom_and_no_card(
    scenarios: dict[str, Scenario],
) -> None:
    spy = scenarios["spy_multiway"]["seat"]
    for name, mine in (("spy_multiway_target", True), ("spy_multiway_bystander", False)):
        scenario = scenarios[name]
        me = scenario["seat"]
        last = scenario["views"][-1]
        assert me != spy
        assert len(last["spies"]) == 1 and last["spies"][0]["spy"] == spy
        assert (last["spies"][0]["target"] == me) is mine
        assert all(view["you"]["spied"] is None for view in scenario["views"])


def test_a_heads_up_espia_goes_straight_to_the_only_opponent(
    scenarios: dict[str, Scenario],
) -> None:
    scenario = scenarios["spy_heads_up"]
    me, views = scenario["seat"], scenario["views"]
    assert len(views[0]["seats"]) == 2
    assert views[0]["you"]["chaos_hand"] == [SPY_CARD]
    assert views[0]["you"]["needs"] == [{}]  # nobody to choose: no target asked
    spied = _last_with(views, lambda v: v["you"]["spied"] is not None)
    assert spied["you"]["spied"]["seat"] == 1 - me
    assert spied["spies"] == [{"spy": me, "target": 1 - me, "both": False}]


def test_an_espia_on_a_seat_with_three_cards(scenarios: dict[str, Scenario]) -> None:
    scenario = scenarios["spy_on_three_cards"]
    me, views = scenario["seat"], scenario["views"]
    spied = _last_with(views, lambda v: v["you"]["spied"] is not None)
    target = spied["you"]["spied"]["seat"]
    assert spied["seats"][target]["cards"] == 3
    assert _played(spied, THREE_CARDS) == [target]
    assert spied["spies"] == [{"spy": me, "target": target, "both": False}]


def test_a_coringa_on_the_flop_asks_for_a_board_card_and_two_owners_mark_theirs(
    scenarios: dict[str, Scenario],
) -> None:
    scenario = scenarios["wild_on_the_flop"]
    me, views = scenario["seat"], scenario["views"]
    asked = _last_with(views, lambda v: any("card" in need for need in v["you"]["needs"]))
    assert len(asked["board"]) == 3
    assert {"card": asked["board"]} in asked["you"]["needs"]
    both = _last_with(views, lambda v: sum(s["wild"] is not None for s in v["seats"]) == 2)
    wilds = {s["seat"]: s["wild"] for s in both["seats"] if s["wild"] is not None}
    assert me in wilds and len(set(wilds.values())) == 2
    assert set(wilds.values()) <= set(both["board"])
    assert sorted(_played(both, WILD_CARD)) == sorted(wilds)


def test_a_preflop_coringa_waits_for_the_board_and_plays_on_the_flop(
    scenarios: dict[str, Scenario],
) -> None:
    scenario = scenarios["wild_preflop"]
    me, views = scenario["seat"], scenario["views"]
    first = views[0]
    assert first["board"] == [] and first["to_act"] == me
    assert first["you"]["chaos_hand"] == [WILD_CARD] and first["you"]["playable_cards"] == []
    assert all(v["phase"] == "betting" for v in views)
    last = views[-1]
    assert len(last["board"]) == 3 and last["seats"][me]["wild"] == "QC"
    assert _played(last, WILD_CARD) == [me]


def test_tres_cartas_gives_another_seat_three_cards(scenarios: dict[str, Scenario]) -> None:
    scenario = scenarios["three_cards"]
    me, views = scenario["seat"], scenario["views"]
    view = _last_with(views, lambda v: any(s["cards"] == 3 for s in v["seats"]))
    owner = next(s["seat"] for s in view["seats"] if s["cards"] == 3)
    assert owner != me and len(view["you"]["hole"]) == 2
    assert _played(view, THREE_CARDS) == [owner]


def test_tres_cartas_gives_me_three_cards(scenarios: dict[str, Scenario]) -> None:
    scenario = scenarios["three_cards_mine"]
    me, views = scenario["seat"], scenario["views"]
    view = _last_with(views, lambda v: len(v["you"]["hole"]) == 3)
    assert view["seats"][me]["cards"] == 3
    assert _played(view, THREE_CARDS) == [me]


def test_the_inverted_hand_turns_the_table_to_the_showdown(
    scenarios: dict[str, Scenario],
) -> None:
    views = scenarios["inverted_hand"]["views"]
    during = _last_with(views, lambda v: v["inverted"])
    assert _played(during, INVERTED_HAND)
    last = views[-1]
    assert not last["inverted"]  # the next hand plays the normal way
    assert last["last_hand"]["inverted"] and len(last["last_hand"]["shown"]) >= 2


def test_a_showdown_shows_two_seats_with_their_own_wild(scenarios: dict[str, Scenario]) -> None:
    views = scenarios["showdown_two_wilds"]["views"]
    last = views[-1]["last_hand"]
    wild = [shown for shown in last["shown"] if shown["wild"] is not None]
    assert len(wild) == 2 and wild[0]["wild"] != wild[1]["wild"]
    assert {shown["wild"] for shown in wild} <= set(last["board"])


def test_the_chaos_hands_deal_one_card_at_hand_3_and_another_at_hand_7(
    scenarios: dict[str, Scenario],
) -> None:
    views = scenarios["chaos_hands"]["views"]
    sizes: dict[int, set[int]] = {}
    for view in views:
        assert (
            len(view["you"]["chaos_hand"]) == view["seats"][view["you"]["seat"]]["chaos_hand_size"]
        )
        sizes.setdefault(view["hand"], set()).update(s["chaos_hand_size"] for s in view["seats"])
    assert sizes[1] == sizes[2] == {0}
    assert sizes[3] == sizes[6] == {1}
    assert sizes[7] == {2}


# ------------------------------------------------------------- every path the engine table stages
RANKS = (
    "high_card",
    "pair",
    "two_pair",
    "three_of_a_kind",
    "straight",
    "flush",
    "full_house",
    "four_of_a_kind",
    "straight_flush",
    "five_of_a_kind",
)


def _finished(views: list[View]) -> View:
    """The last hand that ended in the scenario, as the last view tells it."""
    last: View | None = views[-1]["last_hand"]
    assert last is not None, "no hand ended"
    return last


def _winners(last: View) -> set[int]:
    return {seat for pot in last["pots"] for seat in pot["winners"]}


def test_every_path_the_engine_table_stages_has_a_scenario(
    scenarios: dict[str, Scenario],
) -> None:
    for rank in RANKS:
        scenario = scenarios[f"showdown_{rank}"]
        me, last = scenario["seat"], _finished(scenario["views"])
        mine = next(shown for shown in last["shown"] if shown["seat"] == me)
        assert mine["rank"] == rank and me in _winners(last), rank
        if rank == "five_of_a_kind":
            assert mine["wild"] is not None and mine["wild_as"] is not None

    lost = scenarios["showdown_lost"]
    last = _finished(lost["views"])
    assert lost["seat"] in {s["seat"] for s in last["shown"]} and lost["seat"] not in _winners(last)

    folded = scenarios["fold_to_me"]
    last = _finished(folded["views"])
    assert last["shown"] == [] and _winners(last) == {folded["seat"]}

    split = _finished(scenarios["split_pot"]["views"])
    assert len(split["pots"][0]["winners"]) == 2 and split["pots"][0]["amount"] % 2 == 1
    assert scenarios["split_pot"]["seat"] in split["pots"][0]["winners"]

    runout = scenarios["all_in_runout"]["views"]
    before_end = [v for v in runout if v["hand"] == runout[0]["hand"]][-1]
    assert len(before_end["board"]) < 5 and len(_finished(runout)["board"]) == 5

    side = _finished(scenarios["side_pots"]["views"])
    contested = [pot for pot in side["pots"] if len(pot["eligible"]) > 1]
    assert len(contested) == 2 and contested[0]["winners"] != contested[1]["winners"]

    knockout = scenarios["knockout_doubled"]
    me, views = knockout["seat"], knockout["views"]
    last = _finished(views)
    assert last["eliminated"] and last["deltas"][me] >= views[0]["seats"][me]["chips"]

    three = _finished(scenarios["three_cards_showdown"]["views"])
    assert any(len(shown["cards"]) == 3 for shown in three["shown"])

    levels = {v["blinds"]["level"] for v in scenarios["blinds_up"]["views"]}
    assert len(levels) == 2

    six = scenarios["six_seats"]["views"]
    assert len(six[0]["seats"]) == 6
    assert any(all(s["invested"] > 0 for s in v["seats"]) for v in six)  # every seat bets
    assert len(_finished(six)["shown"]) >= 3
    assert len(scenarios["two_seats"]["views"][0]["seats"]) == 2

    won = scenarios["match_won"]
    assert won["views"][-1]["phase"] == "over"
    assert won["views"][-1]["seats"][won["seat"]]["chips"] == sum(
        s["chips"] + s["bet"] for s in won["views"][0]["seats"]
    )

    out = scenarios["match_lost"]
    assert out["views"][-1]["seats"][out["seat"]]["eliminated"]
    assert out["views"][-1]["phase"] == "betting"  # the match goes on without me

    watcher = scenarios["spectator"]
    assert watcher["seat"] is None and watcher["views"][-1]["last_hand"]["shown"]


# ------------------------------------------------------------------ a run's fight
def account(view: View) -> dict[str, Any]:
    owed: dict[str, Any] = view["you"]["house"]
    return owed


def after(sc: Scenario, step: str) -> View:
    view: View = sc["views"][sc["steps"].index(step)]
    return view


def test_a_fight_shows_the_offer_the_steps_and_what_i_owe(scenarios: dict[str, Scenario]) -> None:
    sc = scenarios["duel"]
    first, offer = sc["views"][0], after(sc, "0:ask_card:debt")
    assert account(first)["why_not"] is None and "ask_card" in first["you"]["legal"]
    assert len(account(offer)["offer"]) == 2 and offer["you"]["legal"] == ["take_card"]
    assert account(offer)["debt"] == account(first)["debt"] + 1000
    taken, end = after(sc, "0:take_card:1"), sc["views"][-1]
    assert len(taken["you"]["chaos_hand"]) == len(offer["you"]["chaos_hand"]) + 1
    assert account(end)["steps"] == 2 and account(end)["debt"] == account(first)["debt"] - 1000

    three = scenarios["duel_three"]["views"][-1]
    assert len(three["seats"]) == 3 and len(account(three)["offer"]) == 3
    assert account(three)["can_swap"]


def test_the_poker_bosses_rules_reach_the_table(scenarios: dict[str, Scenario]) -> None:
    # A Cartomante sees one of my cards every third hand, and only I am told which
    before, seen = scenarios["duel_peek"]["views"][0], scenarios["duel_peek"]["views"][-1]
    assert (before["hand"], before["you"]["peeked"]) == (2, None)
    assert seen["hand"] == 3 and seen["you"]["peeked"] in (0, 1)
    # O Barão gets a card with each one I ask for
    sc = scenarios["duel_gift"]
    asked = after(sc, "0:ask_card:debt")
    had, has = (v["seats"][1]["chaos_hand_size"] for v in (sc["views"][0], asked))
    assert has == had + 1


def test_a_fight_ends_won_and_lost(scenarios: dict[str, Scenario]) -> None:
    for name, winner in (("duel_won", 0), ("duel_lost", 1)):
        end = scenarios[name]["views"][-1]
        assert end["phase"] == "over" and account(end)["why_not"] == "turn"
        assert [seat["chips"] > 0 for seat in end["seats"]] == [winner == 0, winner == 1]


# ------------------------------------------------------------------ the script's modes
def _run(monkeypatch: pytest.MonkeyPatch, out: Path, *args: str) -> None:
    monkeypatch.setattr(fixtures, "OUT", out)
    monkeypatch.setattr(sys, "argv", ["poker_view_fixtures", *args])
    fixtures.main()


def test_the_script_writes_the_views(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, text: str
) -> None:
    out = tmp_path / "fixtures" / "views.json"
    _run(monkeypatch, out)
    assert out.read_text() == text


def test_check_passes_on_current_views(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, text: str
) -> None:
    out = tmp_path / "views.json"
    out.write_text(text)
    _run(monkeypatch, out, "--check")


@pytest.mark.parametrize("stale", [None, "{}\n"])
def test_check_fails_on_stale_or_missing_views_and_writes_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stale: str | None
) -> None:
    out = tmp_path / "views.json"
    if stale is not None:
        out.write_text(stale)
    with pytest.raises(SystemExit, match="out of date"):
        _run(monkeypatch, out, "--check")
    assert (out.read_text() if out.exists() else None) == stale
