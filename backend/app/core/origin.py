from __future__ import annotations

from fastapi import Request

from app.core.errors import AppError

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def is_trusted_origin(origin: str | None, allowed: list[str]) -> bool:
    return origin is not None and origin in allowed


async def require_trusted_origin(request: Request) -> None:
    """CSRF defense in depth (cookies are SameSite=Lax): unsafe methods need a known Origin."""
    allowed: list[str] = request.app.state.settings.allowed_origins
    if request.method not in SAFE_METHODS and not is_trusted_origin(
        request.headers.get("origin"), allowed
    ):
        raise AppError("FORBIDDEN", 403)
