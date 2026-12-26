"""The store of the browser: one document, whole or not at all."""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

import pytest

from app.engine.version import RULES_VERSION, RUN_VERSION
from app.local.store import SAVE_VERSION, MemoryStore, NewerSaveError
from app.services.store import ProgressRecord

SEED = bytes(range(16))


class Disk:
    """What the page keeps: the last document it was given, unless it is broken."""

    def __init__(self) -> None:
        self.saved: str | None = None
        self.broken = False
        self.writes = 0

    async def save(self, document: str) -> None:
        await asyncio.sleep(0)
        if self.broken:
            raise OSError("QuotaExceededError")
        self.saved = document
        self.writes += 1


async def add_match(store: MemoryStore, **over: Any) -> uuid.UUID:
    match_id = uuid.uuid4()
    values: dict[str, Any] = {
        "id": match_id,
        "room_id": None,
        "run_id": None,
        "game": "chess",
        "config": {"game": "chess"},
        "seed_commit": "a" * 64,
        "seed": SEED,
        "rules_version": RULES_VERSION,
        "seats": [{"kind": "user"}],
    }
    async with store.unit() as unit:
        await unit.add_match(**{**values, **over})
        await unit.commit()
    return match_id


async def add_room(store: MemoryStore) -> uuid.UUID:
    room_id = uuid.uuid4()
    async with store.unit() as unit:
        await unit.add_room(
            id=room_id, token_hash=room_id.hex, host_id=store.player.id, game="chess", config={}
        )
        await unit.commit()
    return room_id


async def end(store: MemoryStore, match_id: uuid.UUID) -> None:
    async with store.unit() as unit:
        await unit.finish_match(match_id, "finished", {"winners": [0]})
        await unit.commit()


async def test_the_document_opens_again_as_it_was() -> None:
    disk = Disk()
    store = MemoryStore(None, disk.save)
    room_id = await add_room(store)
    match_id = await add_match(store, room_id=room_id)
    async with store.unit() as unit:
        await unit.add_action(match_id, 1, "user:x", {"kind": "move", "to": "é4"})
        await unit.save_room_hands(room_id, {"user:x": ("lava",)})
        await unit.progress(store.player.id)
        await unit.save_progress(store.player.id, ProgressRecord(3, 0, ("a0",), {"b": {"casa": 2}}))
        await unit.commit()
    await store.update_player("en", {"volume": 0.5})

    again = MemoryStore(disk.saved, disk.save)
    assert again.player == store.player and again.player.settings == {"volume": 0.5}
    async with store.unit() as one, again.unit() as other:
        for unit in (one, other):
            match = await unit.get_match(match_id)
            assert match is not None and match.seed == SEED and match.room_id == room_id
        assert await other.actions(match_id) == [{"kind": "move", "to": "é4"}]
        assert await other.room_hands(room_id) == {"user:x": ["lava"]}
        assert await one.open_rooms() == await other.open_rooms()
        assert await other.progress(store.player.id) == await one.progress(store.player.id)


async def test_the_player_is_the_same_from_the_first_time_on() -> None:
    disk = Disk()
    first = MemoryStore(None, disk.save)
    assert (first.player.locale, first.player.username) == ("pt-BR", "Você")
    await first.update_player("en", None)
    again = MemoryStore(disk.saved, disk.save)
    assert (again.player.id, again.player.username) == (first.player.id, "You")


async def test_a_new_game_speaks_the_browsers_language_and_a_saved_one_its_own() -> None:
    disk = Disk()
    first = MemoryStore(None, disk.save, "en")
    assert (first.player.locale, first.player.username) == ("en", "You")
    await first.update_player("pt-BR", None)
    assert MemoryStore(disk.saved, disk.save, "en").player.locale == "pt-BR"


async def test_what_was_committed_is_saved_before_the_commit_returns() -> None:
    disk = Disk()
    store = MemoryStore(None, disk.save)
    room_id = await add_room(store)
    assert disk.saved is not None and room_id.hex in disk.saved.replace("-", "")
    async with store.unit() as unit:
        await unit.close_room(room_id)
    assert disk.writes == 1  # nothing committed, nothing written


async def test_a_save_that_fails_does_not_stop_the_game() -> None:
    disk = Disk()
    store = MemoryStore(None, disk.save)
    disk.broken = True
    room_id = await add_room(store)
    async with store.unit() as unit:
        assert [row.id for row in await unit.open_rooms()] == [room_id]
    disk.broken = False
    await add_match(store, room_id=room_id)  # and the next one that works has it all
    async with MemoryStore(disk.saved, disk.save).unit() as unit:
        assert await unit.in_progress_match(room_id) is not None


async def test_two_units_at_once_lose_nothing() -> None:
    disk = Disk()
    store = MemoryStore(None, disk.save)
    rooms = await asyncio.gather(*(add_room(store) for _ in range(5)))
    async with MemoryStore(disk.saved, disk.save).unit() as unit:
        assert {row.id for row in await unit.open_rooms()} == set(rooms)


async def test_what_ended_leaves_but_for_the_last_of_each() -> None:
    disk = Disk()
    store = MemoryStore(None, disk.save)
    room_id = await add_room(store)
    ended = [await add_match(store, room_id=room_id) for _ in range(3)]
    for match_id in ended:
        await end(store, match_id)
    playing = await add_match(store, room_id=room_id)
    async with store.unit() as unit:
        assert [await unit.get_match(m) is not None for m in ended] == [False, False, True]
        assert await unit.get_match(playing) is not None

    runs = []
    for _ in range(3):
        runs.append(uuid.uuid4())
        async with store.unit() as unit:
            assert await unit.add_run(
                id=runs[-1],
                user_id=store.player.id,
                creditor="casa",
                ascension=0,
                infinite=0,
                seed=SEED,
                commit="a" * 64,
                run_version=RUN_VERSION,
                state={},
            )
            assert await unit.add_step(
                runs[-1], 1, {}, None, status="lost", state={}, result={}, run_version=RUN_VERSION
            )
            await unit.close_room(room_id)
            await unit.commit()
    document = json.loads(disk.saved or "")
    assert list(document["runs"]) == [str(runs[-1])]
    second = await add_room(store)
    async with store.unit() as unit:
        await unit.close_room(second)
        await unit.commit()
    assert list(json.loads(disk.saved or "")["rooms"]) == [str(second)]


@pytest.mark.parametrize("name", ["save_version", "run_version", "rules_version"])
async def test_a_save_of_a_newer_game_is_left_alone(name: str) -> None:
    disk = Disk()
    await add_room(MemoryStore(None, disk.save))
    document = json.loads(disk.saved or "")
    versions = {
        "save_version": SAVE_VERSION,
        "run_version": RUN_VERSION,
        "rules_version": RULES_VERSION,
    }
    assert {key: document[key] for key in versions} == versions
    document[name] += 1
    with pytest.raises(NewerSaveError):
        MemoryStore(json.dumps(document), disk.save)
    document[name] -= 2  # an older one opens
    if name != "save_version":
        MemoryStore(json.dumps(document), disk.save)
    assert disk.writes == 1
