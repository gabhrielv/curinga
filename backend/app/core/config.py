from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import PositiveInt
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="CURINGA_", env_file=".env", extra="ignore")

    environment: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://curinga:curinga@localhost:5433/curinga"
    allowed_origins: list[str] = ["http://localhost:5173", "https://localhost"]
    cookie_secure: bool = True
    session_ttl_days: int = 30
    guest_ttl_days: int = 30
    # Rate limits per client (an IPv4 address or an IPv6 /64). Raise them with CURINGA_* env vars
    # for E2E runs or for friends playing behind one NAT.
    login_attempts_per_user_per_minute: PositiveInt = 5  # per client + username
    login_attempts_per_client_per_minute: PositiveInt = 20  # per client, any username
    signups_per_hour: PositiveInt = 3  # registrations and guest upgrades
    guests_per_hour: PositiveInt = 10


@lru_cache
def get_settings() -> Settings:
    return Settings()
