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
    BLACKJACK_CARDS,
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


def _cursed_to_dealer(sc: Scenario) -> None:
    assert ids(sc["views"][0]["events"]["active"]) == [CURSED_CARD]
    for view in sc["views"]:
        assert all(h["cursed_at"] is None for s in view["seats"] for h in s["hands"])
    assert all(h["toll"] == 0 for s in results(sc)[3]["seats"] for h in s["hands"])


def _cursed_split(sc: Scenario) -> None:
    dealt = my_seat(sc, before(sc, "2:split"))["hands"][0]
    assert dealt["cursed_at"] == 0
    split = my_seat(sc, after(sc, "2:split"))["hands"]
    assert [h["cursed_at"] for h in split] == [0, None]
    assert [(h["cursed_at"], h["toll"]) for h in my_hands(sc, 3)] == [(0, 50), (None, 0)]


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
    assert all(not v["events"]["active"] and not v["plays"] for v in sc["views"])


# ------------------------------------------------------------------ the chaos cards, on a turn
def last(sc: Scenario) -> dict[str, Any]:
    settled: dict[str, Any] = sc["views"][-1]["last_round"]
    return settled


def _settles(*expected: tuple[str, int]) -> Callable[[Scenario], None]:
    """My hands of the last settled round: outcome and chips."""

    def check(sc: Scenario) -> None:
        hands = last(sc)["seats"][sc["seat"]]["hands"]
        assert [(h["outcome"], h["delta"]) for h in hands] == list(expected)
        assert any(step.startswith(f"{sc['seat']}:play_card") for step in sc["steps"])

    return check


def _bot_plays(card_id: str, seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        step = next(s for s in sc["steps"] if "play_card" in s)
        assert step.split(":")[:3] == [str(seat), "play_card", card_id]
        assert all(s["chaos_hand"] is None for v in sc["views"] for s in v["seats"])

    return check


def _deal_round_2(sc: Scenario) -> None:
    sizes = [[s["chaos_hand_size"] for s in sc["views"][i]["seats"]] for i in (0, -1)]
    assert sizes == [[2, 0, 1, 0, 0, 0], [2, 1, 2, 1, 1, 1]]


def _limit_19(sc: Scenario) -> None:
    step = f"2:play_card:{MOVING_TARGET}:choice=19"
    one, two = before(sc, step), after(sc, step)
    totals = [[s["hands"][0]["total"] for s in v["seats"]][:3] for v in (one, two)]
    assert totals == [[21, 20, 17], [11, 20, 17]] and two["seats"][1]["hands"][0]["busted"]
    assert (one["target"], two["target"], two["dealer_threshold"]) == (21, 19, 15)


def _limit_25(sc: Scenario) -> None:
    two = after(sc, f"2:play_card:{MOVING_TARGET}:choice=25")
    assert (two["target"], two["dealer_threshold"]) == (25, 21)
    assert last(sc)["seats"][0]["hands"][0]["outcome"] != "blackjack"


def _curse_three_rounds(sc: Scenario) -> None:
    left = {v["round"]: [e["remaining"] for e in v["events"]["active"]] for v in sc["views"]}
    assert left == {3: [3], 4: [2], 5: [1], 6: [], 7: []}
    (hand,) = my_hands(sc, 4)
    assert hand["cursed_at"] == 2 and hand["toll"] == hand["bet"] == 50


def _face_up_mine(sc: Scenario) -> None:
    dealer = after(sc, f"2:play_card:{FACE_UP}")["dealer"]
    assert dealer["hole_shown"] == "you" and dealer["hidden"] == 0


def _face_up_bot(sc: Scenario) -> None:
    _bot_plays(FACE_UP, 0)(sc)
    assert all(v["dealer"]["hole_shown"] is None for v in sc["views"])


def _flag_mine_last(sc: Scenario) -> None:
    """My flag is the round's last action: its view already settled the round."""
    view = after(sc, f"5:play_card:{WHITE_FLAG}")
    assert view["phase"] == "betting" and view["last_round"]["round"] == 3 and view["plays"] == []
    assert [p["owner"] for p in view["last_round"]["plays"]] == [5]
    (hand,) = view["last_round"]["seats"][5]["hands"]
    assert (hand["outcome"], hand["refund"], hand["delta"]) == ("surrender", 25, -25)


def _free_split_4(sc: Scenario) -> None:
    dealt = my_seat(sc, before(sc, f"2:play_card:{FREE_SPLIT}"))["hands"][0]["cards"]
    assert [c[0] for c in dealt] == ["8", "T"]
    four = next(v for v in sc["views"] if len(my_seat(sc, v)["hands"]) == 4)
    assert "split" not in four["you"]["legal"]  # four hands is the most


def _free_split_middle(sc: Scenario) -> None:
    at = [i for i, step in enumerate(sc["steps"]) if step == "2:split"][-1]
    third = sc["views"][at - 1]
    assert third["turn"] == {"seat": 2, "hand": 1} and len(my_seat(sc, third)["hands"]) == 3
    hands = [h["cards"] for h in my_hands(sc, 3)]
    assert hands == [["8S", "TD"], ["8D", "9S"], ["8C", "TH"], ["8H", "TS"]]


def _five_ends_round(sc: Scenario) -> None:
    fifth = [i for i, step in enumerate(sc["steps"]) if step == "5:hit"][-1]
    view = sc["views"][fifth]
    assert view["phase"] == "betting" and view["last_round"]["round"] == 3
    assert outcomes(sc, 3) == ["five_card"]


def _insurance_bust(sc: Scenario) -> None:
    busted = after(sc, "2:hit")
    hand = my_seat(sc, busted)["hands"][0]
    assert hand["bust_pending"] and not hand["busted"]
    assert busted["you"]["legal"] == ["play_card", "accept_bust"]
    used = after(sc, f"2:play_card:{BUST_INSURANCE}")
    assert len(my_seat(sc, used)["hands"][0]["cards"]) == 2
    assert not {"double", "split"} & set(used["you"]["legal"])
    assert outcomes(sc, 3) != ["bust"]


def _insurance_skipped(sc: Scenario) -> None:
    assert outcomes(sc, 3) == ["bust"] and sc["views"][-1]["you"]["chaos_hand"] == [BUST_INSURANCE]


def _two_collective(sc: Scenario) -> None:
    most = max((ids(v["events"]["active"]) for v in sc["views"]), key=len)
    assert set(most) == {DRUNK_DEALER, MOVING_TARGET}


def _last_round(sc: Scenario) -> None:
    _settles(("win", 100))(sc)
    assert sc["views"][-1]["phase"] == "over"


# ------------------------------------------------------------------ a run's fight
def _account(view: View) -> dict[str, Any]:
    account: dict[str, Any] = view["you"]["house"]
    return account


def _duel(sc: Scenario) -> None:
    opens = after(sc, "start")
    assert "bet" not in opens["you"]["legal"] and _account(opens)["why_not"] == "turn"
    first = after(sc, "1:bet:50")  # the rival's bet is on the table before mine
    assert first["seats"][1]["bet"] == 50 and "bet" in first["you"]["legal"]
    offer, taken = after(sc, "0:ask_card:debt"), after(sc, "0:take_card:1")
    assert len(_account(offer)["offer"]) == 2 and offer["you"]["legal"] == ["take_card"]
    assert _account(offer)["debt"] == _account(first)["debt"] + 1000
    assert len(taken["you"]["chaos_hand"]) == len(offer["you"]["chaos_hand"]) + 1
    end = sc["views"][-1]
    assert outcomes(sc) == ["win"]
    assert _account(end)["steps"] == 1 and _account(end)["debt"] == _account(first)["debt"]


def _duel_three(sc: Scenario) -> None:
    offer, other = after(sc, "0:ask_card:debt"), after(sc, "0:swap_cards")
    assert len(sc["views"][0]["seats"]) == 3
    assert len(_account(offer)["offer"]) == len(_account(other)["offer"]) == 3
    assert _account(offer)["can_swap"] and not _account(other)["can_swap"]
    assert {o["playable"] for v in (offer, other) for o in _account(v)["offer"]} == {True, False}


def _duel_fichas(sc: Scenario) -> None:
    before, offer = sc["views"][-2], sc["views"][-1]
    assert _account(before)["pay"] == ["fichas"] and _account(before)["why_not"] is None
    assert _account(offer)["purse"] == _account(before)["purse"] - 1000
    assert _account(offer)["debt"] == _account(before)["debt"]


def _duel_limit(sc: Scenario) -> None:
    said = {v["round"]: (v["target"], v["next_target"]) for v in sc["views"]}
    assert said[1] == (21, None) and said[2][0] == 21
    assert said[2][1] in (19, 25) and said[3] == (said[2][1], None)


def _duel_doubles(sc: Scenario) -> None:
    assert [(v["round"], v["min_bet"]) for v in (sc["views"][0], sc["views"][-1])] == [
        (3, 50),
        (4, 100),
    ]


def _duel_end(won: bool) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        end = sc["views"][-1]
        assert end["phase"] == "over" and end["you"]["house"]["why_not"] == "turn"
        mine, rival = (seat["chips"] for seat in end["seats"])
        assert (mine > rival) == won and mine != rival

    return check


# ------------------------------------------------------------------ a run's improved cards
def _plus(card_id: str, seat: int, *more: Callable[[Scenario], None]) -> Callable[[Scenario], None]:
    """``seat`` plays the card with a "+", and every seat is told so."""

    def check(sc: Scenario) -> None:
        at = next(i for i, step in enumerate(sc["steps"]) if "play_card" in step)
        assert sc["steps"][at].split(":")[:3] == [str(seat), "play_card", card_id + "+"]
        view = sc["views"][at]
        plays = view["plays"] or view["last_round"]["plays"]
        assert [(p["id"], p["owner"], p["upgraded"]) for p in plays] == [(card_id, seat, True)]
        for point in more:
            point(sc)

    return check


def _pays(seat: int, *expected: tuple[str, int]) -> Callable[[Scenario], None]:
    """The seat's hands in the round its card was played in."""

    def check(sc: Scenario) -> None:
        hands = results(sc)[3]["seats"][seat]["hands"]
        assert [(h["outcome"], h["delta"]) for h in hands] == list(expected)

    return check


def _limit_22(sc: Scenario) -> None:
    asked = next(v for v in sc["views"] if "play_card" in v["you"]["legal"])
    assert asked["you"]["needs"] == [{"choice": [19, 20, 21, 22, 23, 24, 25]}]
    played = after(sc, f"0:play_card:{MOVING_TARGET}+:choice=22")
    assert (played["target"], played["dealer_threshold"]) == (22, 18)


def _drunk_two_rounds(sc: Scenario) -> None:
    left = {v["round"]: [e["remaining"] for e in v["events"]["active"]] for v in sc["views"]}
    assert left == {3: [2], 4: [1], 5: []}
    assert all(e["upgraded"] for v in sc["views"] for e in v["events"]["active"])
    assert {results(sc)[r]["dealer_threshold"] for r in (3, 4)} <= {15, 18}


def _curse_pays(seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        settled = results(sc)[3]["seats"]
        assert [s["bonus"] for s in settled] == [50 if s["seat"] == seat else 0 for s in settled]
        assert settled[seat]["delta"] == settled[seat]["hands"][0]["delta"] + 50

    return check


def _insured_twice(seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        steps = [s for s in sc["steps"] if s.startswith(f"{seat}:") and "bet" not in s]
        card = f"{seat}:play_card:{BUST_INSURANCE}+"
        saved = [f"{seat}:hit", card, f"{seat}:hit", f"{seat}:use_insurance", f"{seat}:stand"]
        assert steps == saved

    return check


def _late_flag(seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        (hand,) = results(sc)[3]["seats"][seat]["hands"]
        assert len(hand["cards"]) == 3 and hand["refund"] == 25

    return check


def _aces_draw(seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        hands = results(sc)[3]["seats"][seat]["hands"]
        assert [h["cards"][0][0] for h in hands] == ["A", "A"]
        assert all(len(h["cards"]) == 3 for h in hands)

    return check


def _next_card(sc: Scenario) -> None:
    shown = after(sc, f"0:play_card:{FACE_UP}+")["you"]["next_card"]
    drawn = my_seat(sc, after(sc, "0:hit"))["hands"][0]["cards"][-1]
    assert shown is not None and shown == drawn
    assert after(sc, "0:hit")["you"]["next_card"] is None


def _next_card_unseen(sc: Scenario) -> None:
    assert all(v["you"]["next_card"] is None for v in sc["views"])


def _two_jokers(seat: int) -> Callable[[Scenario], None]:
    def check(sc: Scenario) -> None:
        (hand,) = results(sc)[3]["seats"][seat]["hands"]
        assert hand["cards"][2:] == ["**", "**"] and hand["joker_values"] == [11, 5]

    return check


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
    "cursed_to_dealer": _cursed_to_dealer,
    "cursed_split": _cursed_split,
    "draft_revealed": _draft_revealed,
    "draft_won_fourth_card": _draft_won_fourth_card,
    "match_won": _match_won,
    "match_lost": _match_lost,
    "eliminated_me": _eliminated_me,
    "two_seats": _two_seats,
    "four_seats": _four_seats,
    "bet_over_500": _bet_over_500,
    "events_off": _events_off,
    "deal_round_2": _deal_round_2,
    "limit_19_table": _limit_19,
    "limit_25": _limit_25,
    "drunk_18": _settles(("win", 50)),
    "drunk_15": _settles(("win", 50)),
    "drunk_bot": _bot_plays(DRUNK_DEALER, 0),
    "curse_three_rounds": _curse_three_rounds,
    "gala_split_choice": _settles(("win", 100), ("win", 50)),
    "gala_win": _settles(("win", 100)),
    "gala_bot": _bot_plays(GALA_ROUND, 1),
    "five_win": _settles(("five_card", 50)),
    "five_ends_round": _five_ends_round,
    "joker_hit": _settles(("win", 50)),
    "faceup_mine": _face_up_mine,
    "faceup_bot": _face_up_bot,
    "flag_mine_last": _flag_mine_last,
    "flag_bot": _bot_plays(WHITE_FLAG, 0),
    "free_split_4": _free_split_4,
    "free_split_middle": _free_split_middle,
    "insurance_bust": _insurance_bust,
    "insurance_skipped": _insurance_skipped,
    "two_collective": _two_collective,
    "play_two_types": _settles(("win", 100)),
    "last_round": _last_round,
    "duel": _duel,
    "duel_three": _duel_three,
    "duel_fichas": _duel_fichas,
    "duel_limit": _duel_limit,
    "duel_doubles": _duel_doubles,
    "duel_won": _duel_end(True),
    "duel_lost": _duel_end(False),
    "plus_limit_mine": _plus(MOVING_TARGET, 0, _limit_22),
    "plus_limit_rival": _plus(MOVING_TARGET, 1),
    "plus_drunk_mine": _plus(DRUNK_DEALER, 0, _drunk_two_rounds),
    "plus_drunk_rival": _plus(DRUNK_DEALER, 1, _drunk_two_rounds),
    "plus_curse_mine": _plus(CURSED_CARD, 0, _curse_pays(0)),
    "plus_curse_rival": _plus(CURSED_CARD, 1, _curse_pays(1)),
    "plus_insurance_mine": _plus(BUST_INSURANCE, 0, _insured_twice(0)),
    "plus_insurance_rival": _plus(BUST_INSURANCE, 1, _insured_twice(1)),
    "plus_gala_mine": _plus(GALA_ROUND, 0, _pays(0, ("win", 150))),
    "plus_gala_rival": _plus(GALA_ROUND, 1, _pays(1, ("win", 150))),
    "plus_flag_mine": _plus(WHITE_FLAG, 0, _late_flag(0)),
    "plus_flag_rival": _plus(WHITE_FLAG, 1, _late_flag(1)),
    "plus_split_mine": _plus(FREE_SPLIT, 0, _aces_draw(0)),
    "plus_split_rival": _plus(FREE_SPLIT, 1, _aces_draw(1)),
    "plus_faceup_mine": _plus(FACE_UP, 0, _next_card),
    "plus_faceup_rival": _plus(FACE_UP, 1, _next_card_unseen),
    "plus_five_mine": _plus(FIVE_CARD_RULE, 0, _pays(0, ("five_card", 100))),
    "plus_five_rival": _plus(FIVE_CARD_RULE, 1, _pays(1, ("five_card", 100))),
    "plus_joker_mine": _plus(JOKER_CARD, 0, _two_jokers(0)),
    "plus_joker_rival": _plus(JOKER_CARD, 1, _two_jokers(1)),
}


def test_every_improved_card_is_played_by_me_and_by_a_rival() -> None:
    """The run's cards with a "+": the table is told both sides of each."""
    step = "{seat}:play_card:{card}+"
    for seat in (0, 1):
        played = {s for sc in json.loads(fixtures.build()).values() for s in sc["steps"]}
        for card in BLACKJACK_CARDS:
            assert any(s.startswith(step.format(seat=seat, card=card.id)) for s in played), card.id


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
