"""Replays: re-simulate seed + actions and return full-information frames."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from app.core.errors import AppError
from app.db.models import Match, MatchAction
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.engine.core.types import EngineError
from app.engine.version import RULES_VERSION
from app.services.games import GameAdapter, adapter_for
from app.services.room_config import parse_room_config


def _initial_state(match: Match) -> tuple[GameAdapter, Any]:
    adapter = adapter_for(match.game)
    hands = tuple(tuple(seat.get("initial_hand", [])) for seat in match.seats)
    config = adapter.build_config(parse_room_config(match.config), len(match.seats), hands)
    return adapter, adapter.rules.setup(config, match.seed)


async def _load(db: Database, match_id: uuid.UUID) -> tuple[Match, Sequence[MatchAction]]:
    async with db.session() as session:
        match = await repo.get_match(session, match_id)
        if match is None:
            raise AppError("MATCH_NOT_FOUND", 404)
        if match.status == "aborted":
            raise AppError("REPLAY_ABORTED", 409)  # stopped before the end: it never will be
        if match.status != "finished":
            raise AppError("REPLAY_NOT_AVAILABLE", 409)
        if match.rules_version != RULES_VERSION:
            raise AppError("REPLAY_OUTDATED", 409)  # it would re-simulate another match
        return match, await repo.actions(session, match_id)


async def build_replay(db: Database, match_id: uuid.UUID) -> dict[str, Any]:
    match, rows = await _load(db, match_id)
    adapter, state = _initial_state(match)
    frames: list[dict[str, Any]] = [
        {"seq": 0, "actor": None, "action": None, "view": adapter.rules.replay_view(state)}
    ]
    for row in rows:
        state = adapter.rules.apply(state, adapter.action_from_json(row.action)).state
        frames.append(
            {
                "seq": row.seq,
                "actor": row.actor,
                "action": row.action,
                "view": adapter.rules.replay_view(state),
            }
        )
    return {
        "match_id": str(match.id),
        "game": match.game,
        "seats": [seat["name"] for seat in match.seats],
        "bot_styles": [seat.get("bot_style") for seat in match.seats],
        "seed": match.seed.hex(),
        "commit": match.seed_commit,
        "verified": verify_commit(match.seed, str(match.id), match.seed_commit),
        "result": match.result,
        "frames": frames,
    }


@dataclass(frozen=True)
class Verification:
    ok: bool
    message: str


async def verify_match(db: Database, match_id: uuid.UUID) -> Verification:
    """Check a finished match end to end: the seed against its commit, every logged action
    against the engine, and the re-simulated result against the stored one."""
    try:
        match, rows = await _load(db, match_id)
    except AppError as exc:
        messages = {
            "MATCH_NOT_FOUND": "partida não encontrada",
            "REPLAY_NOT_AVAILABLE": "a partida ainda não terminou",
            "REPLAY_ABORTED": "a partida foi interrompida antes do fim e não tem replay",
            "REPLAY_OUTDATED": "replay indisponível: regras antigas",
        }
        return Verification(False, messages[exc.code])
    if not verify_commit(match.seed, str(match.id), match.seed_commit):
        return Verification(False, "a seed não confere com o commit")
    adapter, state = _initial_state(match)
    for row in rows:
        try:
            state = adapter.rules.apply(state, adapter.action_from_json(row.action)).state
        except EngineError:
            return Verification(False, f"a ação {row.seq} não é válida")
    outcome = adapter.rules.outcome(state)
    stored = match.result or {}
    if outcome is None or (
        list(outcome.winners) != stored.get("winners")
        or {str(k): v for k, v in outcome.scores.items()} != stored.get("scores")
    ):
        return Verification(False, "o resultado re-simulado não confere")
    return Verification(True, "verificado")
