"""Whole runs of random decisions and random fights (F4 spec §11)."""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

from app.engine.core.rng import Rng
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.fight import fight_spec
from app.engine.run.rules import RunRules
from app.engine.run.signed import limit_of
from app.engine.run.state import (
    Deal,
    FightReport,
    RunAction,
    RunPhase,
    RunState,
    from_json,
    to_json,
)
from tests.unit.engine.run_helpers import enter, on_the_way

SEEDS = 400
RULES = RunRules()


def a_fight(run: RunState, rng: Rng) -> FightReport:
    """An end the account could have reached: some cards asked for, some steps done."""
    terms = fight_spec(run).config.duel.terms
    asked = rng.randbelow(6)
    steps = max(terms.steps, rng.randbelow(11))
    room = max(0, terms.limit - terms.debt)
    debt = max(0, terms.debt + min(room, asked * 1500) - 1000 * steps)
    result = ("win", "win", "win", "win", "draw", "lose")[rng.randbelow(6)]
    purse = None if terms.purse is None else rng.randbelow(terms.purse + 1)
    return FightReport(
        result,  # type: ignore[arg-type]
        debt=debt,
        limit=terms.limit,
        asked=terms.asked + asked,
        steps=steps,
        left=rng.randbelow(4),
        purse=purse,
        loyal=None if terms.loyal is None else rng.randbelow(7),
    )


def begun(n: int) -> RunState:
    """Each creditor with every level of the ladder: A0 to A10, then the Infinito to 12. One in
    five already has the deal that plays a fight again, too rare to count on."""
    level = n % 23
    creditor = list(CREDITORS)[n % 4]
    run = RULES.start(creditor, min(level, 10), max(0, level - 10), n.to_bytes(16, "big"))
    if n % 5:
        return run
    return replace(run, deals=(Deal(run.next_uid, "fresh_start"),), next_uid=run.next_uid + 1)


def played(n: int) -> list[tuple[RunAction, RunState]]:
    """Every decision of a run and the state each one left."""
    rng, run = Rng.from_seed(n.to_bytes(16, "big"), "test"), begun(n)
    history = []
    for _ in range(600):
        if run.phase is RunPhase.OVER:
            return history
        if run.phase is RunPhase.FIGHT:
            action = RunAction("fight_over", report=a_fight(run, rng))
        else:
            legal = RULES.legal_actions(run)
            assert legal, run.phase
            by_kind = sorted({a.kind for a in legal})  # paying in fifty ways is one decision
            kind = by_kind[rng.randbelow(len(by_kind))]
            if kind == "break" and rng.randbelow(4):
                continue
            some = [a for a in legal if a.kind == kind]
            action = some[rng.randbelow(len(some))]
        run = RULES.apply(run, action).state
        history.append((action, run))
    raise AssertionError("a run with no end")


@pytest.fixture(scope="module")
def runs() -> list[list[tuple[RunAction, RunState]]]:
    return [played(n) for n in range(SEEDS)]


def test_every_run_ends_and_no_state_is_without_an_action(
    runs: list[list[tuple[RunAction, RunState]]],
) -> None:
    ends = [history[-1][1] for history in runs]
    assert all(end.phase is RunPhase.OVER and not RULES.legal_actions(end) for end in ends)
    assert any(end.won for end in ends) and any(not end.won for end in ends)
    assert {end.act for end in ends} == {1, 2, 3}
    met = {state.phase for history in runs for _, state in history}
    assert met >= set(RunPhase) - {RunPhase.BLESSING}


def _the_inspector_took_a_deal(before: RunState, action: RunAction, after: RunState) -> bool:
    """The one other way above the limit: the deal that held it up is gone."""
    return (
        action.kind == "choose"
        and len(after.deals) < len(before.deals)
        and after.debt == before.debt
        and limit_of(after) < limit_of(before)
    )


def test_debt_is_never_negative_and_only_a_defeat_passes_the_limit(
    runs: list[list[tuple[RunAction, RunState]]],
) -> None:
    for n, history in enumerate(runs):
        before = begun(n)
        for action, state in history:
            assert state.debt >= 0 and state.fichas >= 0
            if state.debt > limit_of(state):
                lost = action.kind in ("fight_over", "accept") and state.phase is RunPhase.OVER
                already = before.debt > limit_of(before) and state.debt <= before.debt
                assert lost or already or _the_inspector_took_a_deal(before, action, state)
            before = state
            taken = [d for d in state.deals if d.style != "aside"]
            slots = CREDITORS[state.creditor].slots
            assert slots is None or len(taken) <= slots
            assert len({d.benefit for d in state.deals}) == len(state.deals)


def test_same_seed_and_actions_same_state(
    runs: list[list[tuple[RunAction, RunState]]],
) -> None:
    for n in range(0, SEEDS, 8):
        run = begun(n)
        for action, state in runs[n]:
            run = RULES.apply(run, action).state
            assert run == state


def test_the_state_goes_to_json_and_back_anywhere_in_a_run(
    runs: list[list[tuple[RunAction, RunState]]],
) -> None:
    for history in runs[::10]:
        for _, state in history:
            assert from_json(json.loads(json.dumps(to_json(state)))) == state
            json.dumps(RULES.view(state))


def test_the_deals_order_never_changes_a_settlement() -> None:
    """Five random deals, each with a price and some with a style, in any order."""
    for n in range(600):
        rng = Rng.from_seed(n.to_bytes(16, "big"), "test")
        benefits, prices = rng.shuffled(list(BENEFITS)), rng.shuffled(list(PRICES))
        styles = [None, "cash", "aside", "guarantor" if n % 2 else None, None]
        deals = tuple(
            Deal(uid, benefits[uid], prices[uid], styles[uid], bought=bool(rng.randbelow(2)))
            for uid in range(5)
        )
        what = ("poker", "elite chess", "blackjack")[n % 3]
        run = on_the_way(what, debt=100 * rng.randbelow(500), fichas=100 * rng.randbelow(90))
        run = replace(enter(run), deals=deals, next_uid=5, replays_used=1)
        action = RunAction("fight_over", report=a_fight(run, rng))
        ends = set()
        for order in (deals, deals[::-1], tuple(rng.shuffled(deals))):
            after = RULES.apply(replace(run, deals=order), action).state
            told = after.settled["lines"]
            assert action.report is not None
            assert action.report.debt + sum(line["amount"] for line in told) == after.debt
            ends.add((after.debt, after.fichas, after.phase, frozenset(after.waiting)))
        assert len(ends) == 1, deals
