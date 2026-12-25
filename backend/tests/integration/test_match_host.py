"""A match runs for a host: a room, or a solo run's fight (F4 plan, Task 11). A host says whether
its matches have clocks, whether a bot stands in for who leaves, when its bots may move, and what
the end of a match writes besides the result."""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass, field
from typing import Any, ClassVar

import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.db.repositories import rooms as repo
from app.engine.blackjack.state import BlackjackConfig, EventsMode
from app.engine.core.types import Outcome
from app.services.games import BLACKJACK
from app.services.host import LiveMatch, MatchHost, MatchRow, SeatSlot
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.room_config import ChessRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from tests.integration.test_realtime import FakeConnection, eventually, make_user

ME = uuid.uuid4()
SEED = bytes(range(16))


@dataclass(eq=False, kw_only=True)
class Table(MatchHost):
    """The least a host can be."""

    timed: ClassVar[bool] = False
    stands_in: ClassVar[bool] = False
    pauses: ClassVar[bool] = False
    open_door: bool = True
    broken: bool = False
    ended: list[tuple[uuid.UUID, tuple[int, ...], str | None]] = field(default_factory=list)

    def bots_may_move(self) -> bool:
        return self.open_door

    async def over(self, session: AsyncSession, match: LiveMatch, outcome: Outcome) -> None:
        row = await repo.get_match(session, match.id)
        self.ended.append((match.id, outcome.winners, row.status if row else None))
        if self.broken:
            raise RuntimeError("the debt was not written")


@dataclass(eq=False, kw_only=True)
class TimedTable(Table):
    timed: ClassVar[bool] = True
    stands_in: ClassVar[bool] = True


@pytest.fixture
def matches(app: FastAPI, fast: Settings) -> MatchService:
    return MatchService(app.state.db, fast, app.state.bots)


async def seated(matches: MatchService, host: MatchHost, *, last: bool = False) -> FakeConnection:
    """Me and a bot at a one-round table, each with a bet to make; ``last``: I play after it."""
    conn = FakeConnection()
    host.members[ME] = {conn}
    host.names[ME] = "me"
    seats = [
        SeatSlot(kind="user", name="me", holder=f"user:{ME}", user_id=ME),
        SeatSlot(kind="bot", name="rival", holder="bot:1", lobby_index=1),
    ]
    if last:
        seats.reverse()
    config = BlackjackConfig(seats=2, total_rounds=1, events_mode=EventsMode.OFF)
    async with host.lock:
        await matches.open(host, BLACKJACK, config, seats, SEED, MatchRow(config={"rounds": 1}))
    return conn


async def play(matches: MatchService, host: MatchHost) -> None:
    """I bet and stand until the match is over."""
    for _ in range(200):
        async with host.lock:
            match = host.running_match()
            if match is None:
                return
            seat = match.seat_of(ME)
            assert seat is not None
            view = match.adapter.rules.view(match.state, seat)
            legal = view["you"]["legal"]
            action: dict[str, Any] | None = None
            if "bet" in legal:
                action = {"kind": "bet", "amount": 10}
            elif "stand" in legal:
                action = {"kind": "stand"}
            if action is not None:
                await matches.submit(host, ME, match.id, match.version, action)
        await asyncio.sleep(0.01)
    raise AssertionError("the match never ended")


async def test_a_host_without_clocks_starts_no_timer_and_sends_no_deadline(
    matches: MatchService,
) -> None:
    host = Table()
    conn = await seated(matches, host)
    assert host.timer_task is None and host.deadlines == {} and host.turn is None
    view = conn.last("match_view")
    assert view is not None and view["seat"] == 0
    assert view["deadlines"] == {} and view["clock_started_at"] is None
    await asyncio.sleep(matches.settings.bet_seconds + 0.1)
    match = host.running_match()
    assert match is not None and match.adapter.rules.pending_seats(match.state) == (0,)  # my bet


async def test_a_host_with_clocks_times_the_seat_out(matches: MatchService) -> None:
    host = TimedTable()
    conn = await seated(matches, host)
    view = conn.last("match_view")
    assert host.timer_task is not None and view is not None and "0" in view["deadlines"]
    match = host.match
    assert match is not None
    await eventually(lambda: match.version >= 2)
    host.cancel_tasks()


async def test_nobody_stands_in_for_who_leaves_a_run(matches: MatchService) -> None:
    host = Table()
    await seated(matches, host)
    async with host.lock:
        host.members.clear()
        matches.on_disconnect(host, ME)
    await asyncio.sleep(matches.settings.reconnect_grace_seconds + 0.1)
    assert host.disconnect_tasks == {}
    assert host.match is not None and not host.match.seats[0].bot_controlled


async def test_bots_wait_for_the_host_and_go_on_after(matches: MatchService) -> None:
    host = Table(open_door=False)
    await seated(matches, host)
    await asyncio.sleep(0.1)
    match = host.match
    assert match is not None and match.version == 0 and host.bot_task is None
    host.open_door = True
    async with host.lock:
        await matches.after_change(host)
    await eventually(lambda: match.version == 1)


async def test_a_bot_already_waiting_to_move_does_not_when_the_door_closes(
    app: FastAPI, fast: Settings
) -> None:
    slow = fast.model_copy(update={"bot_delay_seconds": 0.1})
    matches = MatchService(app.state.db, slow, app.state.bots)
    host = Table()
    await seated(matches, host)
    assert host.bot_task is not None
    host.open_door = False
    await asyncio.sleep(0.3)
    assert host.match is not None and host.match.version == 0


async def test_the_end_is_told_once_in_the_transaction_of_the_result(
    app: FastAPI, matches: MatchService
) -> None:
    host = Table()
    conn = await seated(matches, host)
    await play(matches, host)
    match = host.match
    assert match is not None and match.finished
    # it saw the result already written, before anybody else could
    assert [(told, status) for told, _, status in host.ended] == [(match.id, "finished")]
    assert conn.last("match_over") is not None
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
    assert row is not None and row.status == "finished" and row.room_id is None
    assert row.config == {"rounds": 1} and row.seed == SEED


async def test_an_error_at_the_end_leaves_the_match_unfinished(
    app: FastAPI, matches: MatchService
) -> None:
    host = Table(broken=True)
    conn = await seated(matches, host, last=True)  # the last move is mine: I hear the error
    with pytest.raises(RuntimeError):
        await play(matches, host)
    match = host.match
    assert match is not None and not match.finished and conn.last("match_over") is None
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
    assert row is not None and row.status == "in_progress" and row.result is None


async def test_a_host_that_does_not_pause_refuses_it(matches: MatchService) -> None:
    host = Table()
    await seated(matches, host)
    async with host.lock:
        with pytest.raises(AppError) as refused:
            await matches.pause(host, ME)
    assert refused.value.code == "FORBIDDEN" and host.pause is None


def test_a_room_is_a_host_with_everything() -> None:
    assert issubclass(RoomRuntime, MatchHost)
    assert RoomRuntime.timed and RoomRuntime.stands_in and RoomRuntime.pauses


async def test_a_rooms_match_that_ended_without_its_result_ends_when_the_server_is_back(
    app: FastAPI, services: Any, fast: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The last action was stored and the server stopped before the result: the match used to come
    back with nothing left to play and never end."""
    rooms, _ = services
    host = await make_user(app, "host_stop")
    room, token = await rooms.create(host, ChessRoomConfig(seats=2))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match

    async def stops(*args: Any) -> None:
        raise RuntimeError("the server stopped here")

    with monkeypatch.context() as broken:
        broken.setattr(repo, "finish_match", stops)
        with pytest.raises(RuntimeError):
            await rooms.submit(conn, host, match.id, match.version, {"kind": "resign"})
    room.cancel_tasks()
    matches = MatchService(app.state.db, fast, app.state.bots)
    after = RoomService(app.state.db, fast, RoomRegistry(), matches)
    try:
        await recover(after, matches)
        back = after.registry.by_id(room.id)
        assert back is not None and back.match is not None and back.match.finished
        async with app.state.db.session() as session:
            row = await repo.get_match(session, match.id)
        assert row is not None and row.status == "finished" and row.result is not None
        assert row.result["winners"] == [1]
    finally:
        for one in after.registry.all():
            one.cancel_tasks()
