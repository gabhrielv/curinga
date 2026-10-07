from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel

from app.api.deps import LimitsDep, UserDep
from app.core.origin import require_trusted_origin
from app.engine.catalog import CATALOG
from app.services.replays import build_replay
from app.services.room_config import RoomConfig
from app.services.rooms import RoomService

router = APIRouter(prefix="/api", tags=["rooms"])


class CreateRoomIn(BaseModel):
    config: RoomConfig


class CreateRoomOut(BaseModel):
    room_id: uuid.UUID
    token: str
    url: str


class RoomSummary(BaseModel):
    room_id: uuid.UUID
    game: str
    host_name: str
    seats_total: int
    seats_taken: int
    match_in_progress: bool


class TriggerOut(BaseModel):
    kind: str
    n: int
    fact: str


class EventCardOut(BaseModel):
    id: str
    game: str
    rarity: str
    trigger: TriggerOut
    duration: int
    when_played: str
    incompatible_with: list[str]
    i18n_key: str


def _rooms(request: Request) -> RoomService:
    rooms: RoomService = request.app.state.rooms
    return rooms


@router.post(
    "/rooms", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_trusted_origin)]
)
async def create_room(
    body: CreateRoomIn, user: UserDep, limits: LimitsDep, request: Request
) -> CreateRoomOut:
    limits.room(user.id)
    room, token = await _rooms(request).create(user, body.config)
    return CreateRoomOut(room_id=room.id, token=token, url=f"/r/{token}")


@router.get("/rooms/{token}")
async def room_summary(token: str, request: Request) -> RoomSummary:
    room = _rooms(request).find(token)
    return RoomSummary(
        room_id=room.id,
        game=room.config.game,
        host_name=room.host_name,
        seats_total=len(room.lobby),
        seats_taken=sum(1 for slot in room.lobby if slot is not None),
        match_in_progress=room.running_match() is not None,
    )


@router.get("/events")
async def events_catalog(game: Literal["blackjack", "poker"] | None = None) -> list[EventCardOut]:
    cards = CATALOG.for_game(game) if game else CATALOG.all()
    return [EventCardOut.model_validate(card.metadata()) for card in cards]


@router.get("/replays/{match_id}")
async def replay(match_id: uuid.UUID, request: Request) -> dict[str, Any]:
    return await build_replay(request.app.state.db, match_id)
