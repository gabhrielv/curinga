"""Matches remember their rules version; replays, recovery and the verify CLI refuse old ones."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import update

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import Match
from app.db.repositories import rooms as repo
from app.engine.version import RULES_VERSION
from app.scripts import verify as verify_cli
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.replays import build_replay, verify_match
from app.services.room_config import BlackjackRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from tests.integration.test_realtime import FakeConnection, make_user, play_out


async def _finished(app: FastAPI, rooms: RoomService, name: str) -> RoomRuntime:
    host = await make_user(app, name)
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    return room


async def _age(app: FastAPI, room: RoomRuntime) -> None:
    """Pretend the match was played before F2 (rules version 1)."""
    assert room.match is not None
    async with app.state.db.session() as session:
        await session.execute(
            update(Match).where(Match.id == room.match.id).values(rules_version=1)
        )
        await session.commit()


async def test_a_new_match_records_the_current_rules(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room = await _finished(app, rooms, "rules_new")
    assert room.match is not None
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.rules_version == RULES_VERSION == 4
    assert (await verify_match(app.state.db, room.match.id)).message == "verificado"


async def test_an_old_match_refuses_its_replay_with_a_clear_message(
    app: FastAPI, services: Any, client: AsyncClient
) -> None:
    rooms, _ = services
    room = await _finished(app, rooms, "rules_old")
    await _age(app, room)
    assert room.match is not None
    with pytest.raises(AppError) as exc:
        await build_replay(app.state.db, room.match.id)
    assert exc.value.code == "REPLAY_OUTDATED"
    r = await client.get(f"/api/replays/{room.match.id}", headers={"Accept-Language": "pt-BR"})
    assert r.status_code == 409
    assert r.json() == {
        "error": {"REPLAY_OUTDATED": {"message": "Replay indisponível: regras antigas."}}
    }
    result = await verify_match(app.state.db, room.match.id)
    assert not result.ok and result.message == "replay indisponível: regras antigas"


async def test_recovery_ends_a_running_match_played_under_old_rules(
    app: FastAPI, services: Any, fast: Settings
) -> None:
    rooms, _ = services
    host = await make_user(app, "rules_boot")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    async with room.lock:
        room.cancel_tasks()
        await _age(app, room)
        matches2 = MatchService(app.state.db, fast)
        rooms2 = RoomService(app.state.db, fast, RoomRegistry(), matches2)
        try:
            assert await recover(rooms2, matches2) >= 1
            again = rooms2.registry.by_id(room.id)
            assert again is not None and again.match is None and not again.closed
            async with app.state.db.session() as session:
                row = await repo.get_match(session, match.id)
            assert row is not None and row.status == "aborted"
        finally:
            for other in rooms2.registry.all():
                other.cancel_tasks()


async def test_the_verify_cli_reports_and_exits(
    app: FastAPI,
    services: Any,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    rooms, _ = services
    room = await _finished(app, rooms, "rules_cli")
    assert room.match is not None
    monkeypatch.setattr(verify_cli, "get_settings", lambda: settings)
    assert await verify_cli.run(room.match.id) == 0
    assert capsys.readouterr().out.strip() == "verificado"
    await _age(app, room)
    assert await verify_cli.run(room.match.id) == 1
    assert capsys.readouterr().out.strip() == "replay indisponível: regras antigas"
    assert verify_cli.main(["not-a-uuid"]) == 2


async def test_a_match_stopped_before_the_end_says_so_instead_of_waiting(
    app: FastAPI, services: Any, client: AsyncClient
) -> None:
    rooms, _ = services
    host = await make_user(app, "rules_closed")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    assert room.match is not None
    match_id = room.match.id
    await rooms.close(conn, host)  # the host closes the room mid-match: the match is aborted
    r = await client.get(f"/api/replays/{match_id}", headers={"Accept-Language": "pt-BR"})
    assert r.status_code == 409
    assert r.json() == {
        "error": {
            "REPLAY_ABORTED": {
                "message": "Essa partida foi interrompida antes do fim e não tem replay."
            }
        }
    }
    result = await verify_match(app.state.db, match_id)
    assert not result.ok
    assert result.message == "a partida foi interrompida antes do fim e não tem replay"
