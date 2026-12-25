"""Verification of a finished match, end to end: the seed against its public commit, every logged
action against the engine, and the re-simulated result against the stored one. Used by the
``verify`` CLI (``python -m app.scripts.verify <id>``)."""

from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.db.models import Match, MatchAction
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.engine.core.types import EngineError, Outcome
from app.engine.version import RULES_VERSION
from app.services.games import GameAdapter, LogDecodeError, MatchSeats, adapter_for
from app.services.room_config import parse_room_config

NO_MATCH = "partida não encontrada"


@dataclass(frozen=True)
class Verification:
    ok: bool
    message: str


def setup_state(
    game: str, config: Mapping[str, Any], seats: Sequence[Mapping[str, Any]], seed: bytes
) -> tuple[GameAdapter, Any]:
    """The engine state a stored match started from (its config, seats, chaos hands and seed)."""
    adapter = adapter_for(game)
    built = adapter.build_config(parse_room_config(config), MatchSeats.from_rows(seats))
    return adapter, adapter.rules.setup(built, seed)


def initial_state(match: Match) -> tuple[GameAdapter, Any]:
    return setup_state(match.game, match.config, match.seats, match.seed)


class WrongError(Exception):
    """What does not check out."""


def played(
    adapter: GameAdapter, state: Any, rows: Sequence[MatchAction], stored: Mapping[str, Any]
) -> tuple[Any, Outcome]:
    """The end the logged actions lead to, which has to be the stored one."""
    for row in rows:
        try:
            state = adapter.rules.apply(state, adapter.action_from_json(row.action)).state
        except (EngineError, LogDecodeError) as exc:  # refused by the rules, or tampered with
            raise WrongError(f"a ação {row.seq} não é válida") from exc
    outcome = adapter.rules.outcome(state)
    if outcome is None or (
        list(outcome.winners) != stored.get("winners")
        or {str(k): v for k, v in outcome.scores.items()} != stored.get("scores")
    ):
        raise WrongError("o resultado re-simulado não confere")
    return state, outcome


async def verify_match(db: Database, match_id: uuid.UUID) -> Verification:
    async with db.session() as session:
        match = await repo.get_match(session, match_id)
        if match is None:
            return Verification(False, NO_MATCH)
        if match.run_id is not None:
            return Verification(False, f"esta luta é da run {match.run_id}: confira a run")
        if "game" not in match.config:  # only a run's fight has none
            return Verification(False, "a run desta luta não existe mais")
        if match.status == "aborted":
            return Verification(False, "a partida foi interrompida antes do fim")
        if match.status != "finished":
            return Verification(False, "a partida ainda não terminou")
        if match.rules_version != RULES_VERSION:
            # Old rules would re-simulate a different match.
            return Verification(False, "verificação indisponível: regras antigas")
        rows = await repo.actions(session, match_id)
    if not verify_commit(match.seed, str(match.id), match.seed_commit):
        return Verification(False, "a seed não confere com o commit")
    try:
        played(*initial_state(match), rows, match.result or {})
    except WrongError as wrong:
        return Verification(False, str(wrong))
    return Verification(True, "verificado")
