"""Every fight a solo run can ask for, played to the end by the real rules (F4 spec §6.3, §7).

Each stop kind of each act, each game and each boss, under every creditor and with every way of
asking the house for cards: the fight has a result and tells the run something it can take, no
rival's view shows my account with the house or anybody's secrets, and what I am shown is always
JSON the socket can send."""

from __future__ import annotations

import hashlib
import itertools
import json
from collections.abc import Iterator, Mapping
from dataclasses import replace
from typing import Any, get_args

import pytest

from app.engine.bots import chess as chess_bot
from app.engine.bots import chess_cards
from app.engine.bots import run as run_bots
from app.engine.bots.poker import ROTATION
from app.engine.bots.run import _RULES, Policy, play_fight, wants
from app.engine.house.terms import STEPS
from app.engine.run.bosses import BOSSES
from app.engine.run.creditors import CREDITORS
from app.engine.run.fight import ME, FightSpec, fight_spec
from app.engine.run.rules import RunRules
from app.engine.run.state import FightReport, RunAction, RunPhase, RunState, Stop
from tests.property.test_blackjack_properties import SECRET_KEYS
from tests.property.test_every_room_setting import (
    CHESS_SECRETS,
    POKER_SECRETS,
    TINY_CARDS,
    TINY_LEVELS,
    _keys,
)

POLICIES: tuple[Policy, ...] = get_args(Policy.__value__)
ACTS = (1, 2, 3)
HOUSE = frozenset({"debt", "purse", "can_swap", "house"})  # mine, and nobody else's to see
SECRETS: Mapping[str, frozenset[str]] = {
    "blackjack": SECRET_KEYS,
    "poker": POKER_SECRETS,
    "chess": CHESS_SECRETS,
}
RULES = RunRules()


class Watched:
    """A game's rules that look at every view they give."""

    def __init__(self, game: str, rules: Any, *, peeks: bool) -> None:
        self.game, self.rules, self.seen = game, rules, 0
        self.peeks = peeks

    def __getattr__(self, name: str) -> Any:
        return getattr(self.rules, name)

    def view(self, state: Any, seat: int | None) -> dict[str, Any]:
        view: dict[str, Any] = self.rules.view(state, seat)
        hidden = SECRETS[self.game]
        others = {key: value for key, value in view.items() if key != "you"}
        if self.peeks and seat not in (ME, None):  # her rule: one card of mine, never more
            others["seats"] = [dict(shown) for shown in view["seats"]]
            hole = others["seats"][ME].pop("hole", None)
            assert hole is None or sum(card is not None for card in hole) == 1
        assert not _keys(others) & (hidden | HOUSE)
        if seat == ME:
            assert not _keys(view["you"]["house"]) & hidden
        else:
            assert not (_keys(view["you"]) - {"house"}) & HOUSE
            assert view["you"].get("house") is None
        json.dumps(view)
        self.seen += 1
        return view


@pytest.fixture(autouse=True)
def quick_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chess_bot, "LEVELS", TINY_LEVELS)
    monkeypatch.setattr(chess_cards, "CARD_BUDGET", TINY_CARDS)


def _stops() -> Iterator[tuple[str, int, Stop, str | None]]:
    for act in ACTS:
        for kind in ("fight", "elite"):
            for game in ("blackjack", "poker", "chess"):
                for foe in range(len(ROTATION)) if game == "poker" else (0,):
                    stop = Stop("stop", 5, 0, kind, game, foe)  # type: ignore[arg-type]
                    yield f"{act}-{kind}-{game}-{foe}", act, stop, None
        for boss in (b for b in BOSSES.values() if b.act == act):
            yield f"{act}-{boss.id}", act, Stop("boss", 9, 0, "boss", boss.game), boss.id


STOPS = {name: (act, stop, boss) for name, act, stop, boss in _stops()}


def at(creditor: str, act: int, stop: Stop, boss: str | None, level: int) -> RunState:
    run = RULES.start(creditor, level, 0, bytes(16))
    bosses = run.bosses if boss is None else tuple(boss for _ in run.bosses)
    changes = {"act": act, "stops": (stop,), "path": (stop.id,), "bosses": bosses}
    return replace(run, phase=RunPhase.FIGHT, debt=6000, **changes)  # type: ignore[arg-type]


def honest(spec: FightSpec, told: FightReport, policy: Policy) -> None:
    terms = spec.config.duel.terms
    assert told.result in ("win", "draw", "lose")
    assert 0 <= told.debt <= terms.limit == told.limit
    assert 0 <= told.steps <= STEPS and 0 <= told.left <= terms.hold + terms.returns
    assert told.asked == 0 or policy != "never"


@pytest.mark.slow
@pytest.mark.parametrize("name", STOPS)
def test_every_fight_of_a_run_is_played_to_the_end(
    name: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    act, stop, boss = STOPS[name]
    for n, (creditor, policy) in enumerate(itertools.product(CREDITORS, POLICIES)):
        level = 10 * (n % 2)  # A0 and A10 in turns: every creditor and every policy meets both
        run = at(creditor, act, stop, boss, level)
        spec = fight_spec(run)
        watched = Watched(spec.game, _RULES[spec.game], peeks=boss == "fortune_teller")
        case = f"{name}|{creditor}|{policy}|{level}"
        seed = hashlib.sha256(case.encode()).digest()[:16]
        with monkeypatch.context() as patch:
            patch.setattr(run_bots, "_RULES", {spec.game: watched})
            told = play_fight(spec, seed, wants(policy, spec))
        assert watched.seen > 0, case
        honest(spec, told, policy)
        after = RULES.apply(run, RunAction("fight_over", report=told)).state
        again = boss is not None and told.result == "draw"  # a boss is played until it is decided
        assert (after.phase is RunPhase.FIGHT) is again, case
        if again:
            assert (after.steps, after.debt, after.attempt) == (told.steps, told.debt, 1), case
