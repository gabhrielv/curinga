"""Replays: re-simulate seed + actions and return full-information frames."""

from __future__ import annotations

import uuid
from typing import Any

from app.core.errors import AppError
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.services.games import adapter_for
from app.services.room_config import RoomConfig


async def build_replay(db: Database, match_id: uuid.UUID) -> dict[str, Any]:
    async with db.session() as session:
        match = await repo.get_match(session, match_id)
        if match is None:
            raise AppError("MATCH_NOT_FOUND", 404)
        if match.status != "finished":
            raise AppError("REPLAY_NOT_AVAILABLE", 409)
        rows = await repo.actions(session, match_id)
    adapter = adapter_for(match.game)
    hands = tuple(tuple(seat.get("initial_hand", [])) for seat in match.seats)
    config = adapter.build_config(RoomConfig.model_validate(match.config), len(match.seats), hands)
    state = adapter.rules.setup(config, match.seed)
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
        "seed": match.seed.hex(),
        "commit": match.seed_commit,
        "verified": verify_commit(match.seed, str(match.id), match.seed_commit),
        "result": match.result,
        "frames": frames,
    }
