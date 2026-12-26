"""The services' store (``app/services/store.py``) in Postgres: a unit is a transaction."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator, Mapping, Sequence
from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Match, Room, Run, RunProgress
from app.db.repositories import rooms, runs, users
from app.db.session import Database
from app.services.store import Json, MatchRecord, ProgressRecord, RoomRow, RunRecord


def _match(row: Match | None) -> MatchRecord | None:
    if row is None:
        return None
    return MatchRecord(
        id=row.id,
        room_id=row.room_id,
        run_id=row.run_id,
        game=row.game,
        config=row.config,
        seed=row.seed,
        seed_commit=row.seed_commit,
        rules_version=row.rules_version,
        seats=row.seats,
        status=row.status,
        analysis=row.analysis,
    )


def _run(row: Run) -> RunRecord:
    return RunRecord(
        id=row.id,
        user_id=row.user_id,
        creditor=row.creditor,
        ascension=row.ascension,
        infinite=row.infinite,
        seed=row.seed,
        commit=row.commit,
        run_version=row.run_version,
        version=row.version,
        state=row.state,
    )


class SqlUnit:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def commit(self) -> None:
        await self.session.commit()

    # ----------------------------------------------------------------- rooms
    async def add_room(
        self, *, id: uuid.UUID, token_hash: str, host_id: uuid.UUID, game: str, config: Json
    ) -> None:
        room = Room(id=id, token_hash=token_hash, host_id=host_id, game=game, config=dict(config))
        await rooms.add_room(self.session, room)

    async def open_rooms(self) -> Sequence[RoomRow]:
        return [
            RoomRow(row.id, row.token_hash, row.host_id, row.config)
            for row in await rooms.open_rooms(self.session)
        ]

    async def close_room(self, room_id: uuid.UUID) -> None:
        await rooms.close_room(self.session, room_id)

    async def update_room_config(self, room_id: uuid.UUID, config: Json) -> None:
        await rooms.update_room_config(self.session, room_id, config)

    async def room_hands(self, room_id: uuid.UUID) -> dict[str, list[str]]:
        return await rooms.room_hands(self.session, room_id)

    async def save_room_hands(self, room_id: uuid.UUID, hands: Mapping[str, Sequence[str]]) -> None:
        await rooms.save_room_hands(self.session, room_id, hands)

    async def username_of(self, user_id: uuid.UUID) -> str | None:
        user = await users.get_user(self.session, user_id)
        return user.username if user is not None else None

    # --------------------------------------------------------------- matches
    async def add_match(
        self,
        *,
        id: uuid.UUID,
        room_id: uuid.UUID | None,
        run_id: uuid.UUID | None,
        game: str,
        config: Json,
        seed_commit: str,
        seed: bytes,
        rules_version: int,
        seats: Sequence[Json],
    ) -> None:
        match = Match(
            id=id,
            room_id=room_id,
            run_id=run_id,
            game=game,
            config=dict(config),
            seed_commit=seed_commit,
            seed=seed,
            rules_version=rules_version,
            seats=[dict(seat) for seat in seats],
        )
        await rooms.add_match(self.session, match)

    async def get_match(self, match_id: uuid.UUID) -> MatchRecord | None:
        return _match(await rooms.get_match(self.session, match_id))

    async def in_progress_match(self, room_id: uuid.UUID) -> MatchRecord | None:
        return _match(await rooms.in_progress_match(self.session, room_id))

    async def add_action(self, match_id: uuid.UUID, seq: int, actor: str, action: Json) -> None:
        await rooms.add_action(self.session, match_id, seq, actor, action)

    async def actions(self, match_id: uuid.UUID) -> Sequence[Json]:
        return [row.action for row in await rooms.actions(self.session, match_id)]

    async def finish_match(self, match_id: uuid.UUID, status: str, result: Json | None) -> None:
        await rooms.finish_match(self.session, match_id, status, result)

    async def save_analysis(self, match_id: uuid.UUID, analysis: Json) -> None:
        await rooms.save_analysis(self.session, match_id, analysis)

    # ------------------------------------------------------------------ runs
    async def add_run(self, **values: Any) -> bool:
        return await runs.add_run(self.session, **values, status="active", version=0)

    async def active_run(self, user_id: uuid.UUID) -> RunRecord | None:
        row = await runs.active_run(self.session, user_id)
        return _run(row) if row is not None else None

    async def add_step(
        self,
        run_id: uuid.UUID,
        seq: int,
        action: Json,
        match_id: uuid.UUID | None,
        *,
        status: str,
        state: Json,
        result: Json | None,
        run_version: int,
    ) -> bool:
        return await runs.add_step(
            self.session,
            run_id,
            seq,
            action,
            match_id,
            status=status,
            state=state,
            result=result,
            run_version=run_version,
        )

    async def fight_in_play(self, run_id: uuid.UUID) -> MatchRecord | None:
        return _match(await runs.fight_in_play(self.session, run_id))

    async def is_settled(self, match_id: uuid.UUID) -> bool:
        return await runs.is_settled(self.session, match_id)

    async def progress(self, user_id: uuid.UUID) -> ProgressRecord:
        row = await runs.progress(self.session, user_id)
        return ProgressRecord(row.ascension, row.infinite, tuple(row.titles), row.bosses)

    async def save_progress(self, user_id: uuid.UUID, progress: ProgressRecord) -> None:
        await self.session.execute(
            update(RunProgress)
            .where(RunProgress.user_id == user_id)
            .values(
                ascension=progress.ascension,
                infinite=progress.infinite,
                titles=list(progress.titles),
                bosses={boss: dict(beaten) for boss, beaten in progress.bosses.items()},
            )
        )


class SqlStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    @asynccontextmanager
    async def unit(self) -> AsyncIterator[SqlUnit]:
        async with self.db.session() as session:
            yield SqlUnit(session)
