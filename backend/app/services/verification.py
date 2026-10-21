"""Verification of a finished match, end to end: the seed against its public commit, every logged
action against the engine, and the re-simulated result against the stored one. Used by the
``verify`` CLI (``python -m app.scripts.verify <match_id>``)."""

from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.db.models import Match
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.engine.core.types import EngineError
from app.engine.version import RULES_VERSION
from app.services.games import GameAdapter, LogDecodeError, MatchSeats, adapter_for
from app.services.room_config import parse_room_config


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


async def verify_match(db: Database, match_id: uuid.UUID) -> Verification:
    async with db.session() as session:
        match = await repo.get_match(session, match_id)
        if match is None:
            return Verification(False, "partida não encontrada")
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
    adapter, state = initial_state(match)
    for row in rows:
        try:
            state = adapter.rules.apply(state, adapter.action_from_json(row.action)).state
        except (EngineError, LogDecodeError):  # refused by the rules, or a row tampered with
            return Verification(False, f"a ação {row.seq} não é válida")
    outcome = adapter.rules.outcome(state)
    stored = match.result or {}
    if outcome is None or (
        list(outcome.winners) != stored.get("winners")
        or {str(k): v for k, v in outcome.scores.items()} != stored.get("scores")
    ):
        return Verification(False, "o resultado re-simulado não confere")
    return Verification(True, "verificado")
