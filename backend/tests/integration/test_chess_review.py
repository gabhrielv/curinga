"""The end-of-match review of chess (spec F3 §6.5): after the match, in the background, stored in
matches.analysis and sent to the room as match_extras; Stockfish on clean positions only."""

from __future__ import annotations

import time
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.repositories import rooms as repo
from app.engine.chess.analysis import Line
from app.services.analysis import AnalysisService
from app.services.bots import BotRunner
from app.services.matches import MatchService
from app.services.room_config import ChessRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from tests.integration.test_realtime import FakeConnection, eventually, make_user


class LinesOnly:
    """A Stockfish that only reviews, and counts the positions it was asked about."""

    def __init__(self) -> None:
        self.fens: list[str] = []

    async def lines(self, fen: str) -> list[Line]:
        self.fens.append(fen)
        return [Line("a2a3", cp=0), Line("h2h3", cp=-20)]

    async def close(self) -> None:
        pass


@pytest.fixture
async def reviewed(
    app: FastAPI, fast: Settings
) -> AsyncIterator[tuple[RoomService, AnalysisService]]:
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.store, settings, app.state.bots)
    matches = MatchService(app.state.store, settings, app.state.bots, analysis)
    rooms = RoomService(app.state.store, settings, RoomRegistry(), matches)
    analysis.start()
    yield rooms, analysis
    await analysis.stop()
    for room in rooms.registry.all():
        room.cancel_tasks()


async def missed_mate(
    app: FastAPI, rooms: RoomService, name: str
) -> tuple[RoomRuntime, FakeConnection, str]:
    """White plays f3 and g4, black answers e5 and then a6 instead of the mate Qh4, white resigns."""
    white, black = await make_user(app, f"{name}_w"), await make_user(app, f"{name}_b")
    room, token = await rooms.create(white, ChessRoomConfig(events_mode="off", clock="none"))
    c_white, c_black = FakeConnection(), FakeConnection()
    await rooms.join(c_white, white, token)
    await rooms.join(c_black, black, token)
    await rooms.take_seat(c_white, white, 0)
    await rooms.take_seat(c_black, black, 1)
    await rooms.start_match(c_white, white)
    match = room.match
    assert match is not None
    players = {0: (c_white, white), 1: (c_black, black)}
    by_color = {match.state.colors[s]: players[s] for s in (0, 1)}
    for i, text in enumerate(("f2f3", "e7e5", "g2g4", "a7a6")):
        conn, user = by_color[i % 2]
        await rooms.submit(
            conn, user, match.id, match.version, {"kind": "move", "from": text[:2], "to": text[2:]}
        )
    conn, user = by_color[0]
    await rooms.submit(conn, user, match.id, match.version, {"kind": "resign"})
    return room, c_white, token


async def test_the_review_reaches_the_room_and_the_match_row(app: FastAPI, reviewed: Any) -> None:
    rooms, _ = reviewed
    started = time.monotonic()
    room, conn, token = await missed_mate(app, rooms, "rv_mate")
    await eventually(lambda: conn.last("match_extras") is not None, timeout=30)
    assert time.monotonic() - started < 30  # spec: well under a minute for a short match
    extras = conn.last("match_extras")
    assert (
        extras is not None and room.match is not None and extras["match_id"] == str(room.match.id)
    )
    analysis = extras["analysis"]
    assert len(analysis["chances"]) == 5 and len(analysis["marks"]) == 4
    assert analysis["marks"][3] == "??"  # a mate in one left on the board
    mate = [m for m in analysis["moments"] if m["kind"] == "missed_mate"]
    assert mate and mate[0]["ply"] == 4 and mate[0]["mate"] == 1 and mate[0]["color"] == "black"
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.analysis == analysis
    late, c_late = await make_user(app, "rv_late"), FakeConnection()
    await rooms.join(c_late, late, token)
    assert c_late.last("match_extras") == extras  # kept until the next match ends


async def test_stockfish_reviews_the_clean_positions_only(app: FastAPI, fast: Settings) -> None:
    stockfish = LinesOnly()
    bots = BotRunner(0, stockfish)  # type: ignore[arg-type]
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.store, settings, bots)
    matches = MatchService(app.state.store, settings, app.state.bots)  # no review on its own
    rooms = RoomService(app.state.store, settings, RoomRegistry(), matches)
    try:
        room, _, _ = await missed_mate(app, rooms, "rv_sf")
        assert room.match is not None
        out = await analysis.review(room, room.match.id)
        assert len(stockfish.fens) == 5  # every position of this match is clean
        assert out["chances"][0] == 50.0
    finally:
        for other in rooms.registry.all():
            other.cancel_tasks()


async def test_the_review_replays_the_match_in_the_bot_pool(app: FastAPI, fast: Settings) -> None:
    """Re-simulating a match is CPU work: it runs in the bots' worker processes (so what goes
    there and back must pickle), and the other rooms and the chess clocks never wait for it."""
    bots = BotRunner(1)  # no Stockfish: our own search reviews, in the pool too
    computed: list[str] = []
    compute = bots.compute

    async def spy(fn: Any, *args: Any) -> Any:
        computed.append(fn.__name__)
        return await compute(fn, *args)

    bots.compute = spy  # type: ignore[method-assign]
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.store, settings, bots)
    matches = MatchService(app.state.store, settings, app.state.bots)
    rooms = RoomService(app.state.store, settings, RoomRegistry(), matches)
    try:
        room, _, _ = await missed_mate(app, rooms, "rv_pool")
        assert room.match is not None
        out = await analysis.review(room, room.match.id)
        assert computed == ["walk"] + ["review_lines"] * 5
        assert out["marks"][3] == "??"  # the mate in one black left on the board
    finally:
        await bots.close()
        for other in rooms.registry.all():
            other.cancel_tasks()


async def test_a_review_that_ends_after_the_next_match_is_stored_but_not_announced(
    app: FastAPI, fast: Settings
) -> None:
    """The room keeps and sends only the review of its last match: one that finishes late
    never replaces it (a late arrival would get the wrong match's review)."""
    analysis = AnalysisService(app.state.store, fast, BotRunner(0, LinesOnly()))  # type: ignore[arg-type]
    matches = MatchService(app.state.store, fast, app.state.bots)
    rooms = RoomService(app.state.store, fast, RoomRegistry(), matches)
    try:
        room, conn, _ = await missed_mate(app, rooms, "rv_late2")
        assert room.match is not None
        first = room.match.id
        host = next(m for m in room.members)
        await rooms.matches.start(room, host)  # the rematch starts before the review is done
        await analysis.review(room, first)
        assert room.extras is None and conn.last("match_extras") is None
        async with app.state.db.session() as session:
            row = await repo.get_match(session, first)
        assert row is not None and row.analysis is not None
    finally:
        for other in rooms.registry.all():
            other.cancel_tasks()
