from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, cast

from sqlalchemy import CursorResult, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import User, UserSession


async def get_user(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await db.get(User, user_id)


async def get_user_by_username(db: AsyncSession, username: str) -> User | None:
    result = await db.execute(select(User).where(func.lower(User.username) == username.lower()))
    return result.scalar_one_or_none()


async def username_exists(db: AsyncSession, username: str) -> bool:
    return await get_user_by_username(db, username) is not None


async def add_session(db: AsyncSession, session: UserSession) -> None:
    db.add(session)
    await db.flush()


async def get_session_by_hash(db: AsyncSession, token_hash: str) -> UserSession | None:
    result = await db.execute(select(UserSession).where(UserSession.token_hash == token_hash))
    return result.scalar_one_or_none()


async def delete_session_by_hash(db: AsyncSession, token_hash: str) -> None:
    await db.execute(delete(UserSession).where(UserSession.token_hash == token_hash))


async def delete_user_sessions(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(UserSession).where(UserSession.user_id == user_id))


async def delete_stale_guests(db: AsyncSession, seen_before: datetime) -> int:
    """Deletes guests last seen before ``seen_before`` (their sessions and rooms cascade)."""
    result = cast(
        CursorResult[Any],
        await db.execute(
            delete(User).where(User.is_guest.is_(True), User.last_seen_at < seen_before)
        ),
    )
    return int(result.rowcount or 0)


async def delete_expired_sessions(db: AsyncSession, now: datetime) -> int:
    result = cast(
        CursorResult[Any],
        await db.execute(delete(UserSession).where(UserSession.expires_at <= now)),
    )
    return int(result.rowcount or 0)
