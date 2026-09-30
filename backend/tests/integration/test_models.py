from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.db.models import User, UserSession


async def test_usernames_are_unique_ignoring_case(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        db.add(User(username="Ana_1"))
        await db.commit()
        db.add(User(username="ana_1"))
        with pytest.raises(IntegrityError):
            await db.commit()


async def test_new_users_get_profile_defaults(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        user = User(username="fresh")
        db.add(user)
        await db.commit()
        await db.refresh(user)
    assert (user.is_guest, user.password_hash, user.locale, user.settings) == (
        False,
        None,
        "pt-BR",
        {},
    )
    assert user.created_at.tzinfo is not None and user.last_seen_at.tzinfo is not None


async def test_session_token_hashes_are_unique(app: FastAPI) -> None:
    expires = datetime.now(UTC) + timedelta(days=30)
    async with app.state.db.session() as db:
        user = User(username="twice")
        db.add(user)
        await db.flush()
        db.add(UserSession(user_id=user.id, token_hash="a" * 64, expires_at=expires))
        await db.commit()
        db.add(UserSession(user_id=user.id, token_hash="a" * 64, expires_at=expires))
        with pytest.raises(IntegrityError):
            await db.commit()


async def test_deleting_a_user_deletes_their_sessions(app: FastAPI) -> None:
    expires = datetime.now(UTC) + timedelta(days=30)
    async with app.state.db.session() as db:
        user = User(username="leaving", is_guest=True)
        db.add(user)
        await db.flush()
        db.add(UserSession(user_id=user.id, token_hash="b" * 64, expires_at=expires))
        await db.commit()
        await db.execute(delete(User).where(User.id == user.id))
        await db.commit()
        remaining = await db.scalar(select(func.count()).select_from(UserSession))
    assert remaining == 0
