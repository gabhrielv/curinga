"""WebSocket client messages (validated) — the only shapes the server accepts."""

from __future__ import annotations

import uuid
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from app.services.room_config import RoomConfig

MAX_MESSAGE_BYTES = 4096


class _Msg(BaseModel):
    model_config = ConfigDict(extra="forbid")


class JoinRoom(_Msg):
    type: Literal["join_room"]
    token: str = Field(min_length=10, max_length=64)


class LeaveRoom(_Msg):
    type: Literal["leave_room"]


class TakeSeat(_Msg):
    type: Literal["take_seat"]
    seat: int = Field(ge=0, le=5)


class LeaveSeat(_Msg):
    type: Literal["leave_seat"]


class UpdateConfig(_Msg):
    type: Literal["update_config"]
    config: RoomConfig


class StartMatch(_Msg):
    type: Literal["start_match"]


class Intent(_Msg):
    type: Literal["intent"]
    match_id: uuid.UUID
    expected_version: int = Field(ge=0)
    action: dict[str, Any] = Field(max_length=4)


class JoinRun(_Msg):
    type: Literal["join_run"]


class RunActionMsg(_Msg):
    type: Literal["run_action"]
    expected_version: int = Field(ge=0)
    action: dict[str, Any] = Field(max_length=4)


class PauseMatch(_Msg):
    type: Literal["pause_match"]


class ResumeMatch(_Msg):
    type: Literal["resume_match"]


class CloseRoom(_Msg):
    type: Literal["close_room"]


class Ping(_Msg):
    type: Literal["ping"]


AnyMessage = (
    JoinRoom
    | LeaveRoom
    | TakeSeat
    | LeaveSeat
    | UpdateConfig
    | StartMatch
    | Intent
    | JoinRun
    | RunActionMsg
    | PauseMatch
    | ResumeMatch
    | CloseRoom
    | Ping
)
client_message: TypeAdapter[AnyMessage] = TypeAdapter(
    Annotated[AnyMessage, Field(discriminator="type")]
)
