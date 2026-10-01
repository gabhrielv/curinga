from __future__ import annotations

import os
from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import make_url, text

from app.core.config import Settings
from app.core.ratelimit import login_limiter, room_limiter, signup_limiter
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
    )


@pytest.fixture(scope="session")
async def app(settings: Settings):  # type: ignore[no-untyped-def]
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
    login_limiter.reset()
    signup_limiter.reset()
    room_limiter.reset()
    if "app" not in request.fixturenames:
        yield
        return
    application = request.getfixturevalue("app")
    yield
    tables = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
    if not tables:
        return
    async with application.state.db.engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
async def client(app) -> AsyncIterator[AsyncClient]:  # type: ignore[no-untyped-def]
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(
        transport=transport, base_url="https://testserver", headers={"Origin": ORIGIN}
    ) as c:
        yield c
