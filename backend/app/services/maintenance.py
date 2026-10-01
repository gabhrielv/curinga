"""Housekeeping jobs that run inside the single API process."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from app.core.config import Settings
from app.db.repositories import users as users_repo
from app.db.session import Database

log = logging.getLogger("curinga.maintenance")
CLEANUP_EVERY_SECONDS = 24 * 3600


async def delete_stale_guests(db: Database, settings: Settings) -> int:
    """Guests inactive for ``guest_ttl_days`` are deleted (their sessions and rooms cascade)."""
    cutoff = datetime.now(UTC) - timedelta(days=settings.guest_ttl_days)
    async with db.session() as session:
        removed = await users_repo.delete_stale_guests(session, cutoff)
        await session.commit()
    if removed:
        log.info("deleted %s stale guest accounts", removed)
    return removed


async def delete_expired_sessions(db: Database) -> int:
    async with db.session() as session:
        removed = await users_repo.delete_expired_sessions(session, datetime.now(UTC))
        await session.commit()
    if removed:
        log.info("deleted %s expired sessions", removed)
    return removed


async def run_forever(db: Database, settings: Settings) -> None:
    while True:
        try:
            await delete_stale_guests(db, settings)
            await delete_expired_sessions(db)
        except Exception:  # never let housekeeping kill the process
            log.exception("cleanup failed")
        await asyncio.sleep(CLEANUP_EVERY_SECONDS)
