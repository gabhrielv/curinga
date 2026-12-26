"""Which match each stop is, and what the run hears when it ends (F4 spec §6.3, §7, §10.2)."""

from __future__ import annotations

import hashlib
from dataclasses import replace
from typing import Any

import pytest

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import EventsMode
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import BossCard
from app.engine.core.types import Outcome
from app.engine.house import PriceRule
from app.engine.poker.rules import PokerRules
from app.engine.run.bosses import BOSSES
from app.engine.run.fight import FightSpec, fight_seed, fight_spec, report
from app.engine.run.state import RunState
from tests.unit.engine.run_helpers import SEED, enter, fought, on_the_way

GAMES: dict[str, Any] = {"blackjack": BlackjackRules, "poker": PokerRules, "chess": ChessRules}


def at(what: str, **changes: Any) -> FightSpec:
    return fight_spec(enter(on_the_way(what, **changes)))


def at_boss(boss: str, **changes: Any) -> FightSpec:
    return fight_spec(enter(boss_run(boss, **changes)))


def boss_run(boss: str, **changes: Any) -> RunState:
    act = BOSSES[boss].act
    bosses = tuple(boss if n == act else "" for n in (1, 2, 3))
    return on_the_way(act=act, bosses=bosses, **changes)


def foes(spec: FightSpec) -> list[str]:
    return [foe.style for foe in spec.foes]


def test_specs_by_act() -> None:
    for act, rival, level in (
        (1, "cautious", "beginner"),
        (2, "watchful", "casual"),
        (3, "sharp", "club"),
    ):
        twentyone, poker, chess = (at(game, act=act) for game in ("blackjack", "poker", "chess"))
        assert foes(twentyone) == [rival] and foes(chess) == [level]
        assert foes(poker) == ["rock"]
        for spec in (twentyone, poker, chess):
            duel = spec.config.duel
            assert (duel.seat, duel.foe_cards, duel.foe_upgraded) == (0, act - 1, 0)
            assert not duel.foe_deals and spec.config.events_mode is EventsMode.RANDOM
            assert duel.terms.base == (1000, 1500, 2000)[act - 1]
            assert (spec.act, spec.floor, spec.attempt) == (act, 1, 0)
        assert (twentyone.config.seats, twentyone.config.total_rounds) == (2, 10)
        assert twentyone.config.starting_chips == poker.config.starting_chips == 1000
        assert (poker.config.seats, poker.config.hand_limit, poker.config.hands_per_level) == (
            2,
            0,
            10,
        )
        assert chess.config.clock_ms == 0 and chess.config.takeback_seats == (0,)
        assert chess.config.white is None  # drawn from the fight's own seed


def test_the_poker_foe_is_the_one_on_the_map() -> None:
    run = on_the_way("poker")
    for foe, style in enumerate(("rock", "maniac", "fisher")):
        stops = tuple(replace(stop, foe=foe) for stop in run.stops)
        assert foes(fight_spec(enter(replace(run, stops=stops)))) == [style]


def test_an_elite_has_two_rivals_or_a_level_more() -> None:
    for act, rival, level in (
        (1, "cautious", "casual"),
        (2, "watchful", "club"),
        (3, "sharp", "strong"),
    ):
        twentyone, poker, chess = (
            at(f"elite {g}", act=act) for g in ("blackjack", "poker", "chess")
        )
        assert foes(twentyone) == [rival] * 2 and twentyone.config.seats == 3
        assert foes(poker) == ["rock", "maniac"] and poker.config.seats == 3
        assert foes(chess) == [level] and chess.config.seats == 2
        assert len({foe.name for foe in twentyone.foes}) == 2
        assert twentyone.config.duel.foe_cards == poker.config.duel.foe_cards == act
        assert (chess.config.duel.foe_cards, chess.config.duel.foe_upgraded) == (act, 0)


def test_the_chess_bosses_play_like_anyone_with_a_rule_of_their_own() -> None:
    """Their rule and the cards they get all through the fight are what makes them bosses."""
    levels = {"gravedigger": "casual", "ice_queen": "casual", "grandmaster": "casual"}
    assert set(levels) == {boss for boss in BOSSES if BOSSES[boss].game == "chess"}
    for boss, level in levels.items():
        assert foes(at_boss(boss)) == [level]
        # as with every fight, what the Ascensão and the Infinito make harder is a level up
        assert foes(at_boss(boss, ascension=2)) == ["casual"]
        assert foes(at_boss(boss, ascension=2, complications=("harder",))) == ["club"]


def test_the_spec_is_a_pure_function_of_the_state() -> None:
    run = enter(on_the_way("poker", benefits=("couvert", "tight_rope"), debt=12_000))
    assert fight_spec(run) == fight_spec(run)
    terms = fight_spec(run).config.duel.terms
    assert (terms.debt, terms.limit, terms.gifts, terms.upgraded_over) == (12_000, 50_000, 1, 50)
    with pytest.raises(ValueError):
        fight_spec(on_the_way("poker"))


def test_the_creditor_and_the_promises_change_the_terms() -> None:
    dear = at("poker", creditor="agiota").config.duel.terms
    assert dear.prices == (PriceRule(percent=150),)
    free = at("poker", waiting=("two_free", "dear_shop")).config.duel.terms
    assert free.prices == (PriceRule(last=2, percent=0),)


BOSS_OPTIONS: dict[str, dict[str, Any]] = {
    "iron_dealer": {"min_bet": 50, "min_bet_doubles_every": 3, "seat_chips": (1000, 500)},
    "fortune_teller": {"peek_every": 3, "gift_on_ask": False, "seat_chips": (1000, 500)},
    "gravedigger": {"boss_card": BossCard("chess.lava", 12, "king"), "takeback_seats": (0,)},
    "landlady": {"dealer_offset": 3, "min_bet": 10, "seat_chips": (1000, 800)},
    "baron": {"gift_on_ask": True, "peek_every": 0, "seat_chips": (1000, 300)},
    "ice_queen": {"boss_card": BossCard("chess.ice", 14, "best"), "takeback_seats": (0,)},
    "illusionist": {"limit_moves_every": 2, "seat_chips": (1000, 600)},
    "magnate": {"seat_chips": (1000, 600), "hands_per_level": 5},
    "grandmaster": {"boss_card": BossCard("chess.fog", 10), "takeback_seats": ()},
}


def test_boss_options() -> None:
    assert set(BOSS_OPTIONS) == set(BOSSES)
    assert [sum(b.act == act for b in BOSSES.values()) for act in (1, 2, 3)] == [3, 3, 3]
    for act in (1, 2, 3):
        assert {b.game for b in BOSSES.values() if b.act == act} == set(GAMES)
    for boss, options in BOSS_OPTIONS.items():
        spec = at_boss(boss)
        assert spec.game == BOSSES[boss].game and [foe.name for foe in spec.foes] == [boss]
        assert {name: getattr(spec.config, name) for name in options} == options, boss
        duel = spec.config.duel
        assert (duel.foe_cards, duel.foe_upgraded) == (2, 0)
        assert duel.foe_deals == (
            boss not in ("gravedigger", "ice_queen")
        )  # their own card is enough


@pytest.mark.parametrize("what", ["blackjack", "poker", "chess", *BOSSES])
def test_every_fight_begins_and_waits_for_someone(what: str) -> None:
    for act in (1, 2, 3):
        run = boss_run(what) if what in BOSSES else on_the_way(f"elite {what}", act=act)
        spec = fight_spec(enter(run))
        rules = GAMES[spec.game]()
        state = rules.setup(spec.config, fight_seed(SEED, spec.act, spec.floor, spec.attempt))
        assert rules.pending_seats(state)


def test_a_boss_played_again_goes_on_from_where_it_was() -> None:
    run = enter(boss_run("baron", benefits=("head_start",)))
    first = fight_spec(run).config.duel.terms
    assert (first.asked, first.steps, first.free_steps) == (0, 0, 1)
    again = fight_spec(fought(run, "draw", debt=8000, asked=3, steps=4))
    terms = again.config.duel.terms
    assert (terms.debt, terms.asked, terms.steps, again.attempt) == (8000, 3, 4, 1)
    assert terms.free_steps == 0  # the step given at the start is given once


def test_each_fight_has_a_seed_of_its_own() -> None:
    expected = hashlib.sha256(SEED + b"fight" + bytes([2]) + bytes([7]) + bytes([0, 1])).digest()
    assert fight_seed(SEED, 2, 7, 1) == expected[:16]
    seeds = {fight_seed(SEED, a, f, t) for a in (1, 2, 3) for f in range(1, 10) for t in range(3)}
    assert len(seeds) == 81


# ------------------------------------------------------------------ what the run hears
def begun(what: str, **changes: Any) -> tuple[FightSpec, Any]:
    spec = at(what, **changes)
    return spec, GAMES[spec.game]().setup(spec.config, SEED)


@pytest.mark.parametrize("game", list(GAMES))
def test_the_report_reads_the_account(game: str) -> None:
    spec, state = begun(game, debt=9000, benefits=("couvert", "cash_desk", "loyal_client"), loyal=2)
    house = replace(state.house, debt=7000, asked=2, steps=3, purse=400, loyal=4)
    state = replace(state, house=house)
    for winners, result in (((0,), "win"), ((1,), "lose"), ((0, 1), "draw")):
        told = report(spec, state, Outcome(winners, {}))
        assert (told.result, told.debt, told.limit) == (result, 7000, 50_000)
        assert (told.asked, told.steps, told.purse, told.loyal) == (2, 3, 400, 4)
        # the card of the Couvert was never played, nor the two a chess match opens with
        assert told.left == (3 if game == "chess" else 1)


def test_a_fight_without_a_purse_says_so() -> None:
    spec, state = begun("poker")
    told = report(spec, state, Outcome((1,), {}))
    assert told.purse is None and told.loyal is None and told.left == 0


def test_every_boss_has_a_deal_free_room_to_ask() -> None:
    """What I owe is what I may still ask for: at zero, nine cards fit in act 1 (spec §3.4)."""
    terms = at_boss("iron_dealer").config.duel.terms
    asked = [n * terms.base for n in range(1, 20)]
    fits = [n for n in range(1, 20) if sum(asked[:n]) <= terms.limit]
    assert max(fits) == 9
