from __future__ import annotations

import os
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AsyncExitStack
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import make_url, text

from app.core.config import Settings
from app.core.ratelimit import Limits
from app.db.base import Base
from app.main import create_app

TEST_DB = os.environ.get(
    "CURINGA_TEST_DATABASE_URL", "postgresql+asyncpg://curinga:curinga@localhost:5433/curinga_test"
)
ORIGIN = "https://localhost"

# The fixtures drop and truncate every table: never run against a dev or production database.
if not (make_url(TEST_DB).database or "").endswith("_test"):
    pytest.exit("CURINGA_TEST_DATABASE_URL: the database name must end with _test", returncode=4)


@pytest.fixture(scope="session")
def settings() -> Settings:
    return Settings(
        environment="test",
        database_url=TEST_DB,
        allowed_origins=[ORIGIN],
        cookie_secure=True,
        bot_workers=0,  # bots think inline: fast, and one process to reason about
        stockfish_path="",  # our own chess AI; the Stockfish tests start their own engine
    )


@pytest.fixture(scope="session")
async def app(settings: Settings) -> AsyncIterator[FastAPI]:
    application = create_app(settings)
    async with application.state.db.engine.begin() as conn:
        # A fresh schema, not drop_all: tables left by a branch with other models would linger.
        await conn.execute(text("DROP SCHEMA public CASCADE"))
        await conn.execute(text("CREATE SCHEMA public AUTHORIZATION pg_database_owner"))
        await conn.execute(text("GRANT USAGE ON SCHEMA public TO PUBLIC"))
        await conn.execute(text("COMMENT ON SCHEMA public IS 'standard public schema'"))
        await conn.run_sync(Base.metadata.create_all)
    yield application
    await application.state.db.dispose()


@pytest.fixture(autouse=True)
async def clean_db(request: pytest.FixtureRequest) -> AsyncIterator[None]:
    if "app" not in request.fixturenames:
        yield
        return
    application = request.getfixturevalue("app")
    application.state.limits = Limits(application.state.settings)  # each test starts unthrottled
    yield
    for room in application.state.rooms.registry.all():  # no timer or bot outlives its test
        room.cancel_tasks()
        application.state.rooms.registry.remove(room)
    for run in application.state.runs.registry.all():
        run.cancel_tasks()
        application.state.runs.registry.remove(run)
    tables = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
    if not tables:
        return
    async with application.state.db.engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} CASCADE"))


def _client(app: FastAPI, host: str = "127.0.0.1") -> AsyncClient:
    transport = ASGITransport(app=app, raise_app_exceptions=False, client=(host, 50000))
    return AsyncClient(
        transport=transport, base_url="https://testserver", headers={"Origin": ORIGIN}
    )


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with _client(app) as c:
        yield c


MakeApp = Callable[..., FastAPI]
MakeClient = Callable[..., Awaitable[AsyncClient]]


@pytest.fixture
async def make_app(app: FastAPI, settings: Settings) -> AsyncIterator[MakeApp]:
    """Builds another app on the test database with some settings overridden (e.g. limits)."""
    made: list[FastAPI] = []

    def make(**overrides: Any) -> FastAPI:
        made.append(create_app(settings.model_copy(update=overrides)))
        return made[-1]

    yield make
    for application in made:
        await application.state.db.dispose()


@pytest.fixture
async def make_client(app: FastAPI) -> AsyncIterator[MakeClient]:
    """Opens another browser: its own cookie jar, talking to `target` (default: the shared app)
    from the client address `host`."""
    async with AsyncExitStack() as stack:

        async def make(target: FastAPI | None = None, host: str = "127.0.0.1") -> AsyncClient:
            return await stack.enter_async_context(_client(target or app, host))

        yield make
