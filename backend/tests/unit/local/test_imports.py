"""The browser downloads neither a web framework nor a database: the services have to load, and
their configs to be read, without them."""

from __future__ import annotations

import subprocess
import sys

FORBIDDEN = (
    "fastapi",
    "starlette",
    "sqlalchemy",
    "asyncpg",
    "pydantic",
    "pydantic_settings",
    "argon2",
    "multiprocessing",  # there are no processes there
)
PROGRAM = f"""
import sys
import app.local.config, app.local.game
import app.services.analysis, app.services.bots, app.services.matches, app.services.recovery
import app.services.rooms, app.services.runs
from app.services.games import setup_state
from app.services.bots import BotRunner

BotRunner(0)
seats = [{{"kind": "user"}}, {{"kind": "bot"}}]
for game in ("blackjack", "poker", "chess"):
    setup_state(game, {{"game": game}}, seats, bytes(16))
print(*sorted({{name.split(".")[0] for name in sys.modules}} & set({FORBIDDEN!r})))
"""


def test_the_services_load_without_the_server_s_libraries() -> None:
    done = subprocess.run(
        [sys.executable, "-c", PROGRAM], capture_output=True, text=True, check=False
    )
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == ""
