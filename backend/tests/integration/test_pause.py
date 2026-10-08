"""The pause (spec §6, Pausa): a seated player stops the table's clocks and bots, and anyone seated
resumes it. Against bots it is unlimited; with friends each pauses three times a match, and the
table resumes on its own. It never reaches the match log, so recovery and the seed check stay
the same."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.core.errors import AppError
from app.services.room_config import PokerRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRuntime
from tests.integration.test_realtime import FakeConnection, eventually, make_user
from tests.integration.test_realtime import services as services  # the fixture


@pytest.fixture
def fast(settings: Settings) -> Settings:
    return settings.model_copy(
        update={
            "bet_seconds": 0.2,
            "turn_seconds": 0.2,
            "reconnect_grace_seconds": 0.05,
            "bot_delay_seconds": 0.0,
            "room_idle_seconds": 60,
            "send_timeout_seconds": 0.2,
            "pause_auto_resume_seconds": 0.4,
        }
    )


async def solo_table(
    app: FastAPI, rooms: RoomService, name: str
) -> tuple[RoomRuntime, FakeConnection, Any, str]:
    """Me against two bots, the match running; the room's token lets a watcher in."""
    me = await make_user(app, name)
    room, token = await rooms.create(me, PokerRoomConfig(seats=3, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, me, token)
    await rooms.take_seat(conn, me, 0)
    await rooms.start_match(conn, me)
    return room, conn, me, token


async def test_a_pause_stops_clocks_and_bots_until_resumed(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, _ = await solo_table(app, rooms, "solo_1")
    await rooms.pause(conn, me)
    assert room.match is not None
    version = room.match.version
    state = conn.last("room_state")
    assert state is not None and state["room"]["paused"] == {
        "by": str(me.id),
        "name": me.username,
        "resume_in": None,
    }
    await asyncio.sleep(0.6)  # three turns' worth of time: no timeout, no bot move
    assert room.match.version == version
    await rooms.resume(conn, me)
    assert conn.last("room_state")["room"]["paused"] is None  # type: ignore[index]
    await eventually(lambda: room.match is not None and room.match.version > version)


async def test_the_clock_keeps_what_it_had_left(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    _, conn, me, _ = await solo_table(app, rooms, "solo_2")
    await eventually(lambda: "0" in (conn.last("match_view") or {}).get("deadlines", {}))
    await rooms.pause(conn, me)
    frozen = conn.last("match_view")["deadlines"]["0"]  # type: ignore[index]
    await asyncio.sleep(0.3)
    await rooms.resume(conn, me)
    view = conn.last("match_view")
    assert view is not None and view["deadlines"]["0"] == pytest.approx(frozen, abs=0.05)


async def test_nothing_is_played_while_paused(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, _ = await solo_table(app, rooms, "solo_3")
    await rooms.pause(conn, me)
    assert room.match is not None
    with pytest.raises(AppError) as err:
        await rooms.submit(conn, me, room.match.id, room.match.version, {"kind": "fold"})
    assert err.value.code == "GAME_PAUSED"


async def test_one_pause_at_a_time_and_only_what_is_paused_resumes(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    _, conn, me, _ = await solo_table(app, rooms, "solo_4")
    with pytest.raises(AppError) as err:
        await rooms.resume(conn, me)
    assert err.value.code == "NOT_PAUSED"
    await rooms.pause(conn, me)
    with pytest.raises(AppError) as err:
        await rooms.pause(conn, me)
    assert err.value.code == "ALREADY_PAUSED"


async def test_against_bots_the_pauses_never_run_out(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    _, conn, me, _ = await solo_table(app, rooms, "solo_5")
    for _ in range(5):
        await rooms.pause(conn, me)
        await rooms.resume(conn, me)


async def test_only_a_seated_player_pauses(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    _, _, _, token = await solo_table(app, rooms, "solo_6")
    watcher = await make_user(app, "watcher_6")
    w_conn = FakeConnection()
    await rooms.join(w_conn, watcher, token)
    with pytest.raises(AppError) as err:
        await rooms.pause(w_conn, watcher)
    assert err.value.code == "FORBIDDEN"


async def test_with_friends_each_pauses_three_times_and_the_table_resumes_alone(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "host_p"), await make_user(app, "friend_p")
    room, token = await rooms.create(host, PokerRoomConfig(seats=3, events_mode="off"))
    c_host, c_friend = FakeConnection(), FakeConnection()
    await rooms.join(c_host, host, token)
    await rooms.join(c_friend, friend, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)

    await rooms.pause(c_host, host)
    paused = c_friend.last("room_state")["room"]["paused"]  # type: ignore[index]
    assert paused["name"] == host.username and 0 < paused["resume_in"] <= 0.4
    await rooms.resume(c_friend, friend)  # anyone seated resumes
    await rooms.pause(c_host, host)
    await eventually(lambda: room.pause is None, timeout=2)  # back on its own
    await rooms.pause(c_host, host)
    await rooms.resume(c_host, host)
    with pytest.raises(AppError) as err:
        await rooms.pause(c_host, host)
    assert err.value.code == "PAUSE_LIMIT"
    await rooms.pause(c_friend, friend)  # the friend still has theirs


async def test_a_new_match_starts_unpaused_with_every_pause_back(
    app: FastAPI, services: Any
) -> None:
    rooms, matches = services
    room, conn, me, _ = await solo_table(app, rooms, "solo_7")
    await rooms.pause(conn, me)
    assert room.pause is not None
    await matches.abort(room)
    assert room.pause is None
