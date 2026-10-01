from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.db.models import User, UserSession


def _full(username: str) -> User:
    return User(username=username, password_hash="$argon2id$stub", is_guest=False)


async def test_usernames_are_unique_ignoring_case(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        db.add(_full("Ana_1"))
        await db.commit()
        db.add(_full("ana_1"))
        with pytest.raises(IntegrityError, match="uq_users_username_lower"):
            await db.commit()


@pytest.mark.parametrize("username", ["\u0430dmin", "Ärger", "ab", "has space", "semi;colon"])
async def test_usernames_are_ascii_words_of_3_to_20_characters(app: FastAPI, username: str) -> None:
    """Blocks lookalikes (\\u0430dmin: Cyrillic a) whatever path writes the row."""
    async with app.state.db.session() as db:
        db.add(_full(username))
        with pytest.raises(IntegrityError, match="ck_users_username_format"):
            await db.commit()


@pytest.mark.parametrize(
    ("password_hash", "is_guest"), [(None, False), ("$argon2id$stub", True)], ids=["full", "guest"]
)
async def test_only_guests_have_no_password(
    app: FastAPI, password_hash: str | None, is_guest: bool
) -> None:
    async with app.state.db.session() as db:
        db.add(User(username="mixed_up", password_hash=password_hash, is_guest=is_guest))
        with pytest.raises(IntegrityError, match="ck_users_guest_password"):
            await db.commit()


async def test_a_user_must_say_whether_it_is_a_guest(app: FastAPI) -> None:
    """No default: a default of "full account" would build full accounts with no password."""
    async with app.state.db.session() as db:
        db.add(User(username="undecided"))
        with pytest.raises(IntegrityError, match="is_guest"):
            await db.commit()


async def test_new_users_get_profile_defaults(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        guest = User(username="guest_abc123", is_guest=True)
        db.add_all([guest, _full("Ana_1")])
        await db.commit()
        await db.refresh(guest)
    assert (guest.password_hash, guest.locale, guest.settings) == (None, "pt-BR", {})
    assert guest.created_at.tzinfo is not None and guest.last_seen_at.tzinfo is not None


async def test_session_token_hashes_are_unique(app: FastAPI) -> None:
    expires = datetime.now(UTC) + timedelta(days=30)
    async with app.state.db.session() as db:
        user = _full("twice")
        db.add(user)
        await db.flush()
        db.add(UserSession(user_id=user.id, token_hash="a" * 64, expires_at=expires))
        await db.commit()
        db.add(UserSession(user_id=user.id, token_hash="a" * 64, expires_at=expires))
        with pytest.raises(IntegrityError, match="uq_sessions_token_hash"):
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
