from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Any

import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import User
from app.db.repositories import rooms as repo
from app.services.auth import AuthService
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.replays import build_replay
from app.services.room_config import BlackjackRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime


class FakeConnection:
    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []

    async def send_json(self, data: Any) -> None:
        self.sent.append(data)

    def last(self, kind: str) -> dict[str, Any] | None:
        return next((m for m in reversed(self.sent) if m["type"] == kind), None)


class StuckConnection(FakeConnection):
    """A client that stopped reading: every send blocks forever."""

    async def send_json(self, data: Any) -> None:
        await asyncio.Event().wait()


async def eventually(check: Callable[[], bool], timeout: float = 10.0) -> None:
    loop = asyncio.get_running_loop()
    end = loop.time() + timeout
    while not check():
        if loop.time() > end:
            raise AssertionError("condition not reached in time")
        await asyncio.sleep(0.01)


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
        }
    )


@pytest.fixture
async def services(app: FastAPI, fast: Settings) -> AsyncIterator[tuple[RoomService, MatchService]]:
    matches = MatchService(app.state.db, fast)
    rooms = RoomService(app.state.db, fast, RoomRegistry(), matches)
    yield rooms, matches
    for room in rooms.registry.all():  # no timer or bot outlives its test
        room.cancel_tasks()


async def make_user(app: FastAPI, name: str) -> User:
    async with app.state.db.session() as session:
        user, _ = await AuthService(session, app.state.settings).register(name, "s3nha-forte")
        return user


async def play_out(
    rooms: RoomService, room: RoomRuntime, *seated: tuple[FakeConnection, User]
) -> None:
    """Every human leaves: after the grace period bots finish the match."""
    for conn, user in seated:
        await rooms.leave(conn, user)
    await eventually(lambda: room.match is not None and room.match.finished, timeout=30)


async def test_full_match_with_bot_takeover(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "host_1"), await make_user(app, "friend_1")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=3, events_mode="draft"))
    c_host, c_friend = FakeConnection(), FakeConnection()
    await rooms.join(c_host, host, token)
    await rooms.join(c_friend, friend, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)

    view = c_friend.last("match_view")
    assert view is not None and view["seat"] == 1
    assert view["view"]["phase"] == "betting"
    assert set(view["deadlines"]) == {"0", "1"}  # both humans must bet; bots are not timed
    assert room.match is not None and room.match.seats[2].kind == "bot"

    await play_out(rooms, room, (c_host, host), (c_friend, friend))
    async with app.state.db.session() as session:
        logged = await repo.actions(session, room.match.id)
        row = await repo.get_match(session, room.match.id)
    assert [a.seq for a in logged] == list(range(1, room.match.version + 1))
    assert row is not None and row.status == "finished"

    replay = await build_replay(app.state.db, room.match.id)
    assert replay["verified"] is True
    assert len(replay["frames"]) == room.match.version + 1
    assert replay["frames"][-1]["view"]["phase"] == "over"


async def test_chaos_hands_never_leave_the_server_when_a_match_ends(
    app: FastAPI, services: Any
) -> None:
    """Decision 3: other players' chaos hands are never revealed, not even in the final result."""
    rooms, _ = services
    host = await make_user(app, "hands_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=3, events_mode="draft"))
    watcher, conn = FakeConnection(), FakeConnection()
    spectator = await make_user(app, "hands_watch")
    await rooms.join(conn, host, token)
    await rooms.join(watcher, spectator, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))

    over = watcher.last("match_over")
    assert over is not None and "hands" not in over["result"]["data"]
    assert "draft_awards" in over["result"]["data"]  # the public part stays
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
        saved_hands = await repo.room_hands(session, room.id)
    assert row is not None and row.result is not None and "hands" not in row.result["data"]
    assert set(saved_hands) == {slot.holder for slot in room.match.seats}  # kept server-side


async def test_stale_and_spectator_are_rejected(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "host_2")
    friend = await make_user(app, "friend_2")
    watcher = await make_user(app, "watch_2")
    room, token = await rooms.create(
        host, BlackjackRoomConfig(seats=2, events_mode="off", fill_with_bots=False)
    )
    ch, cf, cw = FakeConnection(), FakeConnection(), FakeConnection()
    for conn, user in ((ch, host), (cf, friend), (cw, watcher)):
        await rooms.join(conn, user, token)
    await rooms.take_seat(ch, host, 0)
    await rooms.take_seat(cf, friend, 1)
    await rooms.start_match(ch, host)
    match = room.match
    assert match is not None

    await rooms.submit(ch, host, match.id, match.version, {"kind": "bet", "amount": 10})
    with pytest.raises(AppError) as stale:
        await rooms.submit(ch, host, match.id, 0, {"kind": "bet", "amount": 10})
    assert stale.value.code == "STALE_ACTION"
    # the friend's decision did not change when the host bet: an older version is still fine
    await rooms.submit(cf, friend, match.id, 0, {"kind": "bet", "amount": 10})
    with pytest.raises(AppError) as spectator:
        await rooms.submit(cw, watcher, match.id, match.version, {"kind": "hit"})
    assert spectator.value.code == "FORBIDDEN"
    watcher_view = cw.last("match_view")
    assert watcher_view is not None and watcher_view["seat"] is None
    assert watcher_view["view"]["dealer"]["hidden"] in (0, 1)


async def test_engine_details_never_reach_the_client(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "detail_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    assert room.match is not None
    with pytest.raises(AppError) as exc:
        await rooms.submit(
            conn, host, room.match.id, room.match.version, {"kind": "bet", "amount": 5}
        )
    assert exc.value.code == "ILLEGAL_ACTION"
    assert exc.value.message is None  # the envelope uses the translated message for the code


def test_an_unknown_chosen_card_is_a_validation_error() -> None:
    with pytest.raises(ValidationError):
        BlackjackRoomConfig(events_mode="chosen", chosen_events=("blackjack.nope",))


async def test_bet_timeout_places_minimum_bet(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "host_3")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    assert room.match is not None
    await eventually(
        lambda: (
            (room.match is not None and room.match.state.seats[0].bet is not None)
            or (room.match is not None and room.match.state.round_no > 1)
        )
    )


async def test_logged_actions_keep_only_the_fields_they_use(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "log_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    await rooms.submit(conn, host, match.id, match.version, {"kind": "bet", "amount": 10})
    await eventually(lambda: match.version >= 6)  # bot moves and timeouts follow
    async with app.state.db.session() as session:
        logged = await repo.actions(session, match.id)
    expected = {"bet": {"kind", "seat", "amount"}, "play_card": {"kind", "seat", "index"}}
    expected["discard_card"] = expected["play_card"]
    for row in logged:
        assert set(row.action) == expected.get(row.action["kind"], {"kind", "seat"}), row.action
    assert logged[0].action == {"kind": "bet", "seat": 0, "amount": 10}


async def test_rf1_double_click_is_stale(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "rf1_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    version = match.version
    await rooms.submit(conn, host, match.id, version, {"kind": "bet", "amount": 10})
    with pytest.raises(AppError) as exc:
        await rooms.submit(conn, host, match.id, version, {"kind": "bet", "amount": 10})
    assert exc.value.code == "STALE_ACTION"


async def test_rf2_second_tab_keeps_the_seat_human(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "rf2_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    tab1, tab2 = FakeConnection(), FakeConnection()
    await rooms.join(tab1, host, token)
    await rooms.join(tab2, host, token)
    await rooms.take_seat(tab1, host, 0)
    await rooms.start_match(tab1, host)
    await rooms.leave(tab1, host)
    await asyncio.sleep(0.2)  # longer than the 0.05 s grace used by `fast`
    assert room.match is not None and room.match.seats[0].bot_controlled is False
    assert host.id not in room.disconnect_tasks


async def test_rf3_rejoin_gets_state_and_view_immediately(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "rf3_host")
    _room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    first = FakeConnection()
    await rooms.join(first, host, token)
    await rooms.take_seat(first, host, 0)
    await rooms.start_match(first, host)
    await rooms.leave(first, host)
    again = FakeConnection()
    await rooms.join(again, host, token)
    assert again.last("room_state") is not None
    view = again.last("match_view")
    assert view is not None and view["seat"] == 0


async def test_rf4_host_closing_aborts_the_match(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host, guest = await make_user(app, "rf4_host"), await make_user(app, "rf4_guest")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    ch, cg = FakeConnection(), FakeConnection()
    await rooms.join(ch, host, token)
    await rooms.join(cg, guest, token)
    await rooms.take_seat(ch, host, 0)
    await rooms.take_seat(cg, guest, 1)
    await rooms.start_match(ch, host)
    match = room.match
    assert match is not None
    with pytest.raises(AppError) as not_host:
        await rooms.close(cg, guest)
    assert not_host.value.code == "NOT_HOST"
    await rooms.close(ch, host)
    assert cg.last("room_state")["room"]["closed"] is True  # type: ignore[index]
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
        assert row is not None and row.status == "aborted"
    with pytest.raises(AppError) as gone:
        await rooms.submit(cg, guest, match.id, match.version, {"kind": "bet", "amount": 10})
    assert gone.value.code == "ROOM_NOT_FOUND"


async def test_a_rematch_hands_an_absent_player_to_a_bot(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "rm_host"), await make_user(app, "rm_friend")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    c_host, c_friend = FakeConnection(), FakeConnection()
    await rooms.join(c_host, host, token)
    await rooms.join(c_friend, friend, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)
    await play_out(rooms, room, (c_host, host), (c_friend, friend))

    back = FakeConnection()  # only the host comes back for the rematch
    await rooms.join(back, host, token)
    await rooms.start_match(back, host)
    rematch = room.match
    assert rematch is not None and not rematch.finished
    await eventually(lambda: rematch.seats[1].bot_controlled)
    assert rematch.seats[0].bot_controlled is False


async def test_a_stuck_connection_cannot_freeze_the_room(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host, slow = await make_user(app, "stuck_host"), await make_user(app, "stuck_user")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await asyncio.wait_for(rooms.join(StuckConnection(), slow, token), timeout=2)
    assert not room.is_connected(slow.id)  # dropped after the send timeout
    await asyncio.wait_for(rooms.take_seat(conn, host, 0), timeout=2)
    assert conn.last("room_state") is not None


async def test_members_and_tabs_per_member_are_capped(app: FastAPI, fast: Settings) -> None:
    capped = fast.model_copy(update={"max_room_members": 2, "max_tabs_per_member": 2})
    matches = MatchService(app.state.db, capped)
    rooms = RoomService(app.state.db, capped, RoomRegistry(), matches)
    a, b, c = [await make_user(app, n) for n in ("cap_a", "cap_b", "cap_c")]
    room, token = await rooms.create(a, BlackjackRoomConfig(seats=2, events_mode="off"))
    try:
        await rooms.join(FakeConnection(), a, token)
        await rooms.join(FakeConnection(), a, token)
        with pytest.raises(AppError) as tabs:
            await rooms.join(FakeConnection(), a, token)
        assert tabs.value.code == "RATE_LIMITED"
        await rooms.join(FakeConnection(), b, token)
        with pytest.raises(AppError) as full:
            await rooms.join(FakeConnection(), c, token)
        assert full.value.code == "ROOM_FULL"
    finally:
        room.cancel_tasks()


async def test_views_never_carry_hidden_state(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "hidden_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=3, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    await rooms.submit(conn, host, match.id, match.version, {"kind": "bet", "amount": 10})
    await eventually(lambda: match.version >= 4)
    text = json.dumps([m for m in conn.sent if m["type"] != "match_over"])
    assert match.seed.hex() not in text
    for secret in ('"shoe_pos"', '"curse_index"', '"secret"', '"shoe"'):
        assert secret not in text


async def test_replays_never_show_chaos_hands(app: FastAPI, services: Any) -> None:
    """Decision 3: a hand held through a whole match stays secret in its replay."""
    rooms, _ = services
    host = await make_user(app, "replay_host")
    config = BlackjackRoomConfig(
        seats=2, events_mode="chosen", chosen_events=("blackjack.moving_target",)
    )
    room, token = await rooms.create(host, config)
    room.hands[f"user:{host.id}"] = ("blackjack.cursed_card",)  # never drawn, never played
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    replay = await build_replay(app.state.db, room.match.id)
    assert "blackjack.cursed_card" not in json.dumps(replay)
    assert replay["seats"] == [slot.name for slot in room.match.seats]


async def test_a_replay_waits_for_the_end_of_the_match(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "early_host")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    assert room.match is not None
    with pytest.raises(AppError) as exc:
        await build_replay(app.state.db, room.match.id)
    assert exc.value.code == "REPLAY_NOT_AVAILABLE"


async def test_recovery_rebuilds_the_same_state(
    app: FastAPI, services: Any, fast: Settings
) -> None:
    rooms, _ = services
    host = await make_user(app, "host_4")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    await rooms.submit(conn, host, match.id, match.version, {"kind": "bet", "amount": 50})
    await eventually(lambda: match.version >= 2)
    async with room.lock:
        snapshot, version = match.state, match.version
        room.cancel_tasks()

        slow = fast.model_copy(update={"bot_delay_seconds": 60, "reconnect_grace_seconds": 60})
        matches2 = MatchService(app.state.db, slow)
        rooms2 = RoomService(app.state.db, slow, RoomRegistry(), matches2)
        try:
            restored = await recover(rooms2, matches2)
            again = rooms2.registry.by_id(room.id)
            assert restored >= 1
            assert again is not None and again.match is not None
            assert again.match.version == version and again.match.state == snapshot
            assert again.send_timeout == slow.send_timeout_seconds
            assert again.lobby[0] is not None and again.lobby[0].user_id == host.id
        finally:
            for r in rooms2.registry.all():
                r.cancel_tasks()
