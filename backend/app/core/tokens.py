from __future__ import annotations

import hashlib
import secrets


def new_token() -> str:
    """256-bit random token for sessions and room links (URL-safe)."""
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
