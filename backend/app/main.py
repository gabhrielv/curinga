from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import auth, health, me, rooms, runs
from app.core.config import Settings, get_settings
from app.core.errors import install_error_handlers
from app.core.ratelimit import Limits
from app.db.session import Database
from app.db.store import SqlStore
from app.services import maintenance
from app.services.analysis import AnalysisService
from app.services.bots import BotRunner
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.rooms import RoomService
from app.services.runs import RunService
from app.services.runtime import RoomRegistry
from app.services.sockets import SessionSockets
from app.ws import endpoint


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(level=logging.INFO)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Rooms and running matches come back from the event log; timers restart in full.
        await app.state.bots.warm()
        app.state.analysis.start()
        await recover(app.state.rooms, app.state.matches)
        housekeeping = asyncio.create_task(maintenance.run_forever(app.state.db, settings))
        yield
        housekeeping.cancel()
        for host in (*app.state.rooms.registry.all(), *app.state.runs.registry.all()):
            host.cancel_tasks()
        await app.state.analysis.stop()
        await app.state.bots.close()
        await app.state.db.dispose()

    # Production serves no API docs: the schema is exported at build time (scripts/export_openapi).
    docs = settings.environment != "prod"
    app = FastAPI(
        title="Curinga API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.state.settings = settings
    app.state.db = Database(settings.database_url)
    app.state.store = SqlStore(app.state.db)
    app.state.limits = Limits(settings)
    app.state.sockets = SessionSockets()
    app.state.bots = BotRunner.from_settings(settings)
    app.state.analysis = AnalysisService(app.state.store, settings, app.state.bots)
    app.state.matches = MatchService(app.state.store, settings, app.state.bots, app.state.analysis)
    app.state.rooms = RoomService(app.state.store, settings, RoomRegistry(), app.state.matches)
    app.state.runs = RunService(app.state.store, settings, app.state.matches)
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(me.router)
    app.include_router(rooms.router)
    app.include_router(runs.router)
    app.include_router(endpoint.router)
    return app


app = create_app()
