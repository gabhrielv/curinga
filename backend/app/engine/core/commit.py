"""Commit-reveal: publish SHA-256(seed || match_id) at the start, reveal the seed at the end."""

from __future__ import annotations

import hashlib
import hmac

from app.engine.core.rng import SEED_BYTES, check_seed


def seed_commit(seed: bytes, match_id: str) -> str:
    check_seed(seed)
    return hashlib.sha256(seed + match_id.encode()).hexdigest()


def verify_commit(seed: bytes, match_id: str, commit: str) -> bool:
    """True when ``commit`` (hex, any case, as the frontend accepts) matches. Never raises."""
    if len(seed) != SEED_BYTES:
        return False
    # Compare bytes: ``compare_digest`` raises TypeError on non-ASCII ``str`` input.
    return hmac.compare_digest(seed_commit(seed, match_id).encode(), commit.lower().encode())
