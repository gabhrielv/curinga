"""The chess table's tests run on real server views (frontend/src/games/chess/fixtures/views.json).
When the engine changes what a view says, the fixtures must be written again, or the table would be
tested against views the server no longer sends."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

import app.engine.chess.rules as rules
from app.engine.chess.cards import CHESS_DECK
from app.engine.chess.turns import BLOCKS
from scripts.chess_view_fixtures import (
    CARD_SCENARIOS,
    CARDS,
    DECK,
    DUELS,
    FILES,
    MIDDLE,
    SCENARIOS,
    CardGame,
    with_every_card,
)


@pytest.mark.parametrize("path", FILES, ids=lambda path: path.name)
def test_the_table_fixtures_match_what_the_engine_sends_now(path: Path) -> None:
    assert path.read_text() == FILES[path](), "run `uv run python -m scripts.chess_view_fixtures`"


def test_every_kind_of_move_has_a_scenario() -> None:
    names = set(SCENARIOS)
    for wanted in (
        "checkmate",
        "stalemate",
        "insufficient_material",
        "resign",
        "time",
        "draw_agreement",
        "takeback",
        "en_passant",
        "castle_short",
        "castle_long",
        "promotion_queen",
        "promotion_knight",
        "as_black",
    ):
        assert wanted in names


def test_every_way_a_match_ends_has_a_scenario() -> None:
    """Each reason the engine can end a match with reaches the table in some scenario's last view,
    so the table's stamp and its words for it are tested. The reasons are read from the engine's
    source: a new ending fails here until it gets a scenario."""
    source = Path(rules.__file__).read_text()
    reasons = set(re.findall(r'Result\(.*, "(\w+)"\)', source))
    assert len(reasons) >= 10  # the pattern still finds them
    last = [make().views[-1]["result"] for make in SCENARIOS.values()]
    ended = {result["reason"] for result in last if result}
    assert reasons <= ended, f"no scenario ends by {sorted(reasons - ended)}"


# ------------------------------------------------------------------- the cards
Views = list[dict[str, Any]]


def views_of(name: str) -> Views:
    scenario = json.loads(CARDS.read_text())[name]
    views: Views = scenario["views"]
    return views


def test_every_moment_of_a_card_has_a_scenario() -> None:
    wanted = """lava_announced lava_live lava_burns ice_holds walls_two_turns walls_save_mate
        walls_after_save coronation_announced coronation_live swap_announced swap_live shield_two
        shield_one shield_breaks haste_second haste_over mutation_waits mutation_promotes offers
        changed_piece fog_on_me fog_mine bot_plays_shield three_cards two_plays_one_turn
        drawn_by_the_table new_card"""
    assert set(wanted.split()) <= set(CARD_SCENARIOS)


def test_a_card_without_a_match_of_its_own_gets_one() -> None:
    games = with_every_card({})
    assert set(games) == {card.id.replace("chess.", "first_") for card in CHESS_DECK}
    for name, game in games.items():
        assert [play.card_id for play in game.state.plays] == [name.replace("first_", "chess.")]
        assert len(game.state.history) >= 4
    own = {"mine": CardGame(MIDDLE, white="wall").play("wall", "e4 e5")}
    assert "first_wall" not in with_every_card(own)


def test_every_card_is_played_in_some_scenario() -> None:
    scenarios = json.loads(CARDS.read_text()).values()
    played = {play["id"] for s in scenarios for view in s["views"] for play in view["plays"]}
    assert played == {card.id for card in CHESS_DECK}


def test_the_table_reads_the_deck_from_the_engine() -> None:
    told = json.loads(DECK.read_text())
    deck = told["cards"]
    assert told["blocks"] == list(BLOCKS)
    assert [card["id"] for card in deck] == [card.id for card in CHESS_DECK]
    count = {card["id"]: card["count"] for card in deck}
    assert (count["chess.lava"], count["chess.wall"], count["chess.role_swap"]) == (4, 2, 2)
    assert count["chess.shield"] == 0


def test_every_reason_not_to_play_a_card_is_listed() -> None:
    """The table has words for each reason in ``BLOCKS``. They are read from the engine's source:
    a new one fails here until it is listed, and then in the table's texts."""
    chess = Path(rules.__file__).parent
    found = {"over"}  # the view's own, once the match has ended
    for path in (chess / "turns.py", *(chess / "cards").glob("*.py")):
        says = r"def (?:blocked|refusal|_taken)\(.*?(?=\n    def |\Z)"
        for body in re.findall(says, path.read_text(), re.S):
            found |= {text for text in re.findall(r'"([a-z_]+)"', body)}
    assert found == set(BLOCKS)


def test_a_scenario_shows_what_its_name_says() -> None:
    """Each name's last view, so that a change in the engine never leaves a scenario empty."""

    def last(name: str) -> dict[str, Any]:
        return views_of(name)[-1]

    def card(name: str) -> dict[str, Any]:
        (shown,) = last(name)["cards"]
        return dict(shown)

    assert not card("lava_announced")["live"] and card("lava_announced")["squares"]
    assert card("lava_live")["live"] and last("lava_live")["terrain"]["lava"]
    burns = views_of("lava_burns")
    assert burns[-2]["burning"] == ["a4"] and burns[-1]["captured"][1][0]["burned"]
    assert last("ice_holds")["terrain"]["locked"] == ["d4"]
    assert card("walls_two_turns")["turns"] == 2 and last("walls_two_turns")["terrain"]["walls"]
    assert last("walls_save_mate")["you"]["saving"]
    assert last("walls_save_mate")["you"]["legal"] == ["play_card", "resign"]
    after = last("walls_after_save")
    assert after["phase"] == "playing" and after["terrain"]["walls"] and not after["you"]["saving"]
    assert not card("coronation_announced")["live"]
    assert last("coronation_live")["terrain"]["promotion_ranks"] == {"white": 6, "black": 3}
    assert len(card("swap_announced")["pieces"]) == 2 and not card("swap_announced")["live"]
    assert card("swap_live")["live"] and card("swap_live")["pieces"][0]["back"]
    assert (card("shield_two")["turns"], card("shield_one")["turns"]) == (2, 1)
    breaks = views_of("shield_breaks")
    assert breaks[-2]["terrain"]["shielded"] and not breaks[-1]["terrain"]["shielded"]
    assert breaks[-1]["check"]
    assert last("haste_second")["second_move"] == 0
    assert "end_turn" in last("haste_second")["you"]["legal"]
    assert last("haste_over")["second_move"] is None and last("haste_over")["to_act"] == 1
    assert "z" in last("mutation_waits")["you"]["promotions"]
    assert last("mutation_promotes")["board"].startswith("Z")
    assert len(last("offers")["you"]["offers"]) == 3
    assert card("changed_piece")["pieces"][0]["back"]
    assert views_of("fog_on_me")[3]["fog"]["seats"] == [0]
    assert (
        views_of("fog_on_me")[3]["history"][-1]["hidden"] and not last("fog_on_me")["fog"]["seats"]
    )
    assert views_of("fog_mine")[2]["fog"]["seats"] == [1]
    assert last("bot_plays_shield")["plays"][-1]["seat"] == 1
    assert len(last("three_cards")["you"]["chaos_hand"]) == 3
    assert [play["seat"] for play in last("two_plays_one_turn")["plays"]] == [1, 1]
    drawn = last("drawn_by_the_table")
    assert [play["seat"] for play in drawn["plays"]] == [None] and drawn["cards"]
    hands = [len(view["you"]["chaos_hand"]) for view in views_of("new_card")]
    assert hands[-1] == hands[0] + 1


# ------------------------------------------------------------------ a run's fight
def duel(name: str) -> list[dict[str, Any]]:
    views: list[dict[str, Any]] = json.loads(DUELS.read_text())[name]["views"]
    return views


def test_a_fight_shows_the_offer_the_step_and_what_i_owe() -> None:
    first, offer, taken, step = duel("duel")[:4]
    account = first["you"]["house"]
    assert account["why_not"] is None and "ask_card" in first["you"]["legal"]
    assert len(offer["you"]["house"]["offer"]) == 2 and "move" not in offer["you"]["legal"]
    assert "take_card" in offer["you"]["legal"]
    assert offer["you"]["house"]["debt"] == account["debt"] + 1000
    assert len(taken["you"]["chaos_hand"]) == len(first["you"]["chaos_hand"]) + 1
    assert step["you"]["house"]["steps"] == 1  # a rook is worth 5 points, a step 4
    assert step["you"]["house"]["debt"] == account["debt"]
    assert first["clock"] is None and "boss_card" not in first
    assert len(duel("duel_three")[-1]["you"]["house"]["offer"]) == 3


def test_a_bosss_card_is_counted_down_and_comes() -> None:
    counted = [view["boss_card"] for view in duel("duel_lava")]
    assert {told["card"] for told in counted} == {"chess.lava"}
    assert [told["in_moves"] for told in counted[:3]] == [2, 2, 1]
    last = duel("duel_lava")[-1]
    assert [card["id"] for card in last["cards"]] == ["chess.lava"]
    assert last["boss_card"]["in_moves"] > 2  # and the next one is counted


def test_o_grao_mestre_takes_the_takeback_away() -> None:
    assert "takeback" in duel("duel_takeback")[-1]["you"]["legal"]
    assert "takeback" not in duel("duel_grandmaster")[-1]["you"]["legal"]
    assert duel("duel_grandmaster")[0]["boss_card"]["card"] == "chess.fog"


def test_a_fight_ends_won_and_lost() -> None:
    for name, winner in (("duel_won", 0), ("duel_lost", 1)):
        end = duel(name)[-1]
        assert end["result"]["winners"] == [winner]
        assert end["you"]["house"]["why_not"] == "turn"
