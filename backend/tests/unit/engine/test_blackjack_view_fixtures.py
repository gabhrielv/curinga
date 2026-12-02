"""The 21 table's tests run on real server views (frontend/src/games/blackjack/fixtures/views.json).
When the engine changes what a view says, the fixtures must be written again, or the table would be
tested against views the server no longer sends. Each scenario must also still show the path it is
named after: a rule change that, say, stops a split from keeping its cursed card fails here, not in
a frontend test that quietly reads a view without it."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import pytest

import scripts.blackjack_view_fixtures as fixtures
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    CURSED_CARD,
    DRUNK_DEALER,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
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
    hint = "run `uv run python -m scripts.blackjack_view_fixtures`"
    assert out.exists(), hint
    if out.read_text() != text:  # no assert: pytest's diff of a 1.6 MB line never finishes
        disk, now = json.loads(out.read_text()), json.loads(text)
        stale = sorted(n for n in disk.keys() | now.keys() if disk.get(n) != now.get(n))
        pytest.fail(f"views.json is out of date in {stale}: {hint}", pytrace=False)


# ------------------------------------------------------------------ helpers
def results(sc: Scenario) -> dict[int, dict[str, Any]]:
    """Each settled round's ``last_round``, by round number."""
    out: dict[int, dict[str, Any]] = {}
    for view in sc["views"]:
        last = view["last_round"]
        if last is not None:
            out.setdefault(last["round"], last)
    return out


def mine(sc: Scenario, round_no: int = 1) -> dict[str, Any]:
    seat: dict[str, Any] = results(sc)[round_no]["seats"][sc["seat"]]
    return seat


def my_hands(sc: Scenario, round_no: int = 1) -> list[dict[str, Any]]:
    hands: list[dict[str, Any]] = mine(sc, round_no)["hands"]
    return hands


def outcomes(sc: Scenario, round_no: int = 1) -> list[str]:
    return [h["outcome"] for h in my_hands(sc, round_no)]


def after(sc: Scenario, step: str) -> View:
    """The view right after ``step`` (its first occurrence)."""
    view: View = sc["views"][sc["steps"].index(step)]
    return view


def before(sc: Scenario, step: str) -> View:
    view: View = sc["views"][sc["steps"].index(step) - 1]
    return view


def my_seat(sc: Scenario, view: View) -> dict[str, Any]:
    seat: dict[str, Any] = view["seats"][sc["seat"]]
    return seat


def in_round(sc: Scenario, round_no: int) -> list[View]:
    return [v for v in sc["views"] if v["round"] == round_no]


def ids(events: list[dict[str, Any]]) -> list[str]:
    return [e["id"] for e in events]


def phases(sc: Scenario) -> list[str]:
    return [v["phase"] for v in sc["views"]]


# ------------------------------------------------------------------ each scenario's point
def _hit_stand_win(sc: Scenario) -> None:
    assert "2:hit" in sc["steps"] and "2:stand" in sc["steps"]
    (hand,) = my_hands(sc)
    assert len(hand["cards"]) == 3 and hand["outcome"] == "win"


def _double_win(sc: Scenario) -> None:
    (hand,) = my_hands(sc)
    assert hand["doubled"] and len(hand["cards"]) == 3 and hand["bet"] == 100
    assert mine(sc)["delta"] > 0 and mine(sc)["bet"] == 50


def _split_both_win(sc: Scenario) -> None:
    assert outcomes(sc) == ["win", "win"] and mine(sc)["delta"] == 100


def _split_one_each(sc: Scenario) -> None:
    assert outcomes(sc) == ["win", "lose"] and mine(sc)["delta"] == 0


def _bust(sc: Scenario) -> None:
    (hand,) = my_hands(sc)
    assert hand["outcome"] == "bust" and hand["total"] > 21
    assert my_seat(sc, after(sc, "2:hit"))["hands"][0]["busted"]


def _push(sc: Scenario) -> None:
    assert outcomes(sc) == ["push"] and mine(sc)["delta"] == 0


def _lose(sc: Scenario) -> None:
    assert outcomes(sc) == ["lose"] and mine(sc)["delta"] < 0


def _blackjack(sc: Scenario) -> None:
    assert outcomes(sc) == ["blackjack"] and mine(sc)["delta"] == 75  # 3:2 on 50
    assert not any(step.startswith("2:") and "bet" not in step for step in sc["steps"])


def _twenty_one_in_three(sc: Scenario) -> None:
    (hand,) = my_hands(sc)
    assert len(hand["cards"]) == 3 and hand["total"] == 21 and hand["outcome"] == "win"


def _dealer_bust(sc: Scenario) -> None:
    dealer = results(sc)[1]["dealer"]
    assert dealer["busted"] and len(dealer["cards"]) == 3 and outcomes(sc) == ["win"]


def _peek_no_natural(sc: Scenario) -> None:
    playing = [v for v in sc["views"] if v["phase"] == "playing"]
    assert playing and all(v["dealer"]["cards"][0][0] == "A" for v in playing)
    assert all(v["dealer"]["peeked"] and v["dealer"]["hidden"] == 1 for v in playing)
    dealer = results(sc)[1]["dealer"]
    assert dealer["peeked"] and not dealer["natural"]


def _dealer_natural(sc: Scenario) -> None:
    dealer = results(sc)[1]["dealer"]
    assert dealer["natural"] and dealer["peeked"] and len(dealer["cards"]) == 2
    assert "playing" not in phases(sc)
    assert outcomes(sc) == ["lose"]


def _all_resolved_at_deal(sc: Scenario) -> None:
    """Two betting views in a row: my bet, the last one, dealt and settled the round."""
    assert "playing" not in phases(sc)
    first, second = before(sc, "2:bet:50"), after(sc, "2:bet:50")
    assert first["phase"] == second["phase"] == "betting"
    assert first["last_round"] is None and second["last_round"]["round"] == 1
    assert not second["last_round"]["dealer"]["natural"]
    assert all(h["outcome"] == "blackjack" for s in mine_all(sc) for h in s["hands"])


def mine_all(sc: Scenario) -> list[dict[str, Any]]:
    seats: list[dict[str, Any]] = results(sc)[1]["seats"]
    return seats


def _streak(wins: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        assert sorted(results(sc)) == list(range(1, wins + 1))
        assert all(mine(sc, r)["delta"] > 0 for r in range(1, wins + 1))

    return check


def _others(sc: Scenario) -> None:
    seats = mine_all(sc)
    hit, double, bust, split = seats[0]["hands"], seats[1]["hands"], seats[3]["hands"], seats[4]
    assert len(hit[0]["cards"]) == 3 and hit[0]["outcome"] != "bust"
    assert double[0]["doubled"] and len(double[0]["cards"]) == 3
    assert bust[0]["outcome"] == "bust"
    assert len(split["hands"]) == 2
    assert [len(h["cards"]) for h in my_hands(sc)] == [2]


def _insurance_on_bust(sc: Scenario) -> None:
    busted = after(sc, "2:hit")
    hand = my_seat(sc, busted)["hands"][0]
    assert hand["bust_pending"] and not hand["busted"]
    assert busted["you"]["legal"] == ["use_insurance", "accept_bust"]
    used = after(sc, "2:use_insurance")
    assert len(my_seat(sc, used)["hands"][0]["cards"]) == 2
    assert my_seat(sc, used)["insurance_uses"] == 0
    assert not {"double", "split"} & set(used["you"]["legal"])
    assert outcomes(sc) != ["bust"]


def _insurance_voluntary(sc: Scenario) -> None:
    three = my_seat(sc, after(sc, "2:hit"))["hands"][0]
    assert len(three["cards"]) == 3 and not three["bust_pending"] and not three["busted"]
    used = after(sc, "2:use_insurance")
    assert len(my_seat(sc, used)["hands"][0]["cards"]) == 2
    assert not {"double", "split"} & set(used["you"]["legal"])
    assert len(my_hands(sc)[0]["cards"]) == 3


def _activation(
    card_id: str, check: Callable[[Scenario, View], None]
) -> Callable[[Scenario], None]:
    """Announced in round 1, active in round 2, gone in round 3."""

    def run(sc: Scenario) -> None:
        one, two, three = (in_round(sc, r)[0] for r in (1, 2, 3))
        assert ids(one["events"]["pending"]) == [card_id] and not one["events"]["active"]
        assert ids(two["events"]["active"]) == [card_id] and not two["events"]["pending"]
        assert not three["events"]["active"] and three["target"] == 21
        assert three["dealer_threshold"] == 17
        check(sc, two)

    return run


def _moving_19(sc: Scenario, two: View) -> None:
    assert two["target"] == 19 and two["dealer_threshold"] == 15
    assert two["events"]["active"][0]["params"] == {"target": 19}
    assert outcomes(sc, 2) == ["blackjack"]  # a two-card 19 is the natural


def _moving_25(sc: Scenario, two: View) -> None:
    assert two["target"] == 25 and two["dealer_threshold"] == 21
    assert not results(sc)[2]["dealer"]["peeked"]  # no natural at 25


def _drunk_18(sc: Scenario, two: View) -> None:
    assert two["dealer_threshold"] == 18
    assert two["events"]["active"][0]["params"]["variant"] == "hit_to_18"
    dealer = results(sc)[2]["dealer"]
    assert len(dealer["cards"]) == 3  # it drew on its 17


def _drunk_15(sc: Scenario, two: View) -> None:
    assert two["dealer_threshold"] == 15
    assert two["events"]["active"][0]["params"]["variant"] == "stand_on_15"
    dealer = results(sc)[2]["dealer"]
    assert len(dealer["cards"]) == 2 and dealer["total"] == 15  # it stood on 15


def _cursed_to_me(sc: Scenario) -> None:
    assert ids(sc["views"][0]["events"]["active"]) == [CURSED_CARD]
    assert my_seat(sc, after(sc, "2:hit"))["hands"][0]["cursed_at"] == 2
    (hand,) = my_hands(sc)
    assert hand["cursed_at"] == 2 and hand["toll"] == hand["bet"] == 50
    assert hand["outcome"] == "win" and hand["delta"] == 0  # +50 less the toll


def _cursed_to_dealer(sc: Scenario) -> None:
    assert ids(sc["views"][0]["events"]["active"]) == [CURSED_CARD]
    for view in sc["views"]:
        assert all(h["cursed_at"] is None for s in view["seats"] for h in s["hands"])
    assert all(h["toll"] == 0 for s in mine_all(sc) for h in s["hands"])


def _cursed_split(sc: Scenario) -> None:
    dealt = my_seat(sc, before(sc, "2:split"))["hands"][0]
    assert dealt["cursed_at"] == 0
    split = my_seat(sc, after(sc, "2:split"))["hands"]
    assert [h["cursed_at"] for h in split] == [0, None]
    assert [(h["cursed_at"], h["toll"]) for h in my_hands(sc)] == [(0, 50), (None, 0)]


def _insurance_granted(sc: Scenario) -> None:
    one, two = in_round(sc, 1)[0], in_round(sc, 2)[0]
    assert ids(one["events"]["pending"]) == [BUST_INSURANCE]
    assert all(s["insurance_uses"] == 0 for s in one["seats"])
    assert all(s["insurance_uses"] == 1 for s in two["seats"])
    assert my_seat(sc, after(sc, "2:hit"))["hands"][0]["bust_pending"]


def _two_active_one_queued(sc: Scenario) -> None:
    first = sc["views"][0]
    assert ids(first["events"]["active"]) == [DRUNK_DEALER, MOVING_TARGET]
    assert ids(first["events"]["pending"]) == [CURSED_CARD]
    assert first["target"] == 19 and first["dealer_threshold"] == 18
    assert [e["owner"] for e in first["events"]["active"]] == [None, 1]
    two = in_round(sc, 2)[0]
    assert ids(two["events"]["active"]) == [CURSED_CARD] and not two["events"]["pending"]


def _play_card_me(sc: Scenario) -> None:
    step = f"2:play_card:{MOVING_TARGET}"
    played = after(sc, step)
    assert before(sc, step)["you"]["chaos_hand"] == [MOVING_TARGET, DRUNK_DEALER]
    assert played["you"]["chaos_hand"] == [DRUNK_DEALER]
    assert [(e["id"], e["owner"]) for e in played["events"]["pending"]] == [(MOVING_TARGET, 2)]
    assert ids(in_round(sc, 2)[0]["events"]["active"]) == [MOVING_TARGET]


def _play_gala_me(sc: Scenario) -> None:
    # a wave card from my hand in a room (rules_version 8): my win in round 2 pays 2 to 1
    step = f"2:play_card:{GALA_ROUND}"
    played = after(sc, step)
    assert before(sc, step)["you"]["chaos_hand"] == [GALA_ROUND, MOVING_TARGET]
    assert played["you"]["chaos_hand"] == [MOVING_TARGET]
    assert [(e["id"], e["owner"]) for e in played["events"]["pending"]] == [(GALA_ROUND, 2)]
    assert ids(in_round(sc, 2)[0]["events"]["active"]) == [GALA_ROUND]
    mine = next(s for s in in_round(sc, 3)[0]["last_round"]["seats"] if s["seat"] == 2)
    assert mine["hands"][0]["outcome"] == "win" and mine["delta"] == 2 * mine["bet"]


def _play_card_bot(sc: Scenario) -> None:
    played = after(sc, f"0:play_card:{BUST_INSURANCE}")
    assert [(e["id"], e["owner"]) for e in played["events"]["pending"]] == [(BUST_INSURANCE, 0)]
    assert played["seats"][0]["chaos_hand_size"] == 0
    assert all(s["chaos_hand"] is None for v in sc["views"] for s in v["seats"])
    two = in_round(sc, 2)[0]
    assert [s["insurance_uses"] for s in two["seats"]] == [1, 0, 0, 0, 0, 0]


def _draft_revealed(sc: Scenario) -> None:
    assert all(v["draft"] == {"enabled": True, "stake": None} for v in in_round(sc, 1))
    assert in_round(sc, 2)[0]["draft"]["stake"] is not None


def _draft_won_fourth_card(sc: Scenario) -> None:
    discarding = before(sc, "2:discard_card:0")
    assert discarding["phase"] == "discarding"
    assert my_seat(sc, discarding)["pending_discard"]
    assert discarding["you"]["legal"] == ["discard_card"]
    stake = discarding["draft"]["stake"]
    assert len(discarding["you"]["chaos_hand"]) == 4 and discarding["you"]["chaos_hand"][3] == stake
    over = after(sc, "2:discard_card:0")
    assert over["phase"] == "over" and len(over["you"]["chaos_hand"]) == 3


def _match_won(sc: Scenario) -> None:
    last = sc["views"][-1]
    chips = [s["chips"] for s in last["seats"]]
    assert last["phase"] == "over" and chips[sc["seat"]] == max(chips)
    assert chips.count(max(chips)) == 1


def _match_lost(sc: Scenario) -> None:
    last = sc["views"][-1]
    chips = [s["chips"] for s in last["seats"]]
    assert last["phase"] == "over" and chips[sc["seat"]] < max(chips)


def _eliminated_me(sc: Scenario) -> None:
    out = after(sc, "2:bet:20")
    assert out["phase"] == "playing"
    two = in_round(sc, 2)
    assert two and all(my_seat(sc, v)["eliminated"] for v in two)
    assert all(not v["you"]["legal"] for v in two)
    assert my_hands(sc, 2) == [] and results(sc)[2]["seats"][0]["hands"]


def _two_seats(sc: Scenario) -> None:
    assert sc["seat"] == 1 and len(sc["views"][0]["seats"]) == 2 and outcomes(sc) == ["win"]


def _four_seats(sc: Scenario) -> None:
    assert len(sc["views"][0]["seats"]) == 4 and outcomes(sc) == ["win"]


def _bet_over_500(sc: Scenario) -> None:
    assert mine(sc)["bet"] > 500 and mine(sc)["delta"] == mine(sc)["bet"]
    assert sc["views"][0]["you"]["bet_limits"] == {"min": 10, "max": 1000}


def _events_off(sc: Scenario) -> None:
    betting = sc["views"][0]
    assert betting["you"]["chaos_hand"] == [MOVING_TARGET, BUST_INSURANCE]
    assert betting["you"]["playable_cards"] == [] and "play_card" not in betting["you"]["legal"]
    assert betting["draft"]["enabled"] is False
    assert all(not v["events"]["active"] and not v["events"]["pending"] for v in sc["views"])


# ------------------------------------------------------------------ the wave 1 cards
def _gala(sc: Scenario, two: View) -> None:
    assert results(sc)[2]["win_multiplier"] == 2 and results(sc)[1]["win_multiplier"] == 1


def _gala_win(sc: Scenario) -> None:
    assert results(sc)[1]["win_multiplier"] == 2
    (hand,) = my_hands(sc)
    assert hand["outcome"] == "win" and hand["delta"] == 2 * hand["bet"]


def _gala_blackjack(sc: Scenario) -> None:
    (hand,) = my_hands(sc)
    assert hand["outcome"] == "blackjack" and hand["delta"] == 3 * hand["bet"]


def _flag(sc: Scenario, two: View) -> None:
    assert "surrender" not in sc["views"][0]["you"]["legal"]


def _flag_me(sc: Scenario) -> None:
    asked = before(sc, "2:surrender")
    assert "surrender" in asked["you"]["legal"]
    hand = my_seat(sc, after(sc, "2:surrender"))["hands"][0]
    assert hand["surrendered"] and hand["stood"] and hand["refund"] == 25
    (out,) = my_hands(sc)
    assert out["outcome"] == "surrender" and out["refund"] == 25 and out["delta"] == -25


def _flag_bot(sc: Scenario) -> None:
    assert "0:surrender" in sc["steps"]
    bot = results(sc)[1]["seats"][0]["hands"][0]
    assert bot["outcome"] == "surrender" and bot["refund"] == 25


def _flag_ends_round(sc: Scenario) -> None:
    # my surrender is the round's last action: its view already settled the round
    i = sc["steps"].index("5:surrender")
    assert "surrender" in sc["views"][i - 1]["you"]["legal"]
    view = sc["views"][i]
    assert view["phase"] == "betting" and view["last_round"]["round"] == 1
    (out,) = my_hands(sc)
    assert out["outcome"] == "surrender" and out["refund"] == 25 and out["delta"] == -25


def _flag_and_five(sc: Scenario) -> None:
    assert ids(sc["views"][0]["events"]["active"]) == [WHITE_FLAG, FIVE_CARD_RULE]


def _free(sc: Scenario, two: View) -> None:
    assert ids(two["events"]["active"]) == [FREE_SPLIT]


def _free_split_differ(sc: Scenario) -> None:
    split = before(sc, "2:split")
    assert [c[0] for c in my_seat(sc, split)["hands"][0]["cards"]] == ["K", "7"]
    assert [h["cards"] for h in my_hands(sc)] == [["KS", "9S"], ["7D", "TD"]]


def _free_split_four(sc: Scenario) -> None:
    assert sc["steps"].count("2:split") == 3 and len(my_hands(sc)) == 4
    four = next(v for v in sc["views"] if len(my_seat(sc, v)["hands"]) == 4)
    assert "split" not in four["you"]["legal"]  # four hands is the most


def _free_split_middle(sc: Scenario) -> None:
    splits = [i for i, step in enumerate(sc["steps"]) if step == "2:split"]
    third = sc["views"][splits[2] - 1]
    assert (
        third["turn"] == {"seat": sc["seat"], "hand": 1} and len(my_seat(sc, third)["hands"]) == 3
    )
    assert [h["cards"] for h in my_hands(sc)] == [
        ["8S", "TD"],
        ["8D", "9S"],
        ["8C", "TH"],
        ["8H", "TS"],
    ]


def _face_up(shown: str | None) -> Callable[[Scenario], None]:
    def run(sc: Scenario) -> None:
        playing = next(v for v in sc["views"] if v["phase"] == "playing")
        assert ids(playing["events"]["active"]) == [FACE_UP]
        dealer = playing["dealer"]
        assert dealer["hole_shown"] == shown
        assert dealer["hidden"] == (1 if shown is None else 0)

    return run


def _five(sc: Scenario, two: View) -> None:
    assert ids(two["events"]["active"]) == [FIVE_CARD_RULE]


def _five_cards(sc: Scenario) -> None:
    fifth = [i for i, step in enumerate(sc["steps"]) if step.endswith(":hit")][-1]
    hand = my_seat(sc, sc["views"][fifth])["hands"][0]
    assert len(hand["cards"]) == 5 and hand["five_card"] and hand["stood"]
    assert outcomes(sc) == ["five_card"]


def _five_cards_ends_round(sc: Scenario) -> None:
    fifth = [i for i, step in enumerate(sc["steps"]) if step.endswith(":hit")][-1]
    view = sc["views"][fifth]
    assert view["phase"] == "betting" and view["last_round"]["round"] == 1
    assert outcomes(sc) == ["five_card"]


def _joker(sc: Scenario, two: View) -> None:
    playing = next(v for v in in_round(sc, 2) if v["phase"] == "playing")
    assert all(s["hands"][0]["cards"][0] == "**" for s in playing["seats"])
    assert playing["dealer"]["cards"][0] != "**"


def _joker_dealt(sc: Scenario) -> None:
    dealt = before(sc, "2:hit")
    assert my_seat(sc, dealt)["hands"][0]["joker_values"] == [11]
    assert all(not s["hands"][0]["joker_values"] for s in dealt["seats"] if s["seat"] != sc["seat"])
    (hand,) = my_hands(sc)
    assert hand["cards"] == ["**", "5H", "9S"] and hand["total"] == 21
    assert hand["joker_values"] == [7]


def _joker_bot(sc: Scenario) -> None:
    hands = [s["hands"][0] for s in results(sc)[1]["seats"]]
    assert all(h["cards"][0] == "**" and len(h["joker_values"]) == 1 for h in hands)


def _joker_natural(sc: Scenario) -> None:
    assert outcomes(sc) == ["blackjack"]


POINTS: dict[str, Callable[[Scenario], None]] = {
    "hit_stand_win": _hit_stand_win,
    "double_win": _double_win,
    "split_both_win": _split_both_win,
    "split_one_each": _split_one_each,
    "bust": _bust,
    "push": _push,
    "lose": _lose,
    "blackjack": _blackjack,
    "twenty_one_in_three": _twenty_one_in_three,
    "dealer_bust": _dealer_bust,
    "peek_no_natural": _peek_no_natural,
    "dealer_natural": _dealer_natural,
    "all_resolved_at_deal": _all_resolved_at_deal,
    "streak_3": _streak(3),
    "streak_5": _streak(5),
    "others_hit_double_bust_split": _others,
    "insurance_on_bust": _insurance_on_bust,
    "insurance_voluntary": _insurance_voluntary,
    "moving_19": _activation(MOVING_TARGET, _moving_19),
    "moving_25": _activation(MOVING_TARGET, _moving_25),
    "drunk_18": _activation(DRUNK_DEALER, _drunk_18),
    "drunk_15": _activation(DRUNK_DEALER, _drunk_15),
    "cursed_to_me": _cursed_to_me,
    "cursed_to_dealer": _cursed_to_dealer,
    "cursed_split": _cursed_split,
    "insurance_granted": _insurance_granted,
    "two_active_one_queued": _two_active_one_queued,
    "play_card_me": _play_card_me,
    "play_gala_me": _play_gala_me,
    "play_card_bot": _play_card_bot,
    "draft_revealed": _draft_revealed,
    "draft_won_fourth_card": _draft_won_fourth_card,
    "match_won": _match_won,
    "match_lost": _match_lost,
    "eliminated_me": _eliminated_me,
    "two_seats": _two_seats,
    "four_seats": _four_seats,
    "bet_over_500": _bet_over_500,
    "events_off": _events_off,
    "gala_activation": _activation(GALA_ROUND, _gala),
    "gala_win": _gala_win,
    "gala_blackjack": _gala_blackjack,
    "flag_activation": _activation(WHITE_FLAG, _flag),
    "flag_me": _flag_me,
    "flag_bot": _flag_bot,
    "flag_ends_round": _flag_ends_round,
    "flag_and_five": _flag_and_five,
    "free_activation": _activation(FREE_SPLIT, _free),
    "free_split_differ": _free_split_differ,
    "free_split_four": _free_split_four,
    "free_split_middle": _free_split_middle,
    "face_up_all": _face_up("all"),
    "face_up_mine": _face_up("you"),
    "face_up_other": _face_up(None),
    "five_activation": _activation(FIVE_CARD_RULE, _five),
    "five_cards": _five_cards,
    "five_cards_ends_round": _five_cards_ends_round,
    "joker_activation": _activation(JOKER_CARD, _joker),
    "joker_dealt": _joker_dealt,
    "joker_bot": _joker_bot,
    "joker_natural": _joker_natural,
}


def test_every_path_the_21_table_stages_has_a_scenario(scenarios: dict[str, Scenario]) -> None:
    # The names on disk, not the ones just built (those always equal SCENARIOS).
    assert set(json.loads(fixtures.OUT.read_text())) == set(fixtures.SCENARIOS) == set(POINTS)


@pytest.mark.parametrize("name", sorted(POINTS))
def test_each_scenario_shows_its_path(scenarios: dict[str, Scenario], name: str) -> None:
    sc = scenarios[name]
    assert len(sc["steps"]) == len(sc["views"]) and sc["steps"][0] == "start"
    POINTS[name](sc)


def test_every_view_is_the_recorded_seat_s_own(scenarios: dict[str, Scenario]) -> None:
    for sc in scenarios.values():
        assert all(v["you"]["seat"] == sc["seat"] for v in sc["views"])
