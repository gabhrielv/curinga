"""How the services run in the browser. The values are the server's defaults."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class LocalSettings:
    bet_seconds: float = 20
    turn_seconds: float = 30
    bot_delay_seconds: float = 0.7
    reconnect_grace_seconds: float = 90
    room_idle_seconds: float = 600
    max_room_members: int = 24
    max_tabs_per_member: int = 4
    send_timeout_seconds: float = 2
    pauses_per_player: int = 3
    pause_auto_resume_seconds: float = 120
    chess_review_budget: int = 5_000
    stockfish_movetime_ms: int = 300
