from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import NonNegativeFloat, NonNegativeInt, PositiveFloat, PositiveInt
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
    rooms_per_hour: PositiveInt = 10  # per account
    # Realtime timers, in seconds (spec §6). The client countdown is only visual.
    bet_seconds: PositiveFloat = 20
    turn_seconds: PositiveFloat = 30
    reconnect_grace_seconds: PositiveFloat = 90
    bot_delay_seconds: NonNegativeFloat = 0.7
    # Bots think in this many worker processes (spec F3 §6.4); 0 thinks inline, on the event loop
    # (tests). Stockfish plays chess positions without chaos; an empty path turns it off.
    bot_workers: NonNegativeInt = 2
    stockfish_path: str = "/usr/games/stockfish"
    stockfish_movetime_ms: PositiveInt = 300
    # The end-of-match review of chess: our search's budget per position with chaos.
    chess_review_budget: PositiveInt = 5_000
    # The pause (spec §6, Pausa): with friends the table resumes on its own after this long,
    # and each player pauses this many times a match.
    pause_auto_resume_seconds: PositiveFloat = 120
    pauses_per_player: PositiveInt = 3
    room_idle_seconds: PositiveFloat = 600
    # A client that stops reading is dropped after this long, so it cannot hold a room's lock.
    send_timeout_seconds: PositiveFloat = 2
    max_room_members: PositiveInt = 24  # the seated and those waiting for the next match
    max_tabs_per_member: PositiveInt = 4


@lru_cache
def get_settings() -> Settings:
    return Settings()
