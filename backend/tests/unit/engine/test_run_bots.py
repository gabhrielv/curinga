"""The bots that play whole runs to set its numbers (F4 spec §11). They decide from views."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace
from typing import Any, get_args

import pytest

from app.engine.bots import poker
from app.engine.bots.run import (
    Policy,
    asks,
    decide_run,
    play_fight,
    play_run,
    player_bet,
    ruler_worth,
    take,
    wants,
    way_to_pay,
)
from app.engine.catalog import CATALOG
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity, upgraded
from app.engine.run.creditors import CREDITORS
from app.engine.run.difficulty import ACTS
from app.engine.run.fight import FightSpec, fight_spec
from app.engine.run.rules import RunRules
from app.engine.run.state import Deal, FightReport, RunAction, RunPhase, RunState
from tests.unit.engine.run_helpers import LOSS, RULES, SEED, enter, fought, on_the_way, report

POLICIES: tuple[Policy, ...] = get_args(Policy.__value__)


def account(**changes: Any) -> dict[str, Any]:
    fields = {"debt": 0, "limit": 50_000, "price": 1000, "asked": 0, "steps": 0, "hold": 3}
    return {**fields, "why_not": None, "pay": ["debt"], "offer": [], "can_swap": False, **changes}


def test_never_asks_for_nothing_and_not_even_for_a_free_card() -> None:
    assert not asks(account(), "never", act=1, boss=False, pays=10_000)
    assert not asks(account(price=0), "never", act=1, boss=True, pays=10_000)


def test_careful_asks_only_for_what_a_win_pays() -> None:
    def careful(pays: int, *, act: int = 1, boss: bool = False, **changes: Any) -> bool:
        return asks(account(**changes), "careful", act=act, boss=boss, pays=pays)

    assert careful(4000, price=4000) and not careful(3900, price=4000)
    assert careful(0, price=0)  # a free one is always worth it
    assert careful(0, price=9000, boss=True, debt=41_000)  # at a boss, up to the limit
    # one defeat must still leave me alive...
    assert careful(10_000, price=1000, debt=50_000 - LOSS - 1000)
    assert not careful(10_000, price=1000, debt=50_000 - LOSS - 500)
    # ...unless it would not anyway: then everything there is goes into this fight
    assert careful(0, price=9000, debt=50_500 - LOSS)
    assert not careful(10_000, price=1000, debt=50_000 - ACTS[2].defeat, act=3)


def test_a_thrifty_player_keeps_the_asking_for_the_bosses() -> None:
    def thrifty(*, boss: bool, **changes: Any) -> bool:
        return asks(account(**changes), "thrifty", act=1, boss=boss, pays=10_000)

    assert thrifty(boss=True, price=9000, debt=41_000)
    assert not thrifty(boss=False, price=1000)
    assert not thrifty(boss=False, price=1000, debt=50_500 - LOSS)  # nor when a defeat ends it
    assert thrifty(boss=False, price=0)


def test_a_card_goes_to_the_debt_while_a_defeat_would_not_kill_me() -> None:
    """A win takes debt off, not Fichas back, and Fichas buy deals: they pay only what the debt
    cannot take safely."""

    def pays(debt: int, *, boss: bool = False, ways: tuple[str, ...] = ("debt", "fichas")) -> str:
        return way_to_pay(account(debt=debt, pay=list(ways)), act=1, boss=boss)

    safe = 50_000 - LOSS - 1000
    assert pays(safe) == "debt" and pays(safe + 100) == "fichas"
    assert pays(48_000, boss=True) == "debt"  # losing there ends the run whatever I owe
    assert pays(50_000, boss=True, ways=("fichas",)) == "fichas"
    assert pays(safe + 100, ways=("debt",)) == "debt"
    deep = account(debt=safe + 100, pay=["debt", "fichas"])
    assert asks(deep, "careful", act=1, boss=False, pays=10_000)


def test_always_asks_whenever_it_may() -> None:
    assert asks(account(price=9000, debt=41_000), "always", act=1, boss=False, pays=0)
    for policy in POLICIES:
        assert not asks(account(why_not="full"), policy, act=1, boss=True, pays=10_000)


def test_the_ruler_worth_is_what_a_whole_win_pays() -> None:
    def worth(*benefits: str) -> int:
        run = enter(on_the_way("poker", benefits=benefits))
        return ruler_worth(fight_spec(run).config.duel.terms)

    assert worth() == 10_000
    assert worth("halfway") != 10_000


def test_it_takes_a_card_it_can_play_and_the_rarer_of_two() -> None:
    def offered(*cards: tuple[str, bool]) -> dict[str, Any]:
        offer = [{"card_id": card, "playable": playable} for card, playable in cards]
        return {"you": {"house": account(offer=offer)}}

    cards = {card.rarity: card.id for card in CATALOG.for_game("blackjack")}
    low, high = cards[Rarity.COMMON], cards[Rarity.RARE]
    assert take(offered((low, True), (high, True))) == 1
    assert take(offered((low, True), (high, False))) == 0
    assert take(offered((low, True), (upgraded(low), True))) == 1


@pytest.mark.parametrize(
    ("mine", "his", "his_bet", "round_no", "bet"),
    [
        (1000, 1000, 50, 1, 250),  # level: enough to get ahead
        (1300, 1000, 50, 5, 50),  # far enough ahead: the least that matters
        (1000, 1300, 50, 9, 280),  # behind near the end: what covers the gap
        (1000, 1100, 60, 10, 170),  # the last round, behind: past him even if he wins
        (1200, 1000, 50, 10, 10),  # ahead: enough to stay there, and he cannot reach it
        (1100, 1000, 300, 10, 210),
        (90, 2000, 50, 10, 90),  # all I have
    ],
)
def test_the_bet_answers_the_rivals(
    mine: int, his: int, his_bet: int, round_no: int, bet: int
) -> None:
    view = {
        "seats": [
            {"seat": 0, "chips": mine, "bet": None},
            {"seat": 1, "chips": his, "bet": his_bet},
        ],
        "round": round_no,
        "total_rounds": 10,
        "you": {"seat": 0, "bet_limits": {"min": 10, "max": mine}},
    }
    assert player_bet(view) == bet


# ------------------------------------------------------------------ the run
def coin(run: RunState, spec: FightSpec, seed: bytes) -> FightReport:
    """A fight that is won six times in ten."""
    rng, terms = Rng.from_seed(seed, "coin"), spec.config.duel.terms
    result = "win" if rng.randbelow(10) < 6 else "lose"
    return report(result, debt=terms.debt, limit=terms.limit, steps=max(terms.steps, 3))


class Counted(RunRules):
    """The rules themselves refuse a decision outside the list: this only counts them."""

    def __init__(self) -> None:
        self.kinds: Counter[str] = Counter()

    def apply(self, run: RunState, action: RunAction) -> Any:
        self.kinds[action.kind] += 1
        return super().apply(run, action)


def test_a_bot_never_sends_an_illegal_action() -> None:
    rules = Counted()
    ends = Counter()
    for n in range(200):
        level = n % 13
        start = rules.start(
            list(CREDITORS)[n % 4], min(level, 10), max(0, level - 10), n.to_bytes(16, "big")
        )
        end = play_run(rules, start, n.to_bytes(16, "big"), coin)
        assert end.phase is RunPhase.OVER
        ends[end.won] += 1
    assert ends[True] > 10 and ends[False] > 10
    assert set(rules.kinds) >= {"bless", "go", "benefit", "price", "sign", "buy", "strip", "pay"}
    assert set(rules.kinds) >= {"soothe", "style", "share", "choose", "leave"}


def test_the_same_seed_plays_the_same_run() -> None:
    seed = bytes(range(16))
    ends = [play_run(RULES, RULES.start("casa", 0, 0, seed), seed, coin) for _ in range(2)]
    assert ends[0] == ends[1]


def test_a_run_may_start_with_a_deal() -> None:
    def lost(run: RunState, spec: FightSpec, seed: bytes) -> FightReport:
        return report("lose", debt=spec.config.duel.terms.debt)

    seed = bytes(range(16))
    start = replace(RULES.start("casa", 0, 0, seed), deals=(Deal(1, "fresh_start"),), next_uid=2)
    assert play_run(RULES, start, seed, lost).replays_used == 1
    assert play_run(RULES, replace(start, deals=()), seed, lost).replays_used == 0


def decision(run: RunState) -> RunAction:
    return decide_run(RULES.view(run))


def test_it_pays_the_debt_before_shopping_only_when_it_is_deep() -> None:
    def shop(debt: int) -> RunState:
        return enter(on_the_way("shop", debt=debt, fichas=30_000))

    assert decision(shop(35_000)).kind == "pay"
    assert decision(shop(5000)).kind == "buy"
    broke = enter(on_the_way("shop", debt=5000, fichas=2000))
    assert decision(broke) == RunAction("pay", amount=2000)
    assert decision(enter(on_the_way("shop", debt=0, fichas=900))).kind == "leave"


def test_at_the_shop_it_pays_whole_and_takes_a_price_on_only_for_what_it_cannot() -> None:
    def signed(fichas: int) -> tuple[int, bool]:
        run = enter(on_the_way("shop", debt=0, fichas=fichas))
        while (choice := decision(run)).kind != "sign":
            assert choice.kind in ("buy", "price")
            run = RULES.apply(run, choice).state
        assert run.paper is not None
        after = RULES.apply(run, choice).state
        return fichas - after.fichas, run.paper["price"] is not None

    whole, asked = signed(30_000)
    assert whole >= 8000 and not asked
    assert signed(whole) == (whole, False)
    assert signed(whole - 1) == (whole - 5000, True)


def test_it_rests_what_it_owes_and_plays_a_lost_fight_again() -> None:
    assert decision(enter(on_the_way("rest", debt=20_000))).kind == "soothe"
    lost = fought(enter(on_the_way("poker", benefits=("fresh_start",))), "lose")
    assert lost.phase is RunPhase.LOST_FIGHT and decision(lost).kind == "again"


def test_it_leaves_an_event_that_costs_more_than_it_gives() -> None:
    def met(event: str, **changes: Any) -> RunAction:
        run = on_the_way("event", **{"fichas": 20_000, "debt": 20_000, **changes})
        first, *rest = run.stops
        return decision(enter(replace(run, stops=(replace(first, event=event), *rest))))

    assert met("loan").index == 1 and met("safe").index == 0
    assert met("accountant").index == 0 and met("accountant", debt=2000).index == 1


# ------------------------------------------------------------------ the fight
@pytest.mark.parametrize("policy", POLICIES)
@pytest.mark.parametrize("game", ["blackjack", "poker"])
def test_a_fight_is_played_to_its_report(game: str, policy: Policy) -> None:
    spec = fight_spec(enter(on_the_way(game, debt=5000)))
    seen = [play_fight(spec, n.to_bytes(16, "big"), wants(policy, spec)) for n in range(6)]
    assert {told.result for told in seen} <= {"win", "draw", "lose"}
    asked = [told.asked for told in seen]
    assert (max(asked) == 0) is (policy in ("never", "thrifty"))
    if policy == "careful":
        assert max(asked) <= 4  # 1 + 2 + 3 + 4 thousand is all a win pays
    again = play_fight(spec, (0).to_bytes(16, "big"), wants(policy, spec))
    assert again == seen[0]


def test_the_other_seats_may_think_in_another_way() -> None:
    """As the server does, with Stockfish at chess: only for them, never for me."""
    spec = fight_spec(enter(on_the_way("elite poker")))
    asked: list[tuple[str, int, str | None, str]] = []

    def theirs(game: str, view: Any, style: str | None, seed: bytes, stream: str) -> Any:
        asked.append((game, view["you"]["seat"], style, stream))
        return poker.decide(view, style, Rng.from_seed(seed, stream))

    same = play_fight(spec, SEED, wants("never", spec), theirs)
    assert same == play_fight(spec, SEED, wants("never", spec))
    assert {(game, seat, style) for game, seat, style, _ in asked} == {
        ("poker", 1, "rock"),
        ("poker", 2, "maniac"),
    }
    assert len({stream for *_, stream in asked}) == len(asked)
