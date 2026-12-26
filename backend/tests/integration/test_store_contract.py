"""What the services may count on from where things are stored (spec 2026-12-25, "A porta do
armazenamento"): every store keeps this contract, whatever is behind it."""

from __future__ import annotations

import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from fastapi import FastAPI

from app.db.store import SqlStore
from app.local.store import MemoryStore
from app.services.store import ProgressRecord, Store
from tests.integration.test_realtime import make_user

SEED = bytes(range(16))
COMMIT = "a" * 64
CONFIG = {"game": "poker", "seats": 2}


@pytest.fixture(params=["postgres", "document"])
async def home(request: pytest.FixtureRequest, app: FastAPI) -> tuple[Store, uuid.UUID, str]:
    """A store, and the account it knows, with its name."""
    if request.param == "postgres":
        user = await make_user(app, "ana_store")
        return SqlStore(app.state.db), user.id, user.username
    memory = MemoryStore(None, nowhere)
    return memory, memory.player.id, memory.player.username


async def nowhere(document: str) -> None:
    """A save that keeps nothing."""


@pytest.fixture
def store(home: tuple[Store, uuid.UUID, str]) -> Store:
    return home[0]


@pytest.fixture
def me(home: tuple[Store, uuid.UUID, str]) -> uuid.UUID:
    return home[1]


async def room_of(store: Store, me: uuid.UUID) -> uuid.UUID:
    room_id = uuid.uuid4()
    async with store.unit() as unit:
        await unit.add_room(
            id=room_id, token_hash=room_id.hex, host_id=me, game="poker", config=CONFIG
        )
        await unit.commit()
    return room_id


async def match_of(
    store: Store, *, room_id: uuid.UUID | None = None, run_id: uuid.UUID | None = None
) -> uuid.UUID:
    match_id = uuid.uuid4()
    async with store.unit() as unit:
        await unit.add_match(
            id=match_id,
            room_id=room_id,
            run_id=run_id,
            game="poker",
            config=CONFIG,
            seed_commit=COMMIT,
            seed=SEED,
            rules_version=7,
            seats=[{"kind": "user", "name": "ana", "holder": "user:1"}],
        )
        await unit.commit()
    return match_id


async def begin(store: Store, me: uuid.UUID) -> uuid.UUID | None:
    run_id = uuid.uuid4()
    async with store.unit() as unit:
        added = await unit.add_run(
            id=run_id,
            user_id=me,
            creditor="casa",
            ascension=1,
            infinite=0,
            seed=SEED,
            commit=COMMIT,
            run_version=3,
            state={"floor": 0},
        )
        await unit.commit()
    return run_id if added else None


async def step(store: Store, run_id: uuid.UUID, seq: int, **changes: Any) -> bool:
    values: dict[str, Any] = {
        "status": "active",
        "state": {"floor": seq},
        "result": None,
        "run_version": 3,
    }
    match_id = changes.pop("match_id", None)
    async with store.unit() as unit:
        kept = await unit.add_step(run_id, seq, {"kind": "go"}, match_id, **{**values, **changes})
        await unit.commit()
    return kept


async def test_nothing_is_kept_without_a_commit(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    match_id = await match_of(store, room_id=room_id)
    async with store.unit() as unit:
        await unit.close_room(room_id)
        await unit.finish_match(match_id, "finished", {"winners": [0]})
    with pytest.raises(RuntimeError):
        async with store.unit() as unit:
            await unit.save_room_hands(room_id, {"user:1": ["x"]})
            raise RuntimeError("an error on the way")
    async with store.unit() as unit:
        assert [row.id for row in await unit.open_rooms()] == [room_id]
        found = await unit.in_progress_match(room_id)
        assert found is not None and found.id == match_id
        assert await unit.room_hands(room_id) == {}


async def test_what_is_written_is_read_in_the_same_unit(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    match_id = await match_of(store, room_id=room_id)
    async with store.unit() as unit:
        await unit.finish_match(match_id, "aborted", None)
        row = await unit.get_match(match_id)
        assert row is not None and row.status == "aborted"
        await unit.commit()
        await unit.close_room(room_id)  # a unit goes on after a commit
        await unit.commit()
    async with store.unit() as unit:
        assert await unit.open_rooms() == []


async def test_a_room_comes_back_with_its_last_config(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    async with store.unit() as unit:
        await unit.update_room_config(room_id, {**CONFIG, "seats": 4})
        await unit.commit()
    async with store.unit() as unit:
        (row,) = await unit.open_rooms()
    assert (row.id, row.token_hash, row.host_id) == (room_id, room_id.hex, me)
    assert row.config == {**CONFIG, "seats": 4}


async def test_a_match_and_its_actions_come_back_in_order(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    match_id = await match_of(store, room_id=room_id)
    moves: list[Mapping[str, Any]] = [{"kind": "bet", "amount": n} for n in range(12)]
    for seq in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12):
        async with store.unit() as unit:
            await unit.add_action(match_id, seq, "user:1", moves[seq - 1])
            await unit.commit()
    async with store.unit() as unit:
        row = await unit.get_match(match_id)
        assert await unit.actions(match_id) == moves
        assert await unit.actions(uuid.uuid4()) == []
        assert await unit.get_match(uuid.uuid4()) is None
    assert row is not None
    assert (row.id, row.room_id, row.run_id, row.game) == (match_id, room_id, None, "poker")
    assert (row.config, row.seed, row.seed_commit, row.rules_version) == (CONFIG, SEED, COMMIT, 7)
    assert row.status == "in_progress"
    assert row.seats == [{"kind": "user", "name": "ana", "holder": "user:1"}]


async def test_the_last_match_in_play_is_the_one_found(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    first = await match_of(store, room_id=room_id)
    second = await match_of(store, room_id=room_id)
    async with store.unit() as unit:
        found = await unit.in_progress_match(room_id)
        assert found is not None and found.id == second
        await unit.finish_match(second, "finished", {"winners": [0]})
        await unit.commit()
        found = await unit.in_progress_match(room_id)
        assert found is not None and found.id == first
        assert await unit.in_progress_match(uuid.uuid4()) is None


async def test_hands_are_replaced_by_holder(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    async with store.unit() as unit:
        await unit.save_room_hands(room_id, {"user:1": ("a", "b"), "bot:1": ("c",)})
        await unit.commit()
        await unit.save_room_hands(room_id, {"user:1": ("d",)})
        await unit.commit()
    async with store.unit() as unit:
        assert await unit.room_hands(room_id) == {"user:1": ["d"], "bot:1": ["c"]}


async def test_a_name_is_found_by_its_account(home: tuple[Store, uuid.UUID, str]) -> None:
    store, me, name = home
    async with store.unit() as unit:
        assert await unit.username_of(me) == name
        assert await unit.username_of(uuid.uuid4()) is None


async def test_a_second_active_run_is_refused(store: Store, me: uuid.UUID) -> None:
    run_id = await begin(store, me)
    assert run_id is not None
    assert await begin(store, me) is None
    async with store.unit() as unit:
        row = await unit.active_run(me)
        assert await unit.active_run(uuid.uuid4()) is None
    assert row is not None
    assert (row.id, row.user_id, row.creditor) == (run_id, me, "casa")
    assert (row.ascension, row.infinite, row.seed, row.commit) == (1, 0, SEED, COMMIT)
    assert (row.run_version, row.version, row.state) == (3, 0, {"floor": 0})


async def test_a_step_out_of_turn_is_refused(store: Store, me: uuid.UUID) -> None:
    run_id = await begin(store, me)
    assert run_id is not None
    assert await step(store, run_id, 1, run_version=4)
    assert not await step(store, run_id, 3)
    assert not await step(store, run_id, 1)
    async with store.unit() as unit:
        row = await unit.active_run(me)
    assert row is not None and (row.version, row.state, row.run_version) == (1, {"floor": 1}, 4)


async def test_a_finished_run_takes_no_step(store: Store, me: uuid.UUID) -> None:
    run_id = await begin(store, me)
    assert run_id is not None
    assert await step(store, run_id, 1, status="lost", result={"won": False})
    assert not await step(store, run_id, 2)
    async with store.unit() as unit:
        assert await unit.active_run(me) is None
    assert await begin(store, me) is not None  # and another may begin


async def test_a_fight_settles_once(store: Store, me: uuid.UUID) -> None:
    run_id = await begin(store, me)
    assert run_id is not None
    fight = await match_of(store, run_id=run_id)
    async with store.unit() as unit:
        found = await unit.fight_in_play(run_id)
        assert found is not None and (found.id, found.run_id) == (fight, run_id)
        assert not await unit.is_settled(fight)
        await unit.finish_match(fight, "finished", {"winners": [0]})
        await unit.commit()
        assert await unit.fight_in_play(run_id) is None
    assert await step(store, run_id, 1, match_id=fight)
    async with store.unit() as unit:
        assert await unit.is_settled(fight)


async def test_progress_begins_empty_and_is_kept(store: Store, me: uuid.UUID) -> None:
    async with store.unit() as unit:
        assert await unit.progress(me) == ProgressRecord(0, 0, (), {})
        await unit.commit()
    after = ProgressRecord(2, 1, ("a0", "a1"), {"magnate": {"casa": 1}})
    async with store.unit() as unit:
        await unit.progress(me)
        await unit.save_progress(me, after)
        assert await unit.progress(me) == after
        await unit.commit()
    async with store.unit() as unit:
        assert await unit.progress(me) == after


async def test_a_review_is_kept_with_its_match(store: Store, me: uuid.UUID) -> None:
    room_id = await room_of(store, me)
    match_id = await match_of(store, room_id=room_id)
    async with store.unit() as unit:
        await unit.save_analysis(match_id, {"marks": []})
        await unit.commit()
        row = await unit.get_match(match_id)
    assert row is not None and row.analysis == {"marks": []}
