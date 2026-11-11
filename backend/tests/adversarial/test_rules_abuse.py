"""Adversarial: illegal intents get the right code and never change the match."""

from __future__ import annotations

import uuid
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.errors import AppError
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, EventsMode, Phase
from app.engine.core.types import EngineError
from app.services.room_config import BlackjackRoomConfig
from tests.integration.test_realtime import FakeConnection, eventually, make_user


async def _setup(app: FastAPI, rooms: Any, tag: str):  # type: ignore[no-untyped-def]
    host = await make_user(app, f"{tag}_h")
    friend = await make_user(app, f"{tag}_f")
    watcher = await make_user(app, f"{tag}_w")
    room, token = await rooms.create(
        host, BlackjackRoomConfig(seats=2, events_mode="off", fill_with_bots=False)
    )
    conns = {name: FakeConnection() for name in ("h", "f", "w")}
    for name, user in (("h", host), ("f", friend), ("w", watcher)):
        await rooms.join(conns[name], user, token)
    await rooms.take_seat(conns["h"], host, 0)
    await rooms.take_seat(conns["f"], friend, 1)
    await rooms.start_match(conns["h"], host)
    return room, {"h": (conns["h"], host), "f": (conns["f"], friend), "w": (conns["w"], watcher)}


async def _rejected(
    rooms: Any,
    room: Any,
    who: tuple[FakeConnection, Any],
    payload: dict[str, Any],
    *,
    match_id: Any = None,
    version: int | None = None,
) -> str:
    match = room.match
    before = (match.version, match.state)
    conn, user = who
    with pytest.raises(AppError) as exc:
        await rooms.submit(
            conn, user, match_id or match.id, match.version if version is None else version, payload
        )
    assert (match.version, match.state) == before, "a rejected intent changed the match"
    return exc.value.code


@pytest.mark.parametrize(
    ("payload", "code"),
    [
        ({"kind": "bet", "amount": 1001}, "ILLEGAL_ACTION"),  # above the stack (1000 to start)
        ({"kind": "bet", "amount": 5}, "ILLEGAL_ACTION"),  # below the minimum
        ({"kind": "bet", "amount": -10}, "ILLEGAL_ACTION"),
        ({"kind": "bet", "amount": True}, "ILLEGAL_ACTION"),
        ({"kind": "bet", "amount": "100"}, "ILLEGAL_ACTION"),
        ({"kind": "bet", "amount": 10.5}, "ILLEGAL_ACTION"),
        ({"kind": "timeout"}, "ILLEGAL_ACTION"),  # a system action, never a client one
        ({"kind": "teleport"}, "ILLEGAL_ACTION"),
        ({"kind": "hit"}, "NOT_YOUR_TURN"),  # nobody plays before every bet is in
        ({"kind": "play_card", "index": 0}, "CARD_NOT_PLAYABLE"),  # events off, empty hand
        ({"kind": "play_card", "index": -1}, "CARD_NOT_PLAYABLE"),
        ({"kind": "discard_card", "index": 0}, "NOT_YOUR_TURN"),  # no discard pending
    ],
)
async def test_illegal_intents_are_refused_and_change_nothing(
    app: FastAPI, services: Any, payload: dict[str, Any], code: str
) -> None:
    rooms, _ = services
    room, who = await _setup(app, rooms, f"r{len(str(payload))}{payload['kind'][:3]}")
    assert await _rejected(rooms, room, who["h"], payload) == code


async def test_intents_for_another_match_or_from_a_seatless_member(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    room, who = await _setup(app, rooms, "other")
    assert (
        await _rejected(rooms, room, who["h"], {"kind": "bet", "amount": 10}, match_id=uuid.uuid4())
        == "MATCH_NOT_FOUND"
    )
    assert await _rejected(rooms, room, who["w"], {"kind": "bet", "amount": 10}) == "FORBIDDEN"
    assert (
        await _rejected(
            rooms, room, who["h"], {"kind": "bet", "amount": 10}, version=room.match.version + 1
        )
        == "STALE_ACTION"
    )


async def test_nobody_acts_in_another_seat_s_turn(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, who = await _setup(app, rooms, "turn")
    match = room.match
    for key in ("h", "f"):
        conn, user = who[key]
        await rooms.submit(conn, user, match.id, match.version, {"kind": "bet", "amount": 10})
    await eventually(lambda: match.state.phase is Phase.PLAYING or match.state.round_no > 1)
    if match.state.phase is not Phase.PLAYING or match.state.turn is None:
        pytest.skip("the dealer's natural ended the round at once")
    waiting = "f" if match.state.turn[0] == 0 else "h"
    assert await _rejected(rooms, room, who[waiting], {"kind": "hit"}) == "NOT_YOUR_TURN"


def test_the_newest_chaos_card_cannot_be_discarded() -> None:
    rules = BlackjackRules()
    hand = (
        "blackjack.moving_target",
        "blackjack.cursed_card",
        "blackjack.drunk_dealer",
        "blackjack.bust_insurance",
    )
    state = rules.setup(BlackjackConfig(seats=2, events_mode=EventsMode.DRAFT), bytes(16))
    seats = (replace(state.seats[0], chaos_hand=hand, pending_discard=True), state.seats[1])
    state = replace(state, seats=seats, phase=Phase.DISCARDING)
    for index in (3, 4, -1):
        with pytest.raises(EngineError) as exc:
            rules.apply(state, Action("discard_card", 0, index=index))
        assert exc.value.code == "ILLEGAL_ACTION"
    with pytest.raises(EngineError) as other:
        rules.apply(state, Action("discard_card", 1, index=0))  # nothing pending for that seat
    assert other.value.code == "NOT_YOUR_TURN"
