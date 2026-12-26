"""The account of a finished fight (F4 spec §3.4, §6.4): line by line, in the order the desk writes
them. The lines always add up to the new debt and the new Fichas."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.run.deals import Gain, Term
from app.engine.run.fight import rest_of_the_ruler
from app.engine.run.signed import (
    Source,
    at_work,
    bought_loss,
    deals_on,
    from_the_house,
    gain,
    guarantor_of,
    limit_of,
    owe,
    promise,
    spent,
    waiting_for,
)
from app.engine.run.state import FightReport, RunPhase, RunState, Stop, StopKind

DEFEAT = (15_000, 20_000, 25_000)  # by act
PAYS: Mapping[StopKind, tuple[int, int]] = {"fight": (4000, 6000), "elite": (8000, 10_000)}
Line = dict[str, Any]


def line(kind: str, amount: int = 0, fichas: int = 0, **more: Any) -> Line:
    return {"kind": kind, **more, "amount": amount, "fichas": fichas}


def settle(run: RunState, stop: Stop, told: FightReport) -> RunState:
    """The run after this fight, with its account in ``settled``. The phase says what is next: the
    same boss again, his share, the end, or the map."""
    before = run
    run = replace(
        run,
        debt=told.debt,
        fichas=run.fichas if told.purse is None else told.purse,
        loyal=run.loyal if told.loyal is None else told.loyal,
    )
    paid = run.fichas
    ways = {"win": _win, "draw": _draw, "lose": _lose}
    run, lines = (_boss if stop.kind == "boss" else ways[told.result])(run, before, stop, told)
    account = {
        "stop": stop.id,
        "result": told.result,
        "asked": told.asked,
        "steps": told.steps,
        "debt": told.debt,
        "after": run.debt,
        "fichas": run.fichas - paid,
        "lines": lines,
    }
    return replace(run, settled=account)


# ------------------------------------------------------------------ a fight or an elite
def _win(
    run: RunState, before: RunState, stop: Stop, told: FightReport
) -> tuple[RunState, list[Line]]:
    debt, each, over = rest_of_the_ruler(before, stop, told)
    lines = [line("step", -paid, step=n) for n, paid in enumerate(each, told.steps + 1)]
    run = replace(run, debt=debt)
    took = [(who, _of_a_win(run, term, stop, told, over)) for who, term in _at_work(run)]
    run, more, lost = _move_debt(run, [(who, g.debt) for who, g in took])
    lines += more
    # what the deals pay reads the debt once it is settled, and all that was over
    low, high = PAYS[stop.kind]
    rng = Rng.from_state(run.streams["rewards"])
    pays = from_the_house(run, low + 100 * rng.randbelow((high - low) // 100 + 1))
    run = replace(run, streams={**run.streams, "rewards": rng.snapshot()})
    gave = [(who, _of_a_win(run, term, stop, told, over + lost)) for who, term in _at_work(run)]
    run, more = _pay(run, [({"kind": "house"}, Gain(fichas=pays)), *gave])
    due = (stop.kind == "elite") + sum(g.deals for _, g in gave)
    run = replace(run, deals_due=run.deals_due + due)
    return _after(run, [g for _, g in gave]), lines + more


def _draw(
    run: RunState, before: RunState, stop: Stop, told: FightReport
) -> tuple[RunState, list[Line]]:
    run, lines = _ended(run, stop, told)
    owed = run.debt
    run = owe(run, DEFEAT[run.act - 1] // 2)
    return _after(run, []), [*lines, line("draw", run.debt - owed)]


def _lose(
    run: RunState, before: RunState, stop: Stop, told: FightReport
) -> tuple[RunState, list[Line]]:
    run, lines = _ended(replace(run, lost=(*run.lost, stop.id)), stop, told)
    costs = defeat_costs(run, stop)
    lines += costs
    run = replace(run, debt=run.debt + sum(cost["amount"] for cost in costs))
    if run.debt > limit_of(run):
        run, end = _past_the_limit(run)
        lines.append(end)
        if run.phase is RunPhase.OVER:
            return run, lines
    gave = [(who, term.lost(run, stop, told)) for who, term in _at_work(run)]
    run, more = _pay(run, gave)
    run = replace(run, defeats_in_act=run.defeats_in_act + 1)
    return _after(run, [g for _, g in gave]), lines + more


def defeat_costs(run: RunState, stop: Stop) -> list[Line]:
    """What a defeat here adds: the act's own sum, and what each deal makes of it."""
    amount = DEFEAT[run.act - 1]
    costs = [line("defeat", amount)]
    for who, term in _at_work(run):
        costs.append(line(**who, amount=term.loss(run, stop, amount)))
    for deal in deals_on(run):
        costs.append(line("deal", bought_loss(deal), deal=deal.uid))
    return [cost for cost in costs if cost["amount"]]


def _past_the_limit(run: RunState) -> tuple[RunState, Line]:
    saviour = guarantor_of(run)
    if saviour is None:
        return replace(run, phase=RunPhase.OVER), line("collected")
    owed = run.debt
    run = _without_saviour(run)
    run = replace(run, debt=min(owed, limit_of(run)))
    return run, line("saved", run.debt - owed, benefit=saviour.benefit)


def _without_saviour(run: RunState) -> RunState:
    saviour = guarantor_of(run)
    return replace(run, deals=tuple(deal for deal in run.deals if deal != saviour))


# ------------------------------------------------------------------ the boss
def _boss(
    run: RunState, before: RunState, stop: Stop, told: FightReport
) -> tuple[RunState, list[Line]]:
    if told.result == "win":
        wiped = line("wiped", -run.debt)
        last = run.act == len(DEFEAT)
        phase = RunPhase.OVER if last else RunPhase.SHARE
        due = sum(term.won(run, stop, told, 0).deals for _, term in _promised(run))
        run = replace(run, debt=0, phase=phase, won=last, deals_due=run.deals_due + due)
        return spent(run, "fight"), [wiped]
    lines = []
    if told.result == "lose":
        saviour = guarantor_of(run)
        if saviour is None:
            return replace(run, phase=RunPhase.OVER), [line("collected")]
        run = _without_saviour(run)
        lines.append(line("saved", benefit=saviour.benefit))
    # the same boss again: the ruler and the cards asked for go on from where they were
    again = replace(run, attempt=run.attempt + 1, asked=told.asked, steps=told.steps)
    return replace(again, phase=RunPhase.FIGHT), lines


# ------------------------------------------------------------------ whose lines they are
def _at_work(run: RunState) -> list[tuple[Source, Term]]:
    """Every term of the run, and what was promised for this fight."""
    return [*at_work(run), *_promised(run)]


def _promised(run: RunState) -> list[tuple[Source, Term]]:
    return [({"kind": "promise", "promise": t.id}, t) for t in waiting_for(run, "fight")]


def _of_a_win(run: RunState, term: Term, stop: Stop, told: FightReport, over: int) -> Gain:
    won, ended = term.won(run, stop, told, over), term.ended(run, stop, told)
    return Gain(
        won.debt + ended.debt,
        won.fichas + ended.fichas,
        (*won.waits, *ended.waits),
        won.deals + ended.deals,
    )


def _ended(run: RunState, stop: Stop, told: FightReport) -> tuple[RunState, list[Line]]:
    """What a fight leaves whatever its result."""
    gave = [(who, term.ended(run, stop, told)) for who, term in _at_work(run)]
    run, lines, _ = _move_debt(run, [(who, g.debt) for who, g in gave])
    run, more = _pay(run, gave)
    return run, lines + more


def _move_debt(
    run: RunState, moves: Sequence[tuple[Source, int]]
) -> tuple[RunState, list[Line], int]:
    """What the deals add, up to the limit, then what they take, down to zero: the order they were
    signed in changes nothing. The last number is what was left to take once nothing was owed."""
    lines, over = [], 0
    for who, amount in sorted(moves, key=lambda move: move[1] < 0):
        if amount == 0:
            continue
        owed = run.debt
        run = owe(run, amount)
        if amount < 0:
            over += -amount - (owed - run.debt)
        lines.append(line(**who, amount=run.debt - owed))
    return run, lines, over


def _pay(run: RunState, gave: Sequence[tuple[Source, Gain]]) -> tuple[RunState, list[Line]]:
    """The Fichas, a line for each, never under zero: what cannot be paid is let go."""
    lines = []
    for who, g in sorted(gave, key=lambda pair: pair[1].fichas < 0):
        if g.fichas:
            had = run.fichas
            run = gain(run, Gain(fichas=g.fichas))
            lines.append(line(**who, fichas=run.fichas - had))
    return run, lines


def _after(run: RunState, gave: Sequence[Gain]) -> RunState:
    """The fight is over: what was promised for it is spent, and what it promises waits."""
    run = promise(spent(run, "fight"), *(waiting for g in gave for waiting in g.waits))
    return replace(run, phase=RunPhase.MAP)
