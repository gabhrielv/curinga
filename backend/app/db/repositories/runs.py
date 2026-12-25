from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, cast

from sqlalchemy import CursorResult, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Match, Run, RunLog, RunProgress


async def add_run(db: AsyncSession, **values: Any) -> bool:
    """False when the account already has an active run: of two requests at once, only one starts.
    Never an integrity error, which would carry the seed to the log."""
    stmt = insert(Run).values(**values)
    stmt = stmt.on_conflict_do_nothing(
        index_elements=[Run.user_id], index_where=text("status = 'active'")
    )
    added = await db.execute(stmt.returning(Run.id))
    return added.scalar_one_or_none() is not None


async def active_run(db: AsyncSession, user_id: uuid.UUID) -> Run | None:
    result = await db.execute(select(Run).where(Run.user_id == user_id, Run.status == "active"))
    return result.scalar_one_or_none()


async def get_run(db: AsyncSession, run_id: uuid.UUID) -> Run | None:
    return await db.get(Run, run_id)


async def add_step(
    db: AsyncSession,
    run_id: uuid.UUID,
    seq: int,
    action: Mapping[str, Any],
    match_id: uuid.UUID | None,
    *,
    status: str,
    state: Mapping[str, Any],
    result: Mapping[str, Any] | None,
    run_version: int,
) -> bool:
    """The action and the state it leaves, together. False when the run is not at the step before
    this one any more (another writer was faster, or it ended)."""
    now = datetime.now(UTC)
    stmt = (
        update(Run)
        .where(Run.id == run_id, Run.version == seq - 1, Run.status == "active")
        .values(
            version=seq,
            status=status,
            state=dict(state),
            result=dict(result) if result else None,
            run_version=run_version,
            updated_at=now,
            finished_at=None if status == "active" else now,
        )
    )
    if cast(CursorResult[Any], await db.execute(stmt)).rowcount != 1:
        return False
    db.add(RunLog(run_id=run_id, seq=seq, action=dict(action), match_id=match_id))
    await db.flush()
    return True


async def steps(db: AsyncSession, run_id: uuid.UUID) -> Sequence[RunLog]:
    result = await db.execute(select(RunLog).where(RunLog.run_id == run_id).order_by(RunLog.seq))
    return result.scalars().all()


async def fight_in_play(db: AsyncSession, run_id: uuid.UUID) -> Match | None:
    result = await db.execute(
        select(Match)
        .where(Match.run_id == run_id, Match.status == "in_progress")
        .order_by(Match.started_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def fights(db: AsyncSession, run_id: uuid.UUID) -> Mapping[uuid.UUID, Match]:
    result = await db.execute(select(Match).where(Match.run_id == run_id))
    return {match.id: match for match in result.scalars()}


async def is_settled(db: AsyncSession, match_id: uuid.UUID) -> bool:
    result = await db.execute(select(RunLog.seq).where(RunLog.match_id == match_id))
    return result.scalar_one_or_none() is not None


async def progress(db: AsyncSession, user_id: uuid.UUID) -> RunProgress:
    """The account's row, made on the first look."""
    await db.execute(
        insert(RunProgress)
        .values(user_id=user_id, ascension=0, infinite=0, titles=[], bosses={})
        .on_conflict_do_nothing()
    )
    result = await db.execute(
        select(RunProgress).where(RunProgress.user_id == user_id).with_for_update()
    )
    return result.scalar_one()
