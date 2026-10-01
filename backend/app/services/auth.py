"""Accounts and sessions: register, login, logout, guest, guest upgrade, authenticate."""

from __future__ import annotations

import re
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import hash_password, new_token, token_hash, verify_password
from app.db.models import User, UserSession
from app.db.repositories import users as repo

USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,20}$")
PASSWORD_MIN, PASSWORD_MAX = 8, 128
GUEST_PREFIX = "guest_"  # generated guest names; never available to full accounts
USERNAME_INDEX = "uq_users_username_lower"
SLIDE_AFTER = timedelta(days=1)


def _now() -> datetime:
    return datetime.now(UTC)


def _violates(exc: IntegrityError, constraint: str) -> bool:
    return constraint in str(exc.orig)


class AuthService:
    """One per request (or WebSocket handshake)."""

    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.session_renewed = False  # set by authenticate() when it slid the session's expiry

    async def _check_new_account(self, username: str, password: str) -> None:
        if not USERNAME_RE.fullmatch(username) or not PASSWORD_MIN <= len(password) <= PASSWORD_MAX:
            raise AppError("VALIDATION_ERROR", 422)
        if username.lower().startswith(GUEST_PREFIX) or await repo.username_exists(
            self.db, username
        ):
            raise AppError("USERNAME_TAKEN", 409)

    async def _claim_username(self) -> None:
        """Flushes a new or renamed user. Two requests can both see a name as free; the unique
        index lets only one of them have it."""
        try:
            await self.db.flush()
        except IntegrityError as exc:
            await self.db.rollback()
            if _violates(exc, USERNAME_INDEX):
                raise AppError("USERNAME_TAKEN", 409) from exc
            raise

    async def _new_session(self, user: User, user_agent: str) -> str:
        token = new_token()
        await repo.add_session(
            self.db,
            UserSession(
                user_id=user.id,
                token_hash=token_hash(token),
                expires_at=_now() + timedelta(days=self.settings.session_ttl_days),
                user_agent=user_agent[:255],
            ),
        )
        return token

    async def register(
        self, username: str, password: str, user_agent: str = ""
    ) -> tuple[User, str]:
        await self._check_new_account(username, password)
        user = User(username=username, password_hash=await hash_password(password), is_guest=False)
        self.db.add(user)
        await self._claim_username()
        token = await self._new_session(user, user_agent)
        await self.db.commit()
        return user, token

    async def login(self, username: str, password: str, user_agent: str = "") -> tuple[User, str]:
        user = await repo.get_user_by_username(self.db, username)
        # Unknown names and guests (no password) still pay for one verification: same timing.
        if not await verify_password(user.password_hash if user else None, password) or not user:
            raise AppError("INVALID_CREDENTIALS", 401)
        user.last_seen_at = _now()
        token = await self._new_session(user, user_agent)
        await self.db.commit()
        return user, token

    async def logout(self, token: str | None) -> None:
        if token:
            await repo.delete_session_by_hash(self.db, token_hash(token))
            await self.db.commit()

    async def create_guest(self, user_agent: str = "") -> tuple[User, str]:
        for _ in range(3):  # 32 random bits per name: a clash is rare, a second one rarer
            user = User(username=f"{GUEST_PREFIX}{secrets.token_hex(4)}", is_guest=True)
            try:
                async with self.db.begin_nested():
                    self.db.add(user)
            except IntegrityError as exc:
                if not _violates(exc, USERNAME_INDEX):
                    raise
                continue
            token = await self._new_session(user, user_agent)
            await self.db.commit()
            return user, token
        raise AppError("INTERNAL_ERROR", 500)

    async def upgrade_guest(
        self, user: User, username: str, password: str, user_agent: str = ""
    ) -> tuple[User, str]:
        if not user.is_guest:
            raise AppError("NOT_A_GUEST", 409)
        await self._check_new_account(username, password)
        user.username = username
        user.password_hash = await hash_password(password)
        user.is_guest = False
        await self._claim_username()
        # A full account starts with a fresh session: any copy of the guest token stops working.
        await repo.delete_user_sessions(self.db, user.id)
        token = await self._new_session(user, user_agent)
        await self.db.commit()
        return user, token

    async def authenticate(self, token: str | None) -> User | None:
        if not token:
            return None
        session = await repo.get_session_by_hash(self.db, token_hash(token))
        now = _now()
        if session is None or session.expires_at <= now:
            return None
        user = await repo.get_user(self.db, session.user_id)
        if user is None:
            return None
        if now - session.last_used_at >= SLIDE_AFTER:
            session.last_used_at = now
            session.expires_at = now + timedelta(days=self.settings.session_ttl_days)
            user.last_seen_at = now
            await self.db.commit()
            self.session_renewed = True
        return user

    async def update_profile(
        self, user: User, locale: str | None, settings: dict[str, object] | None
    ) -> User:
        if locale is not None:
            user.locale = locale
        if settings is not None:
            user.settings = {**user.settings, **settings}
        await self.db.commit()
        return user
