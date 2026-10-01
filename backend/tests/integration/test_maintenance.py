from datetime import UTC, datetime, timedelta

from fastapi import FastAPI
from sqlalchemy import select, text, update

from app.db.models import User, UserSession
from app.services.auth import AuthService
from app.services.maintenance import delete_expired_sessions, delete_stale_guests


async def test_only_stale_guests_are_deleted(app: FastAPI) -> None:
    settings = app.state.settings
    async with app.state.db.session() as session:
        auth = AuthService(session, settings)
        old_guest, _ = await auth.create_guest()
        fresh_guest, _ = await auth.create_guest()
        old_user, _ = await auth.register("veterano", "s3nha-forte")
        long_ago = datetime.now(UTC) - timedelta(days=settings.guest_ttl_days + 1)
        await session.execute(
            update(User)
            .where(User.id.in_([old_guest.id, old_user.id]))
            .values(last_seen_at=long_ago)
        )
        await session.commit()
    assert await delete_stale_guests(app.state.db, settings) == 1
    async with app.state.db.session() as session:
        names = set((await session.execute(select(User.username))).scalars())
    assert names == {fresh_guest.username, "veterano"}


async def test_expired_sessions_are_deleted(app: FastAPI) -> None:
    now = datetime.now(UTC)
    async with app.state.db.session() as session:
        user, live_token = await AuthService(session, app.state.settings).register(
            "sessoes", "s3nha-forte"
        )
        session.add(UserSession(user_id=user.id, token_hash="e" * 64, expires_at=now))
        await session.commit()
    assert await delete_expired_sessions(app.state.db) == 1
    async with app.state.db.session() as session:
        assert await AuthService(session, app.state.settings).authenticate(live_token) is not None


async def test_sessions_are_indexed_by_expiry(app: FastAPI) -> None:
    async with app.state.db.engine.connect() as conn:
        names = set(
            (
                await conn.execute(
                    text("SELECT indexname FROM pg_indexes WHERE tablename = 'sessions'")
                )
            ).scalars()
        )
    assert "ix_sessions_expires_at" in names
