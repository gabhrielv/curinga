from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status

from app.api.deps import (
    SESSION_COOKIE,
    AuthDep,
    LimitsDep,
    SettingsDep,
    UserDep,
    clear_session_cookie,
    client_ip,
    set_session_cookie,
)
from app.api.schemas import CredentialsIn, LoginIn, MeOut
from app.core.origin import require_trusted_origin
from app.db.models import User

router = APIRouter(
    prefix="/api/auth", tags=["auth"], dependencies=[Depends(require_trusted_origin)]
)


def me_out(user: User) -> MeOut:
    return MeOut(
        id=user.id,
        username=user.username,
        is_guest=user.is_guest,
        locale=user.locale,
        settings=user.settings,
    )


def _ua(request: Request) -> str:
    return request.headers.get("user-agent", "")


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    body: CredentialsIn,
    request: Request,
    response: Response,
    auth: AuthDep,
    limits: LimitsDep,
    settings: SettingsDep,
) -> MeOut:
    limits.signup(client_ip(request))
    user, token = await auth.register(body.username, body.password, _ua(request))
    set_session_cookie(response, token, settings)
    return me_out(user)


@router.post("/login")
async def login(
    body: LoginIn,
    request: Request,
    response: Response,
    auth: AuthDep,
    limits: LimitsDep,
    settings: SettingsDep,
) -> MeOut:
    limits.login(client_ip(request), body.username)
    user, token = await auth.login(body.username, body.password, _ua(request))
    set_session_cookie(response, token, settings)
    return me_out(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request, response: Response, auth: AuthDep, settings: SettingsDep
) -> None:
    await auth.logout(request.cookies.get(SESSION_COOKIE))
    clear_session_cookie(response, settings)


@router.post("/guest", status_code=status.HTTP_201_CREATED)
async def guest(
    request: Request, response: Response, auth: AuthDep, limits: LimitsDep, settings: SettingsDep
) -> MeOut:
    limits.guest(client_ip(request))
    user, token = await auth.create_guest(_ua(request))
    set_session_cookie(response, token, settings)
    return me_out(user)


@router.post("/upgrade")
async def upgrade(
    body: CredentialsIn,
    request: Request,
    response: Response,
    user: UserDep,
    auth: AuthDep,
    limits: LimitsDep,
    settings: SettingsDep,
) -> MeOut:
    limits.signup(client_ip(request))
    user, token = await auth.upgrade_guest(user, body.username, body.password, _ua(request))
    set_session_cookie(response, token, settings)
    return me_out(user)
