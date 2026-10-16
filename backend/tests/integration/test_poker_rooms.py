"""Poker rooms: config by game, bots with personalities, A Rocha for the absent, recovery."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.repositories import rooms as repo
from app.engine.bots.poker import decide as poker_decide
from app.services.games import GAMES, POKER
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig, parse_room_config
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry
from app.services.verification import verify_match
from tests.integration.test_realtime import FakeConnection, eventually, make_user, play_out


def test_poker_configs_validate_their_own_fields_and_cards() -> None:
    assert parse_room_config({"game": "poker"}) == PokerRoomConfig()
    assert PokerRoomConfig().model_dump(mode="json") == {
        "game": "poker",
        "seats": 4,
        "events_mode": "random",
        "chosen_events": [],
        "fill_with_bots": True,
        "starting_chips": 1000,
        "hand_limit": 30,
        "blind_speed": "normal",
    }
    for bad in (
        {"game": "poker", "hand_limit": 40},
        {"game": "poker", "starting_chips": 500},
        {"game": "poker", "blind_speed": "fast"},
        {"game": "poker", "total_rounds": 10},
        {"game": "poker", "events_mode": "chosen", "chosen_events": ["blackjack.cursed_card"]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["poker.spy_card"]},
        {"seats": 2},  # the game must be named
    ):
        with pytest.raises(ValidationError):
            parse_room_config(bad)


async def test_a_poker_room_is_created_over_rest(client: AsyncClient) -> None:
    await client.post("/api/auth/guest")
    r = await client.post("/api/rooms", json={"config": {"game": "poker", "hand_limit": 50}})
    assert r.status_code == 201, r.text
    summary = (await client.get(f"/api/rooms/{r.json()['token']}")).json()
    assert summary["game"] == "poker"


async def test_the_host_cannot_switch_a_room_to_another_game(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "pk_switch")
    room, token = await rooms.create(host, PokerRoomConfig())
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    with pytest.raises(AppError) as exc:
        await rooms.update_config(conn, host, BlackjackRoomConfig())
    assert exc.value.code == "VALIDATION_ERROR"
    await rooms.update_config(conn, host, PokerRoomConfig(seats=3, blind_speed="turbo"))
    assert room.config == PokerRoomConfig(seats=3, blind_speed="turbo") and len(room.lobby) == 3


async def test_bot_seats_take_the_personalities_in_turn(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "pk_styles")
    room, token = await rooms.create(host, PokerRoomConfig(seats=5, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 1)
    await rooms.start_match(conn, host)
    assert room.match is not None
    styles = [slot.bot_style for slot in room.match.seats]
    assert styles == ["rock", None, "maniac", "fisher", "rock"]
    seats = conn.last("room_state")["room"]["match"]["seats"]  # type: ignore[index]
    assert [s["bot_style"] for s in seats] == styles


async def test_a_poker_room_with_bots_plays_to_the_end(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host = await make_user(app, "pk_full")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=3, hand_limit=30, blind_speed="turbo", events_mode="draft")
    )
    watcher, conn = FakeConnection(), FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.join(watcher, await make_user(app, "pk_watch"), token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    view = conn.last("match_view")
    assert view is not None and view["view"]["game"] == "poker" and view["seat"] == 0
    await play_out(rooms, room, (conn, host))
    assert room.match is not None
    over = watcher.last("match_over")
    assert over is not None and "hands" not in over["result"]["data"]
    assert (await verify_match(app.state.db, room.match.id)).ok
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.game == "poker"
    assert [seat.get("bot_style") for seat in row.seats] == [None, "rock", "maniac"]


async def test_a_double_click_on_raise_is_stale(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "pk_dbl_a"), await make_user(app, "pk_dbl_b")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=2, events_mode="off", fill_with_bots=False)
    )
    c_host, c_friend = FakeConnection(), FakeConnection()
    for conn, user in ((c_host, host), (c_friend, friend)):
        await rooms.join(conn, user, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)
    match = room.match
    assert match is not None
    seat = match.state.to_act
    conn, user = (c_host, host) if seat == 0 else (c_friend, friend)
    version = match.version
    await rooms.submit(conn, user, match.id, version, {"kind": "raise", "amount": 60})
    with pytest.raises(AppError) as again:
        await rooms.submit(conn, user, match.id, version, {"kind": "raise", "amount": 60})
    assert again.value.code == "STALE_ACTION"
    async with app.state.db.session() as session:
        logged = await repo.actions(session, match.id)
    assert [row.action["kind"] for row in logged] == ["raise"]


async def test_a_disconnected_player_is_played_by_the_rock_from_the_view_only(
    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "pk_host"), await make_user(app, "pk_gone")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=2, events_mode="off", fill_with_bots=False)
    )
    c_host, c_friend = FakeConnection(), FakeConnection()
    await rooms.join(c_host, host, token)
    await rooms.join(c_friend, friend, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)
    match = room.match
    assert match is not None
    calls: list[tuple[int, str | None]] = []

    def spy(view: dict[str, Any], style: str | None, rng: Any) -> dict[str, Any] | None:
        seat = view["you"]["seat"]
        assert view == match.adapter.rules.view(match.state, seat)  # exactly the seat's view
        calls.append((seat, style))
        return poker_decide(view, style, rng)

    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=spy))
    await rooms.leave(c_friend, friend)
    await eventually(lambda: match.seats[1].bot_controlled)
    await eventually(lambda: (1, "rock") in calls)
    assert all(seat == 1 and style == "rock" for seat, style in calls)


async def test_recovery_rebuilds_a_poker_match(app: FastAPI, services: Any, fast: Settings) -> None:
    rooms, _ = services
    host = await make_user(app, "pk_boot")
    room, token = await rooms.create(host, PokerRoomConfig(seats=3, events_mode="random"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    await eventually(lambda: match.version >= 2)
    async with room.lock:
        snapshot, version = match.state, match.version
        styles = [slot.bot_style for slot in match.seats]
        room.cancel_tasks()
        slow = fast.model_copy(update={"bot_delay_seconds": 60, "reconnect_grace_seconds": 60})
        matches2 = MatchService(app.state.db, slow, app.state.bots)
        rooms2 = RoomService(app.state.db, slow, RoomRegistry(), matches2)
        try:
            assert await recover(rooms2, matches2) >= 1
            again = rooms2.registry.by_id(room.id)
            assert again is not None and again.match is not None
            assert again.match.version == version and again.match.state == snapshot
            assert [slot.bot_style for slot in again.match.seats] == styles
            async with app.state.db.session() as session:
                logged = await repo.actions(session, match.id)
            assert {row.actor for row in logged} <= {"bot", "system", f"user:{host.id}"}
        finally:
            for other in rooms2.registry.all():
                other.cancel_tasks()


async def test_each_bot_decision_is_thought_once(
    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Spec F3 §6.4: F2 thought each decision twice (once only to see that a bot had one)."""
    thought: list[int] = []

    def counting(view: dict[str, Any], style: str | None, rng: Any) -> dict[str, Any] | None:
        thought.append(view["you"]["seat"])
        return poker_decide(view, style, rng)

    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=counting))
    rooms, _ = services
    host = await make_user(app, "pk_once")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=3, hand_limit=30, blind_speed="turbo", events_mode="off")
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    assert room.match is not None
    async with app.state.db.session() as session:
        logged = await repo.actions(session, room.match.id)
    bot_moves = [a.action["seat"] for a in logged if a.actor == "bot"]
    assert bot_moves and thought == bot_moves


async def test_a_bot_move_the_engine_cannot_even_read_never_freezes_the_table(
    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    rooms, _ = services
    host = await make_user(app, "pk_badbot")
    room, token = await rooms.create(host, PokerRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    await eventually(lambda: match.state.to_act == 0)
    bad = replace(POKER, bot_decide=lambda view, style, rng: {"kind": "raise", "amount": "lots"})
    monkeypatch.setitem(GAMES, "poker", bad)  # bots think from the registry, as worker processes do
    while match.state.to_act == 0:  # play the host's turns until the bot has to decide
        legal = match.adapter.rules.view(match.state, 0)["you"]["legal"]
        kind = "check" if "check" in legal else "call"
        await rooms.submit(conn, host, match.id, match.version, {"kind": kind})
    stuck = match.version
    await eventually(lambda: match.version > stuck)  # the seat timed out instead of freezing
    async with app.state.db.session() as session:
        logged = await repo.actions(session, match.id)
    assert logged[-1].actor == "system" and logged[-1].action["kind"] == "timeout"
