"""Chess rooms (spec F3 §3, §7.1): a match against the AI to the end, the server's chess clock
(each move timed by the server, the flag, the pause, a restart), abandonment and the rematch's
colours."""

from __future__ import annotations

import asyncio
import random
from typing import Any

import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.config import Settings
from app.db.models import User
from app.db.repositories import rooms as repo
from app.engine.chess.board import WHITE
from app.services.matches import MatchService
from app.services.options import CLOCKS
from app.services.recovery import recover
from app.services.room_config import ChessRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from app.services.verification import verify_match
from tests.integration.test_realtime import FakeConnection, eventually, make_user


async def seated(
    app: FastAPI, rooms: RoomService, name: str, config: ChessRoomConfig, *, friend: bool = False
) -> tuple[RoomRuntime, FakeConnection, User, tuple[FakeConnection, User] | None]:
    """A chess room with me on seat 0 and, if asked, a friend on seat 1 (else the AI)."""
    me = await make_user(app, name)
    room, token = await rooms.create(me, config)
    conn = FakeConnection()
    await rooms.join(conn, me, token)
    await rooms.take_seat(conn, me, 0)
    other = None
    if friend:
        mate, c_mate = await make_user(app, f"{name}_f"), FakeConnection()
        await rooms.join(c_mate, mate, token)
        await rooms.take_seat(c_mate, mate, 1)
        other = (c_mate, mate)
    await rooms.start_match(conn, me)
    return room, conn, me, other


def my_turn(room: RoomRuntime, seat: int) -> bool:
    """Whether the seat has something to do now: a move, a choice, or a card that saves it."""
    match = room.match
    if match is None or match.finished:
        return False
    legal = match.adapter.rules.legal_actions(match.state, seat)
    return any(kind in legal for kind in ("move", "choose", "play_card"))


async def act(
    rooms: RoomService, room: RoomRuntime, conn: FakeConnection, user: User, rng: random.Random
) -> None:
    """Anything a client may send on my turn: every card as soon as it can be played, on squares
    the view offers, then an offer or a move."""
    match = room.match
    assert match is not None
    seat = match.seat_of(user.id)
    assert seat is not None
    me = match.adapter.rules.view(match.state, seat)["you"]
    if me["offers"]:
        payload = {"kind": "choose", "index": rng.randrange(len(me["offers"]))}
    elif me["playable_cards"]:
        index = rng.choice(me["playable_cards"])
        need = me["needs"][index]
        squares = (
            rng.sample(need["options"], need["count"])
            if need["sets"] is None
            else rng.choice(need["sets"])
        )
        payload = {"kind": "play_card", "index": index, "squares": squares}
    elif "end_turn" in me["legal"] and rng.random() < 0.5:
        payload = {"kind": "end_turn"}
    else:
        return await move(rooms, room, conn, user, rng)
    await rooms.submit(conn, user, match.id, match.version, payload)


async def move(
    rooms: RoomService,
    room: RoomRuntime,
    conn: FakeConnection,
    user: User,
    rng: random.Random,
    **extra: Any,
) -> None:
    """One of my legal moves, as the client sends it."""
    match = room.match
    assert match is not None
    seat = match.seat_of(user.id)
    assert seat is not None
    choice = rng.choice(match.adapter.rules.view(match.state, seat)["you"]["moves"])
    payload = {"kind": "move", "from": choice["from"], "to": choice["to"], **extra}
    if choice["promotion"]:
        payload["promotion"] = choice["promotion"][0]
    await rooms.submit(conn, user, match.id, match.version, payload)


async def logged(app: FastAPI, room: RoomRuntime) -> list[Any]:
    assert room.match is not None
    async with app.state.db.session() as session:
        return list(await repo.actions(session, room.match.id))


async def test_a_room_against_the_ai_plays_to_the_end(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    config = ChessRoomConfig(ai_level="beginner", events_mode="random", clock="5+3")
    room, conn, me, _ = await seated(app, rooms, "ch_full", config)
    rng = random.Random(1)
    while room.match is not None and not room.match.finished:
        await eventually(lambda: my_turn(room, 0) or bool(room.match and room.match.finished))
        if my_turn(room, 0):
            await act(rooms, room, conn, me, rng)
    assert room.match is not None
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"]
    assert (await verify_match(app.state.db, room.match.id)).ok
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.game == "chess"
    assert [seat.get("bot_style") for seat in row.seats] == [None, "beginner"]


async def test_the_server_times_each_move_and_ignores_a_client_s_time(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    config = ChessRoomConfig(events_mode="off", clock="5+3")
    room, conn, me, _ = await seated(app, rooms, "ch_time", config)
    await eventually(lambda: my_turn(room, 0))
    view = conn.last("match_view")
    assert view is not None and isinstance(view["clock_started_at"], int)
    await asyncio.sleep(0.2)
    await move(rooms, room, conn, me, random.Random(2), elapsed_ms=1)  # a client's claim, ignored
    mine = [row.action for row in await logged(app, room) if row.actor == f"user:{me.id}"]
    assert 200 <= mine[-1]["elapsed_ms"] < 2000
    assert room.match is not None
    assert room.match.state.clocks[0] == 300_000 - mine[-1]["elapsed_ms"] + 3_000
    bots = [row.action for row in await logged(app, room) if row.actor == "bot"]
    assert all(action["elapsed_ms"] >= 1 for action in bots)  # the AI's thinking is on its clock


async def test_the_flag_falls_when_my_time_runs_out(
    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(CLOCKS, "5+3", (1, 0))  # one second each
    rooms, _ = services
    config = ChessRoomConfig(clock="5+3", ai_level="beginner")
    room, conn, _, _ = await seated(app, rooms, "ch_flag", config)
    await eventually(lambda: bool(room.match and room.match.finished), timeout=5)
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"] == "time"
    flag = (await logged(app, room))[-1]
    assert flag.actor == "system" and flag.action["kind"] == "flag"
    assert flag.action["elapsed_ms"] >= 1000


async def test_a_match_between_two_people_with_their_cards_verifies(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    config = ChessRoomConfig(events_mode="random", clock="none")
    room, conn, me, other = await seated(app, rooms, "ch_cards", config, friend=True)
    assert other is not None and room.match is not None
    rng, players = random.Random(5), ((conn, me), other)
    for _ in range(80):
        if room.match.finished:
            break
        seat = room.match.adapter.rules.pending_seats(room.match.state)[0]
        await act(rooms, room, *players[seat], rng)
    if not room.match.finished:
        await rooms.submit(conn, me, room.match.id, room.match.version, {"kind": "resign"})
    await eventually(lambda: bool(room.match and room.match.finished))
    kinds = [row.action["kind"] for row in await logged(app, room)]
    assert kinds.count("play_card") >= 2
    assert (await verify_match(app.state.db, room.match.id)).message == "verificado"


async def test_a_chess_room_deals_both_sides_the_same(app: FastAPI, services: Any) -> None:
    """Wave 1 spec §12.1: two cards each at the start, the AI too; nothing carries into the
    rematch, and no card with the chaos off."""
    rooms, _ = services
    room, _, _, _ = await seated(app, rooms, "ch_hand_ai", ChessRoomConfig())
    assert room.match is not None
    assert [len(hand) for hand in room.match.state.hands] == [2, 2]
    room, _, _, other = await seated(app, rooms, "ch_hand_fr", ChessRoomConfig(), friend=True)
    assert other is not None and room.match is not None
    assert [len(hand) for hand in room.match.state.hands] == [2, 2]
    await rooms.submit(*other, room.match.id, room.match.version, {"kind": "resign"})
    await eventually(lambda: bool(room.match and room.match.finished))
    assert all(hand == () for hand in room.hands.values())
    off, _, _, _ = await seated(app, rooms, "ch_hand_off", ChessRoomConfig(events_mode="off"))
    assert off.match is not None and off.match.state.hands == ((), ())


def test_a_chess_room_plays_its_chaos_on_or_off_only() -> None:
    for mode in ("draft", "chosen"):
        with pytest.raises(ValidationError):
            ChessRoomConfig(
                events_mode=mode, chosen_events=("chess.lava",) if mode == "chosen" else ()
            )


async def test_a_pause_stops_my_chess_clock(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, _ = await seated(app, rooms, "ch_pause", ChessRoomConfig(events_mode="off"))
    await eventually(lambda: my_turn(room, 0))
    await rooms.pause(conn, me)
    await asyncio.sleep(0.4)
    await rooms.resume(conn, me)
    await move(rooms, room, conn, me, random.Random(3))
    mine = [row.action for row in await logged(app, room) if row.actor == f"user:{me.id}"]
    assert mine[-1]["elapsed_ms"] < 300  # the paused time is not on my clock


async def test_a_player_who_stays_away_loses_by_abandonment(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, _, other = await seated(
        app, rooms, "ch_gone", ChessRoomConfig(events_mode="off"), friend=True
    )
    assert other is not None
    await rooms.leave(*other)  # the grace is 0.05 s in these tests (spec: 90 s)
    await eventually(lambda: bool(room.match and room.match.finished))
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"] == "forfeit"
    assert over["result"]["winners"] == [0]


async def test_a_rematch_gives_white_to_whoever_played_black(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, other = await seated(
        app, rooms, "ch_colors", ChessRoomConfig(events_mode="off"), friend=True
    )
    assert other is not None and room.match is not None
    first = room.match.state.colors
    await rooms.submit(conn, me, room.match.id, room.match.version, {"kind": "resign"})
    await rooms.start_match(conn, me)
    assert room.match.state.colors == (first[1], first[0])
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None
    white = room.match.state.colors.index(WHITE)
    assert [bool(seat.get("white")) for seat in row.seats] == [s == white for s in (0, 1)]


async def test_a_restart_resumes_the_clock_without_charging_the_downtime(
    app: FastAPI, services: Any, fast: Settings
) -> None:
    rooms, _ = services
    room, _, me, _ = await seated(app, rooms, "ch_boot", ChessRoomConfig(events_mode="off"))
    await eventually(lambda: my_turn(room, 0))
    assert room.match is not None
    left = room.match.state.clocks[0]
    room.cancel_tasks()
    await asyncio.sleep(0.4)  # the server is down
    slow = fast.model_copy(update={"reconnect_grace_seconds": 60})  # nobody has reconnected yet
    matches2 = MatchService(app.state.store, slow, app.state.bots)
    rooms2 = RoomService(app.state.store, slow, RoomRegistry(), matches2)
    try:
        await recover(rooms2, matches2)
        again = rooms2.registry.by_id(room.id)
        assert again is not None and again.match is not None and again.turn is not None
        assert again.match.state.clocks[0] == left
        async with again.lock:
            await matches2.submit(
                again,
                me.id,
                again.match.id,
                again.match.version,
                {"kind": "move", **_first_move(again)},
            )
        mine = [row.action for row in await logged(app, again) if row.actor == f"user:{me.id}"]
        assert mine[-1]["elapsed_ms"] < 300
    finally:
        for other in rooms2.registry.all():
            other.cancel_tasks()


def _first_move(room: RoomRuntime) -> dict[str, Any]:
    assert room.match is not None
    choice = room.match.adapter.rules.view(room.match.state, 0)["you"]["moves"][0]
    return {"from": choice["from"], "to": choice["to"]}
