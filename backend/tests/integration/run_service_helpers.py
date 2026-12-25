"""Builders for the solo run's service tests (F4 plan, Tasks 12 to 14). A chess fight ends in one
action (the other side forfeits, or I resign), so a run goes on without playing a whole match."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from sqlalchemy import select, update

from app.db.models import Match, Run, RunLog
from app.engine.chess.state import Action as ChessAction
from app.engine.run.rules import RunRules
from app.engine.run.state import RunAction, RunPhase, RunState, to_json
from app.services.runs import RunHost, RunService

RULES = RunRules()


def seed_with(game: str, *, creditor: str = "casa") -> bytes:
    """A run whose first floor has a fight of this game."""
    for n in range(500):
        seed = n.to_bytes(16, "big")
        run = RULES.start(creditor, 0, 0, seed)
        if any(stop.floor == 1 and stop.game == game for stop in run.stops):
            return seed
    raise AssertionError(f"no first floor with {game}")


async def do(runs: RunService, host: RunHost, kind: str, **fields: Any) -> None:
    await runs.act(host, {"kind": kind, **fields}, host.version)


async def to_the_first_fight(runs: RunService, host: RunHost, game: str = "chess") -> None:
    """Blessed with Fichas, and on to a first-floor fight of this game."""
    await do(runs, host, "bless", index=1)
    stop = next(s for s in host.state.stops if s.floor == 1 and s.game == game)
    await do(runs, host, "go", stop=stop.id)
    assert host.state.phase is RunPhase.FIGHT and host.running_match() is not None


async def end_chess(runs: RunService, host: RunHost, *, win: bool = True) -> None:
    async with host.lock:
        match = host.running_match()
        assert match is not None and match.adapter.game_id == "chess"
        loser = 1 if win else 0
        await runs.matches.apply(host, ChessAction("forfeit", loser), actor="system")


async def place(app: FastAPI, host: RunHost, state: RunState) -> None:
    """The run as if it had got here (its log no longer tells how)."""
    async with app.state.db.session() as session:
        await session.execute(update(Run).where(Run.id == host.run_id).values(state=to_json(state)))
        await session.commit()
    host.state = state


async def stored(app: FastAPI, host: RunHost) -> tuple[Run, list[RunLog], list[Match]]:
    async with app.state.db.session() as session:
        row = (await session.execute(select(Run).where(Run.id == host.run_id))).scalar_one()
        log = select(RunLog).where(RunLog.run_id == host.run_id).order_by(RunLog.seq)
        fights = select(Match).where(Match.run_id == host.run_id).order_by(Match.started_at)
        return (
            row,
            list((await session.execute(log)).scalars()),
            list((await session.execute(fights)).scalars()),
        )


def first_choice(run: RunState) -> RunAction:
    """A decision that always goes on: decline what is offered, leave, take the first way."""
    legal = RULES.legal_actions(run)
    for kind in ("decline", "leave", "go", "bless", "accept", "share", "choose"):
        for action in legal:
            if action.kind == kind:
                return action
    raise AssertionError(f"nothing to do in {run.phase}: {legal}")
