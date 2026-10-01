import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.models import Match, MatchAction, Room, RoomHand, User, UserSession
from app.db.repositories import rooms as repo
from app.db.repositories import users as users_repo


async def _host(db: Any, name: str = "host_1") -> User:
    user = User(username=name, password_hash="$argon2id$stub", is_guest=False)
    db.add(user)
    await db.flush()
    return user


def _room(host: User, **overrides: Any) -> Room:
    fields: dict[str, Any] = {
        "token_hash": uuid.uuid4().hex + uuid.uuid4().hex,
        "host_id": host.id,
        "game": "blackjack",
        "config": {"seats": 2},
    }
    return Room(**(fields | overrides))


def _match(room: Room | None, **overrides: Any) -> Match:
    fields: dict[str, Any] = {
        "room_id": room.id if room else None,
        "game": "blackjack",
        "config": {"seats": 2},
        "seed_commit": "ab" * 32,
        "seed": bytes(16),
        "seats": [{"seat": 0, "user_id": None}],
    }
    return Match(**(fields | overrides))


async def test_rooms_and_matches_start_open_and_in_progress(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        room = _room(await _host(db))
        await repo.add_room(db, room)
        match = _match(room)
        await repo.add_match(db, match)
        await db.commit()
        assert room.status == "open" and room.closed_at is None
        assert match.status == "in_progress" and match.ended_at is None and match.result is None
        assert room.created_at.tzinfo is not None and match.started_at.tzinfo is not None


async def test_an_action_sequence_number_is_written_once(app: FastAPI) -> None:
    """The event log never holds two actions for one version: a double submit cannot apply twice."""
    async with app.state.db.session() as db:
        match = _match(None)
        await repo.add_match(db, match)
        await repo.add_action(db, match.id, 1, "system", {"kind": "timeout"})
        await db.commit()
        with pytest.raises(IntegrityError, match="pk_match_actions"):
            await repo.add_action(db, match.id, 1, "system", {"kind": "timeout"})


async def test_actions_come_back_in_sequence_order(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        match = _match(None)
        await repo.add_match(db, match)
        for seq in (2, 3, 1):
            await repo.add_action(db, match.id, seq, f"user:{seq}", {"kind": "hit", "n": seq})
        await db.commit()
        assert [a.seq for a in await repo.actions(db, match.id)] == [1, 2, 3]


@pytest.mark.parametrize("seq", [0, -1])
async def test_action_sequence_numbers_start_at_one(app: FastAPI, seq: int) -> None:
    async with app.state.db.session() as db:
        match = _match(None)
        await repo.add_match(db, match)
        with pytest.raises(IntegrityError, match="ck_match_actions_seq_positive"):
            await repo.add_action(db, match.id, seq, "system", {"kind": "timeout"})


@pytest.mark.parametrize("seed", [bytes(15), bytes(17)])
async def test_a_match_seed_is_exactly_16_bytes(app: FastAPI, seed: bytes) -> None:
    async with app.state.db.session() as db:
        with pytest.raises(IntegrityError, match="ck_matches_seed_16_bytes"):
            await repo.add_match(db, _match(None, seed=seed))


async def test_two_matches_may_share_a_seed(app: FastAPI) -> None:
    """No unique constraint on matches.seed: a violation would print the secret seed in the log."""
    async with app.state.db.session() as db:
        await repo.add_match(db, _match(None, seed=b"s" * 16))
        await repo.add_match(db, _match(None, seed=b"s" * 16))
        await db.commit()


@pytest.mark.parametrize(
    ("model", "field", "value", "constraint"),
    [
        ("room", "status", "paused", "ck_rooms_status"),
        ("room", "game", "uno", "ck_rooms_game"),
        ("match", "status", "paused", "ck_matches_status"),
        ("match", "game", "uno", "ck_matches_game"),
        ("match", "seed_commit", "not-a-hash", "ck_matches_seed_commit_hex"),
    ],
)
async def test_closed_vocabularies_are_enforced(
    app: FastAPI, model: str, field: str, value: str, constraint: str
) -> None:
    async with app.state.db.session() as db:
        host = await _host(db)
        if model == "room":
            db.add(_room(host, **{field: value}))
        else:
            db.add(_match(None, **{field: value}))
        with pytest.raises(IntegrityError, match=constraint):
            await db.commit()


async def test_closing_a_room_keeps_its_matches_and_finishing_a_match_records_the_end(
    app: FastAPI,
) -> None:
    async with app.state.db.session() as db:
        room = _room(await _host(db))
        await repo.add_room(db, room)
        match = _match(room)
        await repo.add_match(db, match)
        await repo.close_room(db, room.id)
        await repo.finish_match(db, match.id, "finished", {"winners": [0]})
        await db.commit()
        await db.refresh(room)
        await db.refresh(match)
        assert room.status == "closed" and room.closed_at is not None
        assert match.status == "finished" and match.ended_at is not None
        assert match.result == {"winners": [0]}
        assert [r.id for r in await repo.open_rooms(db)] == []


async def test_in_progress_match_is_the_latest_running_one(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        room = _room(await _host(db))
        await repo.add_room(db, room)
        old = _match(room, status="finished")
        await repo.add_match(db, old)
        running = _match(room)
        await repo.add_match(db, running)
        await db.commit()
        found = await repo.in_progress_match(db, room.id)
        assert found is not None and found.id == running.id


async def test_room_hands_are_saved_per_holder_and_replaced_on_the_next_save(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        room = _room(await _host(db))
        await repo.add_room(db, room)
        await repo.save_room_hands(db, room.id, {"user:a": ["x"], "bot:1": []})
        await repo.save_room_hands(db, room.id, {"user:a": ["x", "y"]})
        await db.commit()
        assert await repo.room_hands(db, room.id) == {"user:a": ["x", "y"], "bot:1": []}


async def test_deleting_a_room_drops_its_hands_but_keeps_its_matches(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        room = _room(await _host(db))
        await repo.add_room(db, room)
        await repo.save_room_hands(db, room.id, {"user:a": ["x"]})
        match = _match(room)
        await repo.add_match(db, match)
        await db.commit()
        await db.delete(room)
        await db.commit()
        assert await db.scalar(select(func.count()).select_from(RoomHand)) == 0
        await db.refresh(match)
        assert match.room_id is None


async def test_deleting_a_match_drops_its_actions(app: FastAPI) -> None:
    async with app.state.db.session() as db:
        match = _match(None)
        await repo.add_match(db, match)
        await repo.add_action(db, match.id, 1, "system", {"kind": "timeout"})
        await db.commit()
        await db.delete(match)
        await db.commit()
        assert await db.scalar(select(func.count()).select_from(MatchAction)) == 0


async def test_stale_guests_are_deleted_with_their_sessions_and_rooms(app: FastAPI) -> None:
    now = datetime.now(UTC)
    async with app.state.db.session() as db:
        stale = User(username="guest_old", is_guest=True, last_seen_at=now - timedelta(days=31))
        fresh = User(username="guest_new", is_guest=True, last_seen_at=now)
        full = User(
            username="old_full",
            password_hash="$argon2id$stub",
            is_guest=False,
            last_seen_at=now - timedelta(days=90),
        )
        db.add_all([stale, fresh, full])
        await db.flush()
        db.add(UserSession(user_id=stale.id, token_hash="c" * 64, expires_at=now))
        await repo.add_room(db, _room(stale))
        await db.commit()
        assert await users_repo.delete_stale_guests(db, now - timedelta(days=30)) == 1
        await db.commit()
        names = set(await db.scalars(select(User.username)))
        assert names == {"guest_new", "old_full"}
        assert await db.scalar(select(func.count()).select_from(UserSession)) == 0
        assert await db.scalar(select(func.count()).select_from(Room)) == 0
