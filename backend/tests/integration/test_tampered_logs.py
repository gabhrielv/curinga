"""A tampered action log: the codec reads back only the types it wrote, the verification names the
bad row, and a restart aborts only the match whose log does not replay."""

from __future__ import annotations

import logging
import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import update

from app.core.config import Settings
from app.db.models import MatchAction, User
from app.db.repositories import rooms as repo
from app.engine.blackjack.state import Action as BlackjackAction
from app.engine.chess.board import square
from app.engine.chess.state import Action as ChessAction
from app.engine.poker.state import Action as PokerAction
from app.services.games import BLACKJACK, CHESS, POKER, LogDecodeError
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.room_config import AnyRoomConfig, BlackjackRoomConfig, PokerRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from app.services.verification import Verification, verify_match
from tests.integration.test_realtime import FakeConnection, eventually, make_user, play_out


def _21_decoded_before(data: dict[str, Any]) -> BlackjackAction:
    """How the 21's log was read back before rules 6."""
    return BlackjackAction(
        kind=data["kind"],
        seat=int(data["seat"]),
        amount=int(data.get("amount", 0)),
        index=int(data.get("index", 0)),
    )


TWENTY_ONE_ROWS: list[dict[str, Any]] = [
    {"kind": "bet", "seat": 0, "amount": 50},
    {"kind": "play_card", "seat": 1, "index": 2},
    {"kind": "discard_card", "seat": 2, "index": 0},
    *(
        {"kind": kind, "seat": 1}
        for kind in ("hit", "stand", "double", "split", "use_insurance", "accept_bust", "timeout")
    ),
]


def test_an_old_21_play_card_without_choice_decodes() -> None:
    """A play stored before the upgrades has no choice: it reads back as choice 0, and a base
    card's play is still stored without one."""
    row = {"kind": "play_card", "seat": 0, "index": 1}
    assert BLACKJACK.action_from_json(row) == BlackjackAction("play_card", 0, index=1, choice=0)
    assert BLACKJACK.action_to_json(BLACKJACK.action_from_json(row)) == row
    chosen = {"kind": "play_card", "seat": 0, "index": 0, "choice": 25}
    assert BLACKJACK.action_from_json(chosen) == BlackjackAction("play_card", 0, choice=25)
    assert BLACKJACK.action_to_json(BLACKJACK.action_from_json(chosen)) == chosen
    # a card for one of my hands stores which; the first hand is 0, not "none named"
    aimed = {"kind": "play_card", "seat": 0, "index": 1, "hand": 0}
    assert BLACKJACK.action_from_json(aimed).hand == 0
    assert BLACKJACK.action_to_json(BLACKJACK.action_from_json(aimed)) == aimed
    for tampered in (True, "25", 25.0):
        with pytest.raises(LogDecodeError):
            BLACKJACK.action_from_json({**chosen, "choice": tampered})


@pytest.mark.parametrize(
    ("game", "action_type"),
    [(BLACKJACK, BlackjackAction), (POKER, PokerAction), (CHESS, ChessAction)],
)
def test_what_a_run_asks_the_house_for_is_stored(game: Any, action_type: Any) -> None:
    """An ask says how it was paid only when Fichas paid it; the card kept is its index."""
    for row, action in (
        ({"kind": "ask_card", "seat": 0}, action_type("ask_card", 0)),
        (
            {"kind": "ask_card", "seat": 0, "pay": "fichas"},
            action_type("ask_card", 0, pay="fichas"),
        ),
        ({"kind": "take_card", "seat": 0, "index": 1}, action_type("take_card", 0, index=1)),
        ({"kind": "swap_cards", "seat": 0}, action_type("swap_cards", 0)),
    ):
        assert game.action_from_json(row) == action
        assert game.action_to_json(action) == row
    with pytest.raises(LogDecodeError):
        game.action_from_json({"kind": "ask_card", "seat": 0, "pay": 1})


def test_the_21_log_decodes_exactly_as_before() -> None:
    for row in TWENTY_ONE_ROWS:
        assert BLACKJACK.action_from_json(row) == _21_decoded_before(row)
        assert BLACKJACK.action_to_json(BLACKJACK.action_from_json(row)) == row
    for tampered in (
        {"kind": "bet", "seat": 0, "amount": "100"},
        {"kind": "bet", "seat": 0, "amount": 50.0},
        {"kind": "play_card", "seat": 0, "index": True},
        {"kind": "bet", "seat": "0", "amount": 50},
        {"kind": "hit"},
        {"seat": 0},
    ):
        with pytest.raises(LogDecodeError):
            BLACKJACK.action_from_json(tampered)


def test_an_old_poker_play_card_without_card2_decodes() -> None:
    """A play stored before the upgrades has no card2: it reads back as "", and a play without one
    is still stored without it. A Coringa+'s second card and a Três cartas+ pick read back too."""
    row = {"kind": "play_card", "seat": 0, "index": 1, "card": "AS", "target": -1}
    action = POKER.action_from_json(row)
    assert action == PokerAction("play_card", 0, index=1, card="AS", card2="")
    assert POKER.action_to_json(action) == row
    two = {"kind": "play_card", "seat": 0, "index": 0, "card": "AS", "card2": "KD", "target": -1}
    assert POKER.action_from_json(two).card2 == "KD"
    assert POKER.action_to_json(POKER.action_from_json(two)) == two
    pick = {"kind": "pick_card", "seat": 2, "index": 1}
    assert POKER.action_from_json(pick) == PokerAction("pick_card", 2, index=1)
    assert POKER.action_to_json(POKER.action_from_json(pick)) == pick
    for tampered in (7, True, None):
        with pytest.raises(LogDecodeError):
            POKER.action_from_json({**two, "card2": tampered})


@pytest.mark.parametrize(
    "row",
    [
        {"kind": "raise", "seat": 0, "amount": "100"},
        {"kind": "raise", "seat": 0, "amount": 100.0},
        {"kind": "raise", "seat": 0, "amount": True},
        {"kind": "play_card", "seat": 0, "index": 0.0, "card": "", "target": -1},
        {"kind": "play_card", "seat": 0, "index": 0, "card": 7, "target": -1},
        {"kind": "play_card", "seat": 0, "index": 0, "card": "", "target": "3"},
        {"kind": "play_card", "seat": 0, "index": 0, "card": "", "target": False},
        {"kind": "fold", "seat": None},
        {"kind": "fold", "seat": False},
        {"kind": 3, "seat": 0},
        {"kind": "fold"},
        {"seat": 0},
        ["fold", 0],
    ],
)
def test_a_tampered_poker_row_is_a_decode_error(row: Any) -> None:
    with pytest.raises(LogDecodeError):
        POKER.action_from_json(row)


def test_the_chess_log_decodes_as_before_and_refuses_tampered_rows() -> None:
    move = {"kind": "move", "seat": 0, "from": "e2", "to": "e4", "promotion": "", "elapsed_ms": 900}
    rows: list[dict[str, Any]] = [
        move,
        {"kind": "flag", "seat": 1, "elapsed_ms": 300_000},
        {"kind": "play_card", "seat": 1, "index": 0},
        {"kind": "resign", "seat": 0},
    ]
    for row in rows:
        assert CHESS.action_to_json(CHESS.action_from_json(row)) == row
    expected = ChessAction("move", 0, frm=square("e2"), to=square("e4"), elapsed_ms=900)
    assert CHESS.action_from_json(move) == expected
    for tampered in (
        {**move, "from": "z9"},
        {**move, "to": 36},
        {**move, "elapsed_ms": 1.5},
        {**move, "promotion": None},
        {"kind": "play_card", "seat": 0, "index": "1"},
        {"kind": "resign"},
    ):
        with pytest.raises(LogDecodeError):
            CHESS.action_from_json(tampered)


async def _running(
    app: FastAPI, rooms: RoomService, name: str, config: AnyRoomConfig
) -> tuple[RoomRuntime, FakeConnection, User]:
    """A room whose host sits on seat 0 against bots, its match started."""
    host = await make_user(app, name)
    room, token = await rooms.create(host, config)
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    return room, conn, host


async def _logged(app: FastAPI, match_id: uuid.UUID) -> list[MatchAction]:
    async with app.state.db.session() as session:
        return list(await repo.actions(session, match_id))


async def _tamper_a_bet(app: FastAPI, match_id: uuid.UUID) -> int:
    """Rewrites the first logged bet with its amount as text; returns the row's seq."""
    row = next(row for row in await _logged(app, match_id) if row.action["kind"] == "bet")
    tampered = {**row.action, "amount": str(row.action["amount"])}
    async with app.state.db.session() as session:
        await session.execute(
            update(MatchAction)
            .where(MatchAction.match_id == match_id, MatchAction.seq == row.seq)
            .values(action=tampered)
        )
        await session.commit()
    return row.seq


async def test_a_tampered_log_row_is_reported_by_verify(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, host = await _running(app, rooms, "tamper_verify", BlackjackRoomConfig(seats=2))
    await play_out(rooms, room, (conn, host))
    assert room.match is not None
    match_id = room.match.id
    assert (await verify_match(app.state.db, match_id)).ok
    seq = await _tamper_a_bet(app, match_id)
    assert await verify_match(app.state.db, match_id) == Verification(
        False, f"a ação {seq} não é válida"
    )


async def test_recovery_aborts_only_the_match_with_a_bad_row(
    app: FastAPI, services: Any, fast: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    rooms, _ = services
    bad, _, _ = await _running(app, rooms, "tamper_bad", BlackjackRoomConfig(seats=2))
    good, _, _ = await _running(app, rooms, "tamper_good", PokerRoomConfig(seats=3))
    assert bad.match is not None and good.match is not None
    bad_match, good_match = bad.match, good.match
    await eventually(lambda: bad_match.version >= 2 and good_match.version >= 2)
    for room in (bad, good):
        async with room.lock:
            room.cancel_tasks()
    snapshot, version = good_match.state, good_match.version
    await _tamper_a_bet(app, bad_match.id)
    slow = fast.model_copy(update={"bot_delay_seconds": 60, "reconnect_grace_seconds": 60})
    matches2 = MatchService(app.state.store, slow, app.state.bots)
    rooms2 = RoomService(app.state.store, slow, RoomRegistry(), matches2)
    caplog.set_level(logging.WARNING, logger="curinga.recovery")
    try:
        assert await recover(rooms2, matches2) == 2
        again_bad, again_good = rooms2.registry.by_id(bad.id), rooms2.registry.by_id(good.id)
        assert again_bad is not None and again_bad.match is None  # the room is back, its match not
        assert again_good is not None and again_good.match is not None
        assert again_good.match.version == version and again_good.match.state == snapshot
        async with app.state.db.session() as session:
            aborted = await repo.get_match(session, bad_match.id)
        assert aborted is not None and aborted.status == "aborted"
        assert any(str(bad_match.id) in record.getMessage() for record in caplog.records)
    finally:
        for other in rooms2.registry.all():
            other.cancel_tasks()
