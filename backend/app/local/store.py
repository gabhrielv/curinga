"""The services' store in the browser: one document of text, which the page keeps. A unit works on
its own copy of it, and a commit replaces it whole, so no write is ever half done."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any

from app.engine.version import RULES_VERSION, RUN_VERSION
from app.services.store import Json, MatchRecord, ProgressRecord, RoomRow, RunRecord

log = logging.getLogger("curinga.local")

SAVE_VERSION = 1  # how the document is written
VERSIONS = {
    "save_version": SAVE_VERSION,
    "run_version": RUN_VERSION,
    "rules_version": RULES_VERSION,
}
Save = Callable[[str], Awaitable[None]]


class NewerSaveError(Exception):
    """The save was written by a newer game than this page's: it is not ours to touch."""


@dataclass(frozen=True)
class LocalPlayer:
    """The only player there is, who has no name of their own."""

    id: uuid.UUID
    locale: str = "pt-BR"
    settings: Json = field(default_factory=dict)

    @property
    def username(self) -> str:
        return "You" if self.locale == "en" else "Você"


def _empty(locale: str) -> dict[str, Any]:
    player = {"id": str(uuid.uuid4()), "locale": locale, "settings": {}}
    return {**VERSIONS, "player": player, "rooms": {}, "matches": {}, "runs": {}, "progress": {}}


def _drop_all_but_the_last(rows: dict[str, Any], ongoing: str) -> None:
    """What ended leaves, but for the last one, so the document does not grow for ever."""
    for key in [key for key, row in rows.items() if row["status"] != ongoing][:-1]:
        del rows[key]


class MemoryStore:
    def __init__(self, saved: str | None, save: Save, locale: str = "pt-BR") -> None:
        """``saved``: the last document ``save`` was given; without one, a new game begins in
        ``locale``. Raises ``NewerSaveError``."""
        document = _empty(locale) if saved is None else json.loads(saved)
        if any(document[name] > version for name, version in VERSIONS.items()):
            raise NewerSaveError
        self._text = json.dumps(document)
        self._save = save
        self._one_at_a_time = asyncio.Lock()
        self.player = self._player(document)

    @staticmethod
    def _player(document: Json) -> LocalPlayer:
        row = document["player"]
        return LocalPlayer(uuid.UUID(row["id"]), row["locale"], row["settings"])

    async def update_player(self, locale: str | None, settings: Json | None) -> LocalPlayer:
        async with self.unit() as unit:
            row = unit.document["player"]
            if locale is not None:
                row["locale"] = locale
            row["settings"] = {**row["settings"], **(settings or {})}
            await unit.commit()
        return self.player

    @asynccontextmanager
    async def unit(self) -> AsyncIterator[MemoryUnit]:
        async with self._one_at_a_time:
            yield MemoryUnit(self, json.loads(self._text))

    async def keep(self, document: dict[str, Any]) -> None:
        document.update(VERSIONS)
        _drop_all_but_the_last(document["rooms"], "open")
        _drop_all_but_the_last(document["matches"], "in_progress")
        _drop_all_but_the_last(document["runs"], "active")
        self._text = json.dumps(document, ensure_ascii=False, separators=(",", ":"))
        self.player = self._player(document)
        try:
            await self._save(self._text)
        except Exception as exc:  # no room left, or a private window: the game plays on
            log.warning("the game was not saved (%s)", type(exc).__name__)


class MemoryUnit:
    def __init__(self, store: MemoryStore, document: dict[str, Any]) -> None:
        self.store = store
        self.document = document

    async def commit(self) -> None:
        await self.store.keep(self.document)

    # ----------------------------------------------------------------- rooms
    async def add_room(
        self, *, id: uuid.UUID, token_hash: str, host_id: uuid.UUID, game: str, config: Json
    ) -> None:
        self.document["rooms"][str(id)] = {
            "token_hash": token_hash,
            "host_id": str(host_id),
            "config": dict(config),
            "status": "open",
            "hands": {},
        }

    async def open_rooms(self) -> Sequence[RoomRow]:
        return [
            RoomRow(uuid.UUID(key), row["token_hash"], uuid.UUID(row["host_id"]), row["config"])
            for key, row in self.document["rooms"].items()
            if row["status"] == "open"
        ]

    async def close_room(self, room_id: uuid.UUID) -> None:
        self.document["rooms"][str(room_id)]["status"] = "closed"

    async def update_room_config(self, room_id: uuid.UUID, config: Json) -> None:
        self.document["rooms"][str(room_id)]["config"] = dict(config)

    async def room_hands(self, room_id: uuid.UUID) -> dict[str, list[str]]:
        hands: dict[str, list[str]] = self.document["rooms"][str(room_id)]["hands"]
        return dict(hands)

    async def save_room_hands(self, room_id: uuid.UUID, hands: Mapping[str, Sequence[str]]) -> None:
        kept = self.document["rooms"][str(room_id)]["hands"]
        kept.update({holder: list(cards) for holder, cards in hands.items()})

    async def username_of(self, user_id: uuid.UUID) -> str | None:
        player = self.store.player
        return player.username if user_id == player.id else None

    # --------------------------------------------------------------- matches
    async def add_match(
        self,
        *,
        id: uuid.UUID,
        room_id: uuid.UUID | None,
        run_id: uuid.UUID | None,
        game: str,
        config: Json,
        seed_commit: str,
        seed: bytes,
        rules_version: int,
        seats: Sequence[Json],
    ) -> None:
        self.document["matches"][str(id)] = {
            "room_id": str(room_id) if room_id else None,
            "run_id": str(run_id) if run_id else None,
            "game": game,
            "config": dict(config),
            "seed": seed.hex(),
            "seed_commit": seed_commit,
            "rules_version": rules_version,
            "seats": list(seats),
            "status": "in_progress",
            "analysis": None,
            "actions": [],
        }

    def _record(self, key: str) -> MatchRecord:
        row = self.document["matches"][key]
        return MatchRecord(
            id=uuid.UUID(key),
            room_id=uuid.UUID(row["room_id"]) if row["room_id"] else None,
            run_id=uuid.UUID(row["run_id"]) if row["run_id"] else None,
            game=row["game"],
            config=row["config"],
            seed=bytes.fromhex(row["seed"]),
            seed_commit=row["seed_commit"],
            rules_version=row["rules_version"],
            seats=row["seats"],
            status=row["status"],
            analysis=row["analysis"],
        )

    def _last_in_play(self, owner: str, id: uuid.UUID) -> MatchRecord | None:
        for key, row in reversed(self.document["matches"].items()):
            if row[owner] == str(id) and row["status"] == "in_progress":
                return self._record(key)
        return None

    async def get_match(self, match_id: uuid.UUID) -> MatchRecord | None:
        key = str(match_id)
        return self._record(key) if key in self.document["matches"] else None

    async def in_progress_match(self, room_id: uuid.UUID) -> MatchRecord | None:
        return self._last_in_play("room_id", room_id)

    async def add_action(self, match_id: uuid.UUID, seq: int, actor: str, action: Json) -> None:
        self.document["matches"][str(match_id)]["actions"].append(dict(action))

    async def actions(self, match_id: uuid.UUID) -> Sequence[Json]:
        row = self.document["matches"].get(str(match_id))
        return list(row["actions"]) if row is not None else []

    async def finish_match(self, match_id: uuid.UUID, status: str, result: Json | None) -> None:
        self.document["matches"][str(match_id)]["status"] = status

    async def save_analysis(self, match_id: uuid.UUID, analysis: Json) -> None:
        row = self.document["matches"].get(str(match_id))
        if row is not None:  # two matches later, this one is gone
            row["analysis"] = dict(analysis)

    # ------------------------------------------------------------------ runs
    async def add_run(
        self,
        *,
        id: uuid.UUID,
        user_id: uuid.UUID,
        creditor: str,
        ascension: int,
        infinite: int,
        seed: bytes,
        commit: str,
        run_version: int,
        state: Json,
    ) -> bool:
        if await self.active_run(user_id) is not None:
            return False
        self.document["runs"][str(id)] = {
            "user_id": str(user_id),
            "creditor": creditor,
            "ascension": ascension,
            "infinite": infinite,
            "seed": seed.hex(),
            "commit": commit,
            "run_version": run_version,
            "version": 0,
            "status": "active",
            "state": dict(state),
            "settled": [],
        }
        return True

    async def active_run(self, user_id: uuid.UUID) -> RunRecord | None:
        for key, row in self.document["runs"].items():
            if row["user_id"] == str(user_id) and row["status"] == "active":
                return RunRecord(
                    id=uuid.UUID(key),
                    user_id=user_id,
                    creditor=row["creditor"],
                    ascension=row["ascension"],
                    infinite=row["infinite"],
                    seed=bytes.fromhex(row["seed"]),
                    commit=row["commit"],
                    run_version=row["run_version"],
                    version=row["version"],
                    state=row["state"],
                )
        return None

    async def add_step(
        self,
        run_id: uuid.UUID,
        seq: int,
        action: Json,
        match_id: uuid.UUID | None,
        *,
        status: str,
        state: Json,
        result: Json | None,
        run_version: int,
    ) -> bool:
        """The state alone: a log is for checking a run against its seed, which nobody does here."""
        row = self.document["runs"].get(str(run_id))
        if row is None or row["status"] != "active" or row["version"] != seq - 1:
            return False
        row.update(version=seq, status=status, state=dict(state), run_version=run_version)
        if match_id is not None:
            row["settled"].append(str(match_id))
        return True

    async def fight_in_play(self, run_id: uuid.UUID) -> MatchRecord | None:
        return self._last_in_play("run_id", run_id)

    async def is_settled(self, match_id: uuid.UUID) -> bool:
        return any(str(match_id) in row["settled"] for row in self.document["runs"].values())

    async def progress(self, user_id: uuid.UUID) -> ProgressRecord:
        row = self.document["progress"].get(str(user_id))
        if row is None:
            return ProgressRecord(0, 0, (), {})
        return ProgressRecord(
            row["ascension"], row["infinite"], tuple(row["titles"]), row["bosses"]
        )

    async def save_progress(self, user_id: uuid.UUID, progress: ProgressRecord) -> None:
        self.document["progress"][str(user_id)] = {
            "ascension": progress.ascension,
            "infinite": progress.infinite,
            "titles": list(progress.titles),
            "bosses": {boss: dict(beaten) for boss, beaten in progress.bosses.items()},
        }
