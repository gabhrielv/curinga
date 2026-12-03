"""Poker rooms: config by game, bots with personalities, A Rocha for the absent, recovery."""

from __future__ import annotations

import itertools
import json
import time
from collections.abc import AsyncIterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import User
from app.db.repositories import rooms as repo
from app.engine.blackjack.events import BUST_INSURANCE, MOVING_TARGET
from app.engine.blackjack.state import Action as BlackjackAction
from app.engine.bots.poker import decide as poker_decide
from app.engine.events.modes import EventsMode
from app.engine.poker.choices import best_wild
from app.engine.poker.events import WILD_CARD
from app.engine.poker.state import HAND_CAP, Phase
from app.engine.poker.state import Action as PokerAction
from app.services.games import BLACKJACK, CHESS, GAMES, POKER, LogDecodeError, poker_takeover_view
from app.services.matches import MatchService, spends_a_card
from app.services.recovery import recover
from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig, parse_room_config
from app.services.rooms import RoomService
from app.services.runtime import LiveMatch, RoomRegistry, RoomRuntime
from app.services.verification import initial_state, verify_match
from tests.integration.test_realtime import FakeConnection, eventually, make_user, play_out

# A seed whose bots play an Espiã with a choice of seats and a Coringa on the board.
CHAOS_SEED = bytes([2]) * 16
# A seed whose absent person holds cards that A Rocha, as a bot, would play, for all 50 hands
# (its bot also plays a Coringa before the flop and chooses the card when the flop comes).
TAKEOVER_SEED = bytes([77]) * 16
# A seed whose bots (two of them, on seats 1 and 3) play a Coringa before the flop.
PREFLOP_WILD_SEED = bytes([26]) * 16
# A seed that deals seat 0 a Coringa at hand 3, against one bot, in time to play it preflop.
WILD_SEED = bytes([11]) * 16


@pytest.fixture
async def steady(app: FastAPI, fast: Settings) -> AsyncIterator[RoomService]:
    """Rooms whose turn clock never beats the reconnect grace: a person who leaves is always
    played by the takeover, never timed out, so a pinned seed plays the same match every time."""
    settings = fast.model_copy(update={"turn_seconds": 30})
    matches = MatchService(app.state.db, settings, app.state.bots)
    rooms = RoomService(app.state.db, settings, RoomRegistry(), matches)
    yield rooms
    for room in rooms.registry.all():
        room.cancel_tasks()


def _choosing(match: LiveMatch, seat: int) -> bool:
    """The flop has come and the seat's Coringa is the one waiting for its card."""
    return match.state.phase is Phase.CHOOSING and match.adapter.rules.pending_seats(
        match.state
    ) == (seat,)


async def _wild_due(
    rooms: RoomService, room: RoomRuntime, conn: FakeConnection, user: User
) -> LiveMatch:
    """The person on seat 0 checks or calls, and plays a Coringa before the flop as soon as it
    can; returns when the flop has come and that Coringa's card is the seat's to choose. Run it on
    the ``steady`` rooms: no clock answers a bet before the test does, so the pinned seed's path
    holds."""
    match = room.match
    assert match is not None
    rules = match.adapter.rules
    while not _choosing(match, 0):
        await eventually(
            lambda: match.finished or rules.pending_seats(match.state) == (0,), timeout=20
        )
        assert not match.finished, "the match ended before seat 0 chose a Coringa's card"
        if _choosing(match, 0):
            break
        you = rules.view(match.state, 0)["you"]
        wilds = [i for i in you["playable_cards"] if you["chaos_hand"][i] == WILD_CARD]
        if wilds and not match.state.board:
            payload: dict[str, Any] = {"kind": "play_card", "index": wilds[0]}
        else:
            payload = {"kind": "check" if "check" in you["legal"] else "call"}
        await rooms.submit(conn, user, match.id, match.version, payload)
    return match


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
        {"game": "poker", "events_mode": "random", "chosen_events": ["poker.spy_card"]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["poker.spy_card"]},
        {"seats": 2},  # the game must be named
    ):
        with pytest.raises(ValidationError):
            parse_room_config(bad)


# A poker room as rules 5 stored it: Blinds dobram chosen (decision 16 removed both).
OLD_POKER_CONFIG = {
    "game": "poker",
    "seats": 3,
    "events_mode": "chosen",
    "chosen_events": ["poker.double_blinds"],
    "fill_with_bots": True,
    "starting_chips": 1000,
    "hand_limit": 30,
    "blind_speed": "normal",
}


async def test_poker_events_are_on_or_off(client: AsyncClient) -> None:
    """Spec F2 §7.12, decision 16: a new poker room plays its chaos on or off, nothing else."""
    await client.post("/api/auth/guest")
    for events in (
        {"events_mode": "chosen", "chosen_events": ["poker.spy_card"]},
        {"events_mode": "draft"},
    ):
        r = await client.post("/api/rooms", json={"config": {"game": "poker", **events}})
        assert r.status_code == 422 and "VALIDATION_ERROR" in r.json()["error"], events
    for mode in ("off", "random"):
        r = await client.post("/api/rooms", json={"config": {"game": "poker", "events_mode": mode}})
        assert r.status_code == 201, r.text


def test_an_old_poker_config_reads_as_events_on() -> None:
    """Spec F2 §8: a poker room stored with chosen cards or the Draft opens with chaos on and
    loses its chosen cards. Only the stored path is lenient: the API models stay strict."""
    for old in (
        OLD_POKER_CONFIG,
        {**OLD_POKER_CONFIG, "events_mode": "draft", "chosen_events": []},
    ):
        config = parse_room_config(old)
        assert config == PokerRoomConfig(seats=3, events_mode="random")
        assert config.chosen_events == ()
    for strict in (
        {"events_mode": "chosen", "chosen_events": ("poker.spy_card",)},
        {"events_mode": "draft"},
    ):
        with pytest.raises(ValidationError):
            PokerRoomConfig(**strict)
    # The 21 keeps its chosen cards and its Draft.
    chosen = {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["blackjack.nope"]}
    with pytest.raises(ValidationError):
        parse_room_config(chosen)
    assert parse_room_config({"game": "blackjack", "events_mode": "draft"}).events_mode == "draft"


async def test_recovery_restores_an_old_poker_room_with_chosen_double_blinds(
    app: FastAPI, services: Any, fast: Settings
) -> None:
    """Review Focus 1: a room stored before rules 6, with Blinds dobram chosen and still held in
    its series, comes back at boot, and its next match plays with chaos on and empty hands."""
    rooms, _ = services
    host = await make_user(app, "pk_old_room")
    room, token = await rooms.create(host, PokerRoomConfig(seats=3))
    async with app.state.db.session() as session:
        await repo.update_room_config(session, room.id, OLD_POKER_CONFIG)
        await repo.save_room_hands(
            session,
            room.id,
            {
                f"user:{host.id}": ["poker.double_blinds"],
                "bot:1": ["poker.double_blinds", "poker.spy_card"],
            },
        )
        await session.commit()
    room.cancel_tasks()
    matches2 = MatchService(app.state.db, fast, app.state.bots)
    rooms2 = RoomService(app.state.db, fast, RoomRegistry(), matches2)
    try:
        assert await recover(rooms2, matches2) >= 1
        again = rooms2.registry.by_id(room.id)
        assert again is not None and again.config == PokerRoomConfig(seats=3, events_mode="random")
        conn = FakeConnection()
        await rooms2.join(conn, host, token)
        await rooms2.take_seat(conn, host, 0)
        await rooms2.start_match(conn, host)
        match = again.match
        assert match is not None
        assert match.state.config.events_mode is EventsMode.RANDOM
        assert all(not p.chaos_hand for p in match.state.players)
        async with app.state.db.session() as session:
            row = await repo.get_match(session, match.id)
        assert row is not None
        assert (row.config["events_mode"], row.config["chosen_events"]) == ("random", [])
        _, first = initial_state(row)  # the stored match re-simulates from empty hands too
        assert all(not p.chaos_hand for p in first.players)
    finally:
        for other in rooms2.registry.all():
            other.cancel_tasks()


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
        host, PokerRoomConfig(seats=3, hand_limit=30, blind_speed="turbo", events_mode="random")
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


def test_the_poker_codec_round_trips_play_card_with_a_choice() -> None:
    """Spec F2 §8: ``play_card {index, card?, target?}``; the 21's log keeps its own fields."""
    wild = PokerAction("play_card", 1, index=0, card="7D")
    spy = PokerAction("play_card", 2, index=1, target=3)
    assert POKER.action_to_json(wild) == {
        "kind": "play_card",
        "seat": 1,
        "index": 0,
        "card": "7D",
        "target": -1,
    }
    for action in (wild, spy, PokerAction("raise", 0, amount=120), PokerAction("fold", 3)):
        stored = json.loads(json.dumps(POKER.action_to_json(action)))
        assert POKER.action_from_json(stored) == action
    # A field the log does not hold keeps the action's default.
    no_choice = {"kind": "play_card", "seat": 0, "index": 1}
    assert POKER.action_from_json(no_choice) == PokerAction("play_card", 0, index=1)
    for action, stored in (
        (BlackjackAction("bet", 0, amount=50), {"kind": "bet", "seat": 0, "amount": 50}),
        (BlackjackAction("play_card", 1, index=2), {"kind": "play_card", "seat": 1, "index": 2}),
        (
            BlackjackAction("discard_card", 1, index=0),
            {"kind": "discard_card", "seat": 1, "index": 0},
        ),
        (BlackjackAction("hit", 1), {"kind": "hit", "seat": 1}),
    ):
        assert BLACKJACK.action_to_json(action) == stored
        assert BLACKJACK.action_from_json(stored) == action


async def test_a_poker_room_with_bots_plays_personal_chaos_to_the_end(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The bots play their cards with the choice each one needs (a seat to spy, a board card for
    the wild); the event store keeps it, and the finished match verifies."""
    rooms = steady
    host = await make_user(app, "pk_chaos")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=6, hand_limit=50, blind_speed="slow", events_mode="random")
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: CHAOS_SEED)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    match = room.match
    assert match is not None and match.seed == CHAOS_SEED
    async with app.state.db.session() as session:
        logged = [row.action for row in await repo.actions(session, match.id)]
    plays = [action for action in logged if action["kind"] == "play_card"]
    repick = "the bots' play changed, so re-pick CHAOS_SEED by simulating seeds"
    assert any(action["target"] >= 0 for action in plays), f"no Espiã chose whom to spy: {repick}"
    assert any(action["card"] for action in plays), f"no Coringa chose its board card: {repick}"
    assert (await verify_match(app.state.db, match.id)).ok


def test_the_codec_round_trips_choose_wild() -> None:
    """Task 2: the flop card a pending Coringa becomes is stored with its choice, and read back
    strictly, as a play_card's card is."""
    choice = PokerAction("choose_wild", 2, card="5D")
    assert POKER.action_to_json(choice) == {"kind": "choose_wild", "seat": 2, "card": "5D"}
    assert POKER.action_from_json(json.loads(json.dumps(POKER.action_to_json(choice)))) == choice
    for tampered in (
        {"kind": "choose_wild", "seat": 2, "card": 5},
        {"kind": "choose_wild", "seat": 2, "card": None},
        {"kind": "choose_wild", "seat": 2, "card": ["5D"]},
    ):
        with pytest.raises(LogDecodeError):
            POKER.action_from_json(tampered)


async def test_a_room_of_bots_and_an_absent_person_with_preflop_wilds_plays_to_the_end(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Review Focus 2: bots play a Coringa before the flop and choose its card when the flop
    comes, the person who left is played by the takeover, and the stored match verifies."""
    rooms = steady
    host = await make_user(app, "pk_preflop_wild")
    room, token = await rooms.create(
        host, PokerRoomConfig(seats=4, hand_limit=30, blind_speed="turbo", events_mode="random")
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: PREFLOP_WILD_SEED)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    match = room.match
    assert match is not None and match.seed == PREFLOP_WILD_SEED
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
        logged = [(action.actor, action.action) for action in await repo.actions(session, match.id)]
    assert row is not None
    adapter, state = initial_state(row)
    pending: dict[int, int] = {}  # seat -> the hand its Coringa was played in before the flop
    chosen: list[tuple[int, str]] = []
    for actor, action in logged:
        seat, kind = action["seat"], action["kind"]
        played = state.players[seat].chaos_hand[action["index"]] if kind == "play_card" else None
        if actor == "bot" and played == WILD_CARD and not state.board:
            pending[seat] = state.hand_no
        if actor == "bot" and kind == "choose_wild":
            assert pending.pop(seat) == state.hand_no and action["card"] in state.board
            chosen.append((seat, action["card"]))
        state = adapter.rules.apply(state, adapter.action_from_json(action)).state
    assert {seat for seat, _ in chosen} == {1, 3}, (
        f"bots on seats {sorted({seat for seat, _ in chosen})} chose a preflop Coringa's card, "
        "not on seats 1 and 3: the bots' play changed, so re-pick PREFLOP_WILD_SEED by "
        "simulating seeds"
    )
    assert (await verify_match(app.state.db, match.id)).ok


async def test_a_persons_pending_wild_times_out_to_the_best_card(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The turn timer runs on the seat choosing its Coringa's card, alone (nobody bets while it
    chooses), with a fresh clock of its own; when it runs out the seat keeps the flop card of its
    best hand, and the stored timeout replays to that same card. The table reaches the choice on
    30 s clocks, so no clock races the test's bets; then only the chooser's deadline is moved to
    now, and the service's own timer plays the timeout."""
    rooms = steady
    host = await make_user(app, "pk_wild_clock")
    room, token = await rooms.create(
        host,
        PokerRoomConfig(
            seats=2, starting_chips=2000, hand_limit=50, blind_speed="slow", events_mode="random"
        ),
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: WILD_SEED)
    await rooms.start_match(conn, host)
    match = await _wild_due(rooms, room, conn, host)
    assert match.state.to_act is None and set(room.deadlines) == {0}
    version, hole, flop = match.version, match.state.players[0].hole, match.state.board
    async with room.lock:  # the chooser's clock, and nothing else, runs out now
        key, deadline = room.deadlines[0]
        assert key == match.keys[0], "the chooser's clock is for its choice"
        assert deadline - time.monotonic() > 25, "the chooser got a fresh 30 s to choose"
        room.deadlines[0] = (key, time.monotonic())
        await rooms.matches.after_change(room)  # the service reschedules its own timer
    await eventually(lambda: match.version > version)  # nobody else has a decision to make
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
        logged = list(await repo.actions(session, match.id))
    assert row is not None
    timeout = logged[version]
    assert (timeout.actor, timeout.action) == ("system", {"kind": "timeout", "seat": 0})
    adapter, state = initial_state(row)
    for action in logged[:version]:
        state = adapter.rules.apply(state, adapter.action_from_json(action.action)).state
    # The facts, not the state: a choice that runs an all-in board out also starts the next hand.
    facts = adapter.rules.apply(state, adapter.action_from_json(timeout.action)).facts
    chosen = [dict(fact.data) for fact in facts if fact.name == "wild_chosen"]
    assert chosen == [{"seat": 0, "card": best_wild(hole, flop, flop)}]


async def test_the_takeover_chooses_a_pending_wild(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A person who played a Coringa before the flop and left gets its card chosen by the
    takeover when the flop comes: the choice is not a chaos card it would spend, so the server
    lets it through, and the hand goes on."""
    rooms = steady
    host = await make_user(app, "pk_wild_away")
    room, token = await rooms.create(
        host,
        PokerRoomConfig(
            seats=2, starting_chips=2000, hand_limit=50, blind_speed="slow", events_mode="random"
        ),
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: WILD_SEED)
    await rooms.start_match(conn, host)
    match = await _wild_due(rooms, room, conn, host)
    version, hole, flop = match.version, match.state.players[0].hole, match.state.board
    await rooms.leave(conn, host)
    await eventually(lambda: match.version > version + 1 or match.finished)  # the hand goes on
    assert match.seats[0].bot_controlled
    async with app.state.db.session() as session:
        logged = list(await repo.actions(session, match.id))
    choice = {"kind": "choose_wild", "seat": 0, "card": best_wild(hole, flop, flop)}
    assert (logged[version].actor, logged[version].action) == ("bot", choice)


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
        # exactly the seat's view, without its chaos cards
        assert view == poker_takeover_view(match.adapter.rules.view(match.state, seat))
        calls.append((seat, style))
        return poker_decide(view, style, rng)

    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=spy))
    await rooms.leave(c_friend, friend)
    await eventually(lambda: match.seats[1].bot_controlled)
    await eventually(lambda: (1, "rock") in calls)
    assert all(seat == 1 and style == "rock" for seat, style in calls)


async def test_the_takeover_never_spends_the_absent_persons_cards(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Review Focus 5, spec F2 §4: A Rocha bets for a person who left but never plays their
    chaos cards, and the hands keep moving."""
    rooms = steady
    host = await make_user(app, "pk_absent")
    room, token = await rooms.create(
        host,
        PokerRoomConfig(
            seats=2, starting_chips=2000, hand_limit=50, blind_speed="slow", events_mode="random"
        ),
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: TAKEOVER_SEED)
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    match = room.match
    assert match is not None and match.seed == TAKEOVER_SEED
    async with app.state.db.session() as session:
        row = await repo.get_match(session, match.id)
        logged = [action.action for action in await repo.actions(session, match.id)]
    assert row is not None
    assert not [a for a in logged if a["kind"] == "play_card" and a["seat"] == 0]
    adapter, state = initial_state(row)
    held = [len(state.players[0].chaos_hand)]
    for action in logged:
        state = adapter.rules.apply(state, adapter.action_from_json(action)).state
        held.append(len(state.players[0].chaos_hand))
    assert all(before <= after for before, after in itertools.pairwise(held))
    assert max(held) == HAND_CAP, "the seat had no cards to spend: re-pick TAKEOVER_SEED"
    assert state.hand_no >= 40, (
        f"the pinned match ended at hand {state.hand_no}, not after 40 hands: the bots' play "
        "changed, so re-pick TAKEOVER_SEED by simulating seeds"
    )


async def test_the_takeover_never_applies_a_play_card_for_a_person(
    app: FastAPI, steady: RoomService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Defence in depth for decision 8: should the takeover still answer with a chaos card for
    an absent person, the server refuses it and times the seat out, so the table moves on."""
    rooms = steady
    host = await make_user(app, "pk_no_cards")
    room, token = await rooms.create(
        host,
        PokerRoomConfig(
            seats=2, starting_chips=2000, hand_limit=50, blind_speed="slow", events_mode="random"
        ),
    )
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    monkeypatch.setattr("app.services.matches.secrets.token_bytes", lambda n: TAKEOVER_SEED)
    await rooms.start_match(conn, host)
    match = room.match
    assert match is not None
    tried: list[int] = []  # the match versions at which the takeover tried a card

    def cheating(view: dict[str, Any], style: str | None, rng: Any) -> dict[str, Any] | None:
        """A takeover that plays the absent person's card whenever the seat could."""
        if view["you"]["seat"] == 0:
            playable = match.adapter.rules.playable_indices(match.state, 0)
            if playable:
                tried.append(match.version)
                return {"kind": "play_card", "index": playable[0]}
        return poker_decide(view, style, rng)

    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=cheating))
    await rooms.leave(conn, host)
    await eventually(lambda: bool(tried) and match.version > tried[0], timeout=20)
    async with app.state.db.session() as session:
        logged = list(await repo.actions(session, match.id))
    spent = [row for row in logged if row.action["kind"] == "play_card" and row.action["seat"] == 0]
    assert not spent
    refused = logged[tried[0]]  # the row right after the version the card was tried at
    assert (refused.actor, refused.action) == ("system", {"kind": "timeout", "seat": 0})


async def test_the_21_takeover_still_plays_its_cards(app: FastAPI, steady: RoomService) -> None:
    """Decision 8: only poker hides the person's cards from the takeover; in the 21 the bot that
    takes the seat plays a held card as it would its own."""
    assert BLACKJACK.takeover_view is None and CHESS.takeover_view is None
    assert POKER.takeover_view is poker_takeover_view
    rooms = steady
    host = await make_user(app, "bj_absent")
    # Chaos on, but the table never draws a Seguro: a drawn one (about 1 seed in 70 announces it
    # at the start) would grant the whole table and leave the held copy unplayable all match.
    config = BlackjackRoomConfig(seats=2, events_mode="chosen", chosen_events=(MOVING_TARGET,))
    room, token = await rooms.create(host, config)
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    room.hands[f"user:{host.id}"] = (BUST_INSURANCE,)  # carried from the room's last match
    await rooms.start_match(conn, host)
    await play_out(rooms, room, (conn, host))
    assert room.match is not None
    async with app.state.db.session() as session:
        logged = await repo.actions(session, room.match.id)
    played = {"kind": "play_card", "seat": 0, "index": 0}
    assert any(row.actor == "bot" and row.action == played for row in logged)


def test_the_poker_takeover_view_hides_only_the_persons_cards() -> None:
    """The takeover decides on a copy of the seat's view without its chaos cards; the rest of the
    view, and the view itself, stay as they are."""
    view = {
        "game": "poker",
        "board": ["7D", "8S", "2C"],
        "you": {
            "seat": 1,
            "hole": ["AS", "KD"],
            "chaos_hand": ["poker.spy_card", "poker.wild_card"],
            "needs": [{"target": [0, 2]}, {"card": ["7D", "8S", "2C"]}],
            "legal": ["fold", "call", "raise", "all_in", "play_card"],
            "playable_cards": [0, 1],
            "to_call": 40,
        },
    }
    original = json.loads(json.dumps(view))
    hidden = poker_takeover_view(view)
    assert view == original
    assert hidden == {
        **original,
        "you": {
            **original["you"],
            "chaos_hand": [],
            "needs": [],
            "gag": None,  # a Mordaça never goes with the takeover's bets either
            "legal": ["fold", "call", "raise", "all_in"],
            "playable_cards": [],
        },
    }
    assert poker_takeover_view({"game": "poker", "you": None}) == {"game": "poker", "you": None}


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


def test_a_gagged_call_round_trips_through_the_store() -> None:
    """Wave 1 spec §11.3: a Mordaça goes with a call, a raise or an all-in; the log keeps it only
    when it does, so older rows and new ones of the same action match."""
    for action in (
        PokerAction("call", 1, gag=0),
        PokerAction("raise", 2, amount=120, gag=1),
        PokerAction("all_in", 0, gag=0),
    ):
        stored = json.loads(json.dumps(POKER.action_to_json(action)))
        assert stored["gag"] == action.gag
        assert POKER.action_from_json(stored) == action
    plain = POKER.action_to_json(PokerAction("call", 1))
    assert plain == {"kind": "call", "seat": 1}
    assert POKER.action_from_json(plain) == PokerAction("call", 1)


def test_takeover_view_hides_the_gag() -> None:
    view = {
        "you": {
            "chaos_hand": ["poker.gag"],
            "playable_cards": [],
            "needs": [{}],
            "gag": 0,
            "legal": ["fold", "call", "raise"],
        }
    }
    hidden = poker_takeover_view(view)["you"]
    assert (
        hidden["gag"] is None
        and hidden["chaos_hand"] == []
        and hidden["legal"] == view["you"]["legal"]
    )


def test_a_gag_spends_a_card() -> None:
    assert spends_a_card(PokerAction("call", 0, gag=0))
    assert spends_a_card(PokerAction("play_card", 0, index=0))
    assert not spends_a_card(PokerAction("call", 0))
    assert not spends_a_card(BlackjackAction("hit", 0))
