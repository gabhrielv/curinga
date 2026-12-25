"""Verification of a finished solo run (F4 spec §10.3): the seed against its public commit, every
decision against the run's rules, and every fight it was made of against its game's."""

from __future__ import annotations

import json
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.db.models import Match, MatchAction, Run, RunLog
from app.db.repositories import rooms as repo
from app.db.repositories import runs as runs_repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.engine.core.types import EngineError
from app.engine.run.fight import fight_seed, fight_spec, report
from app.engine.run.state import FightReport, RunPhase, RunState, action_from_json, to_json
from app.engine.version import RULES_VERSION, RUN_VERSION
from app.services.games import adapter_for
from app.services.runs import RULES, result_of
from app.services.verification import WrongError, played

NO_RUN = "run não encontrada"


@dataclass(frozen=True)
class Stretch:
    """The steps of a run played under one version of its rules, and whether they were checked."""

    version: int
    first: int
    last: int
    checked: bool


@dataclass(frozen=True)
class RunVerification:
    ok: bool
    message: str
    stretches: tuple[Stretch, ...] = ()


async def verify_run(db: Database, run_id: uuid.UUID) -> RunVerification:
    """From the seed (or from the last update, whose rules are the only ones here) to the end:
    every decision, every fight and what each one told the run."""
    async with db.session() as session:
        run = await runs_repo.get_run(session, run_id)
        if run is None:
            return RunVerification(False, NO_RUN)
        if run.status == "active":
            return RunVerification(False, "a run ainda não terminou")
        if run.run_version != RUN_VERSION:
            return RunVerification(False, "verificação indisponível: regras antigas")
        log = await runs_repo.steps(session, run_id)
        fights = await runs_repo.fights(session, run_id)
        moves = {fight_id: await repo.actions(session, fight_id) for fight_id in fights}
    try:
        return _checked(run, log, fights, moves)
    except WrongError as wrong:
        return RunVerification(False, str(wrong))


def _checked(
    run: Run,
    log: Sequence[RunLog],
    fights: Mapping[uuid.UUID, Match],
    moves: Mapping[uuid.UUID, Sequence[MatchAction]],
) -> RunVerification:
    if not verify_commit(run.seed, str(run.id), run.commit):
        raise WrongError("a seed não confere com o commit")
    if [step.seq for step in log] != list(range(1, run.version + 1)):
        raise WrongError("falta um passo no registro da run")
    stretches = _stretches(run, log)
    start = stretches[-1].first
    updated = log[start - 1].action.get("kind") == "update"  # or the run began under these rules
    if updated:
        state = RULES.load(log[start - 1].action["state"], RUN_VERSION)
        start += 1
    else:
        state = RULES.start(run.creditor, run.ascension, run.infinite, run.seed)
    status, unchecked = "active", 0
    for step in log[start - 1 :]:
        if status != "active":
            raise WrongError(f"o passo {step.seq} vem depois do fim da run")
        if step.action == {"kind": "abandon"}:
            status = "abandoned"
            continue
        try:
            action = action_from_json(step.action)
            if action.kind == "fight_over":
                fight = fights.get(step.match_id) if step.match_id is not None else None
                if fight is None:
                    raise WrongError(f"a luta do passo {step.seq} não está guardada")
                if fight.rules_version == RULES_VERSION:
                    told = _told(run, state, fight, moves[fight.id])
                    if told != action.report:
                        raise WrongError(f"o fim da luta do passo {step.seq} não confere")
                else:
                    unchecked += 1
            state = RULES.apply(state, action).state
        except (EngineError, TypeError, ValueError) as exc:  # refused, or tampered with
            raise WrongError(f"o passo {step.seq} não é válido") from exc
        if state.phase is RunPhase.OVER:
            status = "won" if state.won else "lost"
    same = json.loads(json.dumps(to_json(state))) == run.state
    if not same or status != run.status or result_of(state) != run.result:
        raise WrongError("o fim re-simulado da run não confere")
    message = "verificado"
    if updated:
        message += f" a partir do passo {start}: o jogo foi atualizado no meio da run"
    if unchecked:
        fought = "1 luta jogada" if unchecked == 1 else f"{unchecked} lutas jogadas"
        message += f", menos {fought} com regras antigas do jogo"
    return RunVerification(True, message, stretches)


def _stretches(run: Run, log: Sequence[RunLog]) -> tuple[Stretch, ...]:
    """The run between one update and the next; only the last one played under today's rules."""
    updates = [step for step in log if step.action.get("kind") == "update"]
    firsts = [1, *(step.seq for step in updates)]
    versions = [*(step.action["from"] for step in updates), run.run_version]
    lasts = [*(step.seq - 1 for step in updates), run.version]
    return tuple(
        Stretch(version, first, last, checked=n == len(updates))
        for n, (version, first, last) in enumerate(zip(versions, firsts, lasts, strict=True))
        if last >= first or n == len(updates)
    )


def _told(run: Run, state: RunState, fight: Match, moves: Sequence[MatchAction]) -> FightReport:
    """What this fight tells the run, played again from the run's own state and seed."""
    spec = fight_spec(state)
    seed = fight_seed(run.seed, spec.act, spec.floor, spec.attempt)
    published = verify_commit(fight.seed, str(fight.id), fight.seed_commit)
    if fight.status != "finished" or fight.seed != seed or not published:
        raise WrongError(f"a seed da luta do ato {spec.act}, andar {spec.floor}, não confere")
    adapter = adapter_for(spec.game)
    start = adapter.rules.setup(spec.config, seed)
    return report(spec, *played(adapter, start, moves, fight.result or {}))
