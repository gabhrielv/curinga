"""Adversarial: no player-facing payload may leak hidden information (spec §7.1.6, decision 3)."""

from __future__ import annotations

import json
import random
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from app.engine.blackjack.events import CURSED_CARD, FACE_UP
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
        action = Action(kind, seat, amount=10)
        if kind == "play_card":
            index = rng.choice(R.playable_indices(state, seat))
            asked = R.view(state, seat)["you"]["needs"][index]
            answers = {name: rng.choice(offered) for name, offered in asked.items()}
            action = Action(kind, seat, index=index, **answers)
        state = R.apply(state, action).state
    yield state


def test_views_never_leak_the_hole_card_other_hands_the_shoe_or_secrets() -> None:
    rng = random.Random(7)
    seen_hidden = 0
    for match in range(30):
        for state in _random_match(match.to_bytes(16, "big"), rng):
            hole = state.dealer[1] if len(state.dealer) >= 2 else None
            for seat in (0, 1, 2, None):
                view = R.view(state, seat)
                text = json.dumps(view)
                for hidden in ("rng", "shoe_pos", "curse_index", "secret", '"shoe"'):
                    assert hidden not in text
                if not state.dealer_revealed and hole is not None:
                    # the hole card shows only to the seat that played a Carta virada this round:
                    # to everyone else it stays hidden
                    if seat is not None and state.seats[seat].sees_hole:
                        assert view["dealer"]["hidden"] == 0 and view["dealer"]["cards"] == list(
                            state.dealer
                        )
                    else:
                        assert view["dealer"]["hidden"] == 1 and view["dealer"]["cards"] == [
                            state.dealer[0]
                        ]
                        seen_hidden += 1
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
    assert seen_hidden > 0  # the hole card was hidden from someone, many times


def test_face_up_played_shows_it_to_its_owner_only() -> None:
    """Carta virada on its owner's turn: they see the dealer's hole card until the round ends; no
    other seat, nor a spectator, sees it, nor its value in the dealer's total."""
    cfg = BlackjackConfig(
        seats=3, total_rounds=3, events_mode=EventsMode.RANDOM, initial_hands=((FACE_UP,), (), ())
    )
    state = R.setup(cfg, bytes(16))
    cards = ("TS", "TH", "TD", "9D", "9S", "8H", "7C", "8C")
    state = replace(state, shoe=cards + ("2C",) * 40, shoe_pos=0, curse_index=None)
    for seat in (0, 1, 2):
        state = R.apply(state, Action("bet", seat, amount=10)).state
    assert R.view(state, 0)["dealer"]["cards"] == ["9D"]
    transition = R.apply(state, Action("play_card", 0))
    assert "8C" not in json.dumps([f.data for f in transition.facts if f.public])
    state = transition.state
    while state.round_no == 1 and state.phase is Phase.PLAYING:
        owner = R.view(state, 0)["dealer"]
        assert (owner["hidden"], owner["cards"], owner["hole_shown"]) == (0, ["9D", "8C"], "you")
        for viewer in (1, 2, None):
            dealer = R.view(state, viewer)["dealer"]
            assert dealer["cards"] == ["9D"] and dealer["hidden"] == 1 and dealer["total"] == 9
            assert dealer["hole_shown"] is None  # nor that someone else sees it
        assert state.turn is not None
        state = R.apply(state, Action("stand", state.turn[0])).state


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


def _cursed_round(seed: int) -> Iterator[BlackjackState]:
    """One round of three seats with the cursed card armed somewhere in its next 15 cards, played
    with random legal actions."""
    rng = random.Random(seed)
    state = R.setup(
        BlackjackConfig(seats=3, events_mode=EventsMode.CHOSEN), seed.to_bytes(16, "big")
    )
    event = ActiveEvent(CURSED_CARD, {}, None, 3, {"offset": rng.randrange(15)})
    state = replace(
        state,
        curse_index=state.shoe_pos + event.secret["offset"],
        scheduler=replace(state.scheduler, active=(event,)),
    )
    while state.round_no == 1 and state.phase is not Phase.OVER:
        yield state
        movers = [s.seat for s in state.seats if R.legal_actions(state, s.seat)]
        seat = rng.choice(movers)
        kind = rng.choice([k for k in R.legal_actions(state, seat) if k != "play_card"])
        state = R.apply(state, Action(kind, seat, amount=10)).state  # type: ignore[arg-type]
    yield state


def test_cursed_at_appears_only_once_the_card_is_dealt() -> None:
    dealt = 0
    for seed in range(40):
        for state in _cursed_round(seed):
            armed = state.curse_index is not None  # the cursed card is still in the shoe
            for seat in (0, 1, 2, None):
                view = R.view(state, seat)
                text = json.dumps(view)
                assert "curse_index" not in text and "offset" not in text
                marks = [h["cursed_at"] for s in view["seats"] for h in s["hands"]]
                if armed:
                    assert marks == [None] * len(marks)
                last = view["last_round"]
                if armed and last is not None:
                    assert all(h["cursed_at"] is None for s in last["seats"] for h in s["hands"])
            hands = [h for s in state.seats for h in s.hands]
            if any(h.cursed_at is not None for h in hands):
                dealt += 1
                for seat in (0, 1, 2, None):  # once dealt, everyone sees which card it is
                    shown = [
                        h["cursed_at"] for s in R.view(state, seat)["seats"] for h in s["hands"]
                    ]
                    assert shown == [h.cursed_at for h in hands]
    assert dealt  # some rounds did deal it


def _dealt(upcard: str, hole: str) -> BlackjackState:
    """Two seats on 5+6 (they never stand at the deal) and the dealer's two cards."""
    state = R.setup(BlackjackConfig(seats=2), bytes(16))
    state = replace(state, shoe=("5S", "5H", upcard, "6S", "6H", hole, *state.shoe), shoe_pos=0)
    for seat in (0, 1):
        state = R.apply(state, Action("bet", seat, amount=10)).state
    assert state.phase is Phase.PLAYING
    return state


def test_peeked_depends_only_on_the_upcard() -> None:
    # The same upcard over different hole cards (no natural) gives every seat the same dealer.
    for upcard, holes in (
        ("AD", ("7C", "5C", "2H")),
        ("KD", ("7C", "2H", "9S")),
        ("9D", ("TC", "2H")),
    ):
        for seat in (0, 1, None):
            seen = [R.view(_dealt(upcard, hole), seat)["dealer"] for hole in holes]
            assert all(view == seen[0] for view in seen)
    # Over random seeds, peeked follows the upcard alone.
    for match in range(200):
        state = R.setup(BlackjackConfig(seats=2), match.to_bytes(16, "big"))
        for seat in (0, 1):
            state = R.apply(state, Action("bet", seat, amount=10)).state
        view = R.view(state, 0)
        upcard = view["last_round"]["dealer"] if state.phase is Phase.BETTING else view["dealer"]
        assert upcard["peeked"] is (upcard["cards"][0][0] in "ATJQK")


@pytest.mark.parametrize("leaves", [False, True])
async def test_a_player_never_receives_another_player_s_chaos_hand(
    app: FastAPI, services: Any, leaves: bool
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

    # The host plays by timeouts to the end; so does the friend, who never plays the card, unless
    # they leave: then a bot takes the seat, and playing the card on its turn makes it public.
    if leaves:
        await rooms.leave(c_friend, friend)
    await eventually(lambda: room.match is not None and room.match.finished, timeout=60)
    before_over = c_host.sent[
        : next(i for i, m in enumerate(c_host.sent) if m["type"] == "match_over")
    ]
    text = json.dumps(before_over)
    shown = [m for m in c_host.sent if CURSED_CARD in json.dumps(m)]
    if leaves and shown:
        assert shown[0]["type"] == "match_view"
        plays = shown[0]["view"]["plays"]
        assert [(p["id"], p["owner"]) for p in plays if p["id"] == CURSED_CARD] == [
            (CURSED_CARD, 1)
        ]
    else:
        assert not shown  # not even after the end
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
