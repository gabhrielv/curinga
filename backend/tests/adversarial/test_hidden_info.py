"""Adversarial: no player-facing payload may leak hidden information (spec §7.1.6, decision 3)."""

from __future__ import annotations

import json
import random
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

from fastapi import FastAPI
from httpx import AsyncClient

from app.engine.blackjack.events import CURSED_CARD
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.events.catalog import ActiveEvent
from app.services.room_config import BlackjackRoomConfig
from tests.integration.test_realtime import FakeConnection, eventually, make_user

R = BlackjackRules()


def _random_match(seed: bytes, rng: random.Random) -> Iterator[BlackjackState]:
    cfg = BlackjackConfig(
        seats=3,
        events_mode=EventsMode.DRAFT,
        initial_hands=(("blackjack.moving_target",), (), ("blackjack.cursed_card",)),
    )
    state = R.setup(cfg, seed)
    while state.phase is not Phase.OVER:
        yield state
        movers = [s.seat for s in state.seats if R.legal_actions(state, s.seat)]
        seat = rng.choice(movers)
        kind = rng.choice(R.legal_actions(state, seat))
        index = R.playable_indices(state, seat)[0] if kind == "play_card" else 0
        state = R.apply(state, Action(kind, seat, amount=10, index=index)).state  # type: ignore[arg-type]
    yield state


def test_views_never_leak_the_hole_card_other_hands_the_shoe_or_secrets() -> None:
    rng = random.Random(7)
    for match in range(30):
        for state in _random_match(match.to_bytes(16, "big"), rng):
            hole = state.dealer[1] if len(state.dealer) >= 2 else None
            for seat in (0, 1, 2, None):
                view = R.view(state, seat)
                text = json.dumps(view)
                for hidden in ("rng", "shoe_pos", "curse_index", "secret", '"shoe"'):
                    assert hidden not in text
                if not state.dealer_revealed and hole is not None:
                    assert view["dealer"]["hidden"] == 1 and view["dealer"]["cards"] == [
                        state.dealer[0]
                    ]
                assert all(other["chaos_hand"] is None for other in view["seats"])
                last = view["last_round"]
                if last is not None:  # the public outcome of the settled round
                    assert "chaos_hand" not in json.dumps(last)
                    assert [o["seat"] for o in last["seats"]] == [0, 1, 2]
                    for outcome in last["seats"]:
                        assert outcome["delta"] == last["deltas"][outcome["seat"]]
                        # equal to the hands' sum, unless a cursed loss was capped at the stack
                        assert outcome["delta"] >= sum(h["delta"] for h in outcome["hands"])
                if seat is None:
                    assert view["you"] is None
                else:  # a seat sees its own hand only
                    assert view["you"]["chaos_hand"] == list(state.seats[seat].chaos_hand)


def test_the_cursed_card_position_stays_secret_until_dealt() -> None:
    state = R.setup(BlackjackConfig(seats=2), bytes(16))
    state = replace(
        state,
        curse_index=5,
        scheduler=replace(
            state.scheduler, active=(ActiveEvent(CURSED_CARD, {}, None, 3, {"offset": 5}),)
        ),
    )
    view = R.view(state, 0)
    assert view["events"]["active"][0] == {
        "id": CURSED_CARD,
        "params": {},
        "owner": None,
        "remaining": 3,
    }
    assert "offset" not in json.dumps(view)


async def test_a_player_never_receives_another_player_s_chaos_hand(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    host, friend = await make_user(app, "spy_host"), await make_user(app, "spy_friend")
    config = BlackjackRoomConfig(
        seats=3, events_mode="chosen", chosen_events=("blackjack.moving_target",)
    )
    room, token = await rooms.create(host, config)
    room.hands[f"user:{friend.id}"] = ("blackjack.cursed_card",)  # never drawn by the pool
    c_host, c_friend = FakeConnection(), FakeConnection()
    await rooms.join(c_host, host, token)
    await rooms.join(c_friend, friend, token)
    await rooms.take_seat(c_host, host, 0)
    await rooms.take_seat(c_friend, friend, 1)
    await rooms.start_match(c_host, host)
    assert room.match is not None
    seed_hex = room.match.seed.hex()
    friend_view = c_friend.last("match_view")
    assert friend_view is not None and friend_view["view"]["you"]["chaos_hand"] == [CURSED_CARD]

    # The friend leaves (a bot takes the seat); the host stays and plays by timeouts to the end.
    await rooms.leave(c_friend, friend)
    await eventually(lambda: room.match is not None and room.match.finished, timeout=60)
    before_over = c_host.sent[
        : next(i for i, m in enumerate(c_host.sent) if m["type"] == "match_over")
    ]
    text = json.dumps(before_over)
    assert CURSED_CARD not in json.dumps(c_host.sent)  # not even after the end
    assert seed_hex not in text
    over = c_host.last("match_over")
    assert over is not None and over["seed"] == seed_hex  # revealed only at the end


async def test_a_running_match_has_no_replay(
    app: FastAPI, services: Any, client: AsyncClient
) -> None:
    """There is no replay at all (spec F3 §7.4): nothing about a running match leaves by URL."""
    rooms, _ = services
    host = await make_user(app, "early_replay")
    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
    conn = FakeConnection()
    await rooms.join(conn, host, token)
    await rooms.take_seat(conn, host, 0)
    await rooms.start_match(conn, host)
    assert room.match is not None
    await eventually(lambda: room.match is not None)
    r = await client.get(f"/api/replays/{room.match.id}")
    assert r.status_code == 404 and "NOT_FOUND" in r.json()["error"]
    assert room.match.seed.hex() not in r.text
