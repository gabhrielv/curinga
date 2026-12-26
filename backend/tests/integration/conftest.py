from __future__ import annotations

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.models import User
from app.services.matches import MatchService
from app.services.runs import RunService
from tests.integration.run_service_helpers import begin_with, seed_with
from tests.integration.test_realtime import fast, make_user, services

__all__ = ["fast", "services"]


@pytest.fixture
async def runs(app: FastAPI, fast: Settings) -> AsyncIterator[RunService]:
    matches = MatchService(app.state.store, fast, app.state.bots)
    service = RunService(app.state.store, fast, matches)
    yield service
    for host in service.registry.all():
        host.cancel_tasks()


@pytest.fixture
async def ana(app: FastAPI) -> User:
    return await make_user(app, "ana_run")


@pytest.fixture
def chess_first(monkeypatch: pytest.MonkeyPatch) -> bytes:
    """Every run begins with a chess fight on its first floor, whose first move is mine."""
    return begin_with(monkeypatch, seed_with("chess", first=True))
