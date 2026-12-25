from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import LimitsDep, UserDep
from app.core.origin import require_trusted_origin
from app.services.runs import RunService

router = APIRouter(prefix="/api/runs", tags=["runs"])


class RunIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    creditor: Literal["casa", "banco", "sociedade", "agiota"]
    ascension: int = Field(default=0, ge=0, le=10, strict=True)
    infinite: int = Field(default=0, ge=0, le=999, strict=True)


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    creditor: str
    ascension: int
    infinite: int
    act: int
    floor: int
    debt: int
    limit: int
    commit: str


class ProgressOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    ascension: int
    infinite: int
    titles: list[str]
    bosses: dict[str, dict[str, int]]


def _runs(request: Request) -> RunService:
    runs: RunService = request.app.state.runs
    return runs


@router.get("/current")
async def current_run(user: UserDep, request: Request) -> RunOut | None:
    run = await _runs(request).current(user)
    return None if run is None else RunOut.model_validate(run)


@router.post(
    "", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_trusted_origin)]
)
async def begin_run(body: RunIn, user: UserDep, limits: LimitsDep, request: Request) -> RunOut:
    limits.room(user.id)
    run = await _runs(request).begin(user, body.creditor, body.ascension, body.infinite)
    return RunOut.model_validate(run)


@router.post(
    "/current/abandon",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_trusted_origin)],
)
async def abandon_run(user: UserDep, request: Request) -> None:
    await _runs(request).abandon(user)


@router.get("/progress")
async def run_progress(user: UserDep, request: Request) -> ProgressOut:
    return ProgressOut.model_validate(await _runs(request).progress(user))
