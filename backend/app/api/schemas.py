from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Username = Field(pattern=r"^[A-Za-z0-9_]{3,20}$")
Password = Field(min_length=8, max_length=128)


class CredentialsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Username
    password: str = Password


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=20)
    password: str = Field(min_length=1, max_length=128)


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    crt: bool | None = None
    volume: float | None = Field(default=None, ge=0, le=1)
    reduced_motion: bool | None = None


class MePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    locale: Literal["pt-BR", "en"] | None = None
    settings: SettingsIn | None = None


class MeOut(BaseModel):
    id: uuid.UUID
    username: str
    is_guest: bool
    locale: str
    settings: dict[str, Any]
