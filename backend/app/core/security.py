from __future__ import annotations

import asyncio
import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

SESSION_COOKIE = "curinga_session"

_hasher = PasswordHasher()  # argon2id with the library's RFC 9106 defaults (64 MiB, t=3, p=4)
_DUMMY_HASH = _hasher.hash("timing-equalizer")

# Each argon2 call costs ~150 ms of CPU and 64 MiB. It runs in a worker thread so the event loop
# (every live room and match) keeps going, and only a few run at once so a burst of logins can
# neither exhaust memory nor starve the thread pool.
HASH_CONCURRENCY = 2
_slots = asyncio.Semaphore(HASH_CONCURRENCY)


def _hash_sync(password: str) -> str:
    return _hasher.hash(password)


def _verify_sync(password_hash: str | None, password: str) -> bool:
    """Verifies against a dummy hash when there is none, so both cases take the same time."""
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


async def hash_password(password: str) -> str:
    async with _slots:
        return await asyncio.to_thread(_hash_sync, password)


async def verify_password(password_hash: str | None, password: str) -> bool:
    async with _slots:
        return await asyncio.to_thread(_verify_sync, password_hash, password)


def new_token() -> str:
    """256-bit random token for sessions and room links (URL-safe)."""
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
