from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.ratelimit import Limits
from app.core.security import SESSION_COOKIE
from app.db.models import User
from app.services.auth import AuthService

__all__ = ["SESSION_COOKIE"]


def get_settings_dep(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.db.session() as session:
        yield session


def get_limits(request: Request) -> Limits:
    limits: Limits = request.app.state.limits
    return limits


DbDep = Annotated[AsyncSession, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings_dep)]
LimitsDep = Annotated[Limits, Depends(get_limits)]


def auth_service(db: DbDep, settings: SettingsDep) -> AuthService:
    return AuthService(db, settings)


AuthDep = Annotated[AuthService, Depends(auth_service)]


async def current_user(
    request: Request, response: Response, auth: AuthDep, settings: SettingsDep
) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    user = await auth.authenticate(token)
    if user is None or token is None:
        raise AppError("UNAUTHENTICATED", 401)
    if auth.session_renewed:  # sliding expiry: the browser keeps the cookie as long as the server
        set_session_cookie(response, token, settings)
    request.state.user_locale = user.locale
    return user


UserDep = Annotated[User, Depends(current_user)]


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_ttl_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        SESSION_COOKIE, httponly=True, secure=settings.cookie_secure, samesite="lax", path="/"
    )


def client_ip(request: Request) -> str:
    """The peer address. Behind Caddy, uvicorn's proxy-header support makes it the real client."""
    return request.client.host if request.client else "unknown"
