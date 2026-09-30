from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.auth import me_out
from app.api.deps import AuthDep, UserDep
from app.api.schemas import MeOut, MePatch
from app.core.origin import require_trusted_origin

router = APIRouter(prefix="/api/me", tags=["me"])


@router.get("")
async def get_me(user: UserDep) -> MeOut:
    return me_out(user)


@router.patch("", dependencies=[Depends(require_trusted_origin)])
async def patch_me(body: MePatch, user: UserDep, auth: AuthDep) -> MeOut:
    settings = body.settings.model_dump(exclude_none=True) if body.settings else None
    return me_out(await auth.update_profile(user, body.locale, settings))
