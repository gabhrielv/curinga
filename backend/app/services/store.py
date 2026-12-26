"""Where the services keep things: a port. On the server it is Postgres (``app/db/store.py``). What
it gives back are plain rows, never the storage's own objects."""

from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from typing import Any, Protocol

Json = Mapping[str, Any]


class Player(Protocol):
    """What the services need to know of an account."""

    @property
    def id(self) -> uuid.UUID: ...
    @property
    def username(self) -> str: ...


@dataclass(frozen=True)
class RoomRow:
    id: uuid.UUID
    token_hash: str
    host_id: uuid.UUID
    config: Json


# A seed is a secret until the end: no repr, and so no log, shows one.
@dataclass(frozen=True)
class MatchRecord:
    id: uuid.UUID
    room_id: uuid.UUID | None
    run_id: uuid.UUID | None  # a solo run's fight
    game: str
    config: Json
    seed: bytes = field(repr=False)
    seed_commit: str
    rules_version: int
    seats: Sequence[Json]
    status: str
    analysis: Json | None


@dataclass(frozen=True)
class RunRecord:
    id: uuid.UUID
    user_id: uuid.UUID
    creditor: str
    ascension: int
    infinite: int
    seed: bytes = field(repr=False)
    commit: str
    run_version: int
    version: int  # the last action's seq
    state: Json = field(repr=False)  # what is still to come is in it


@dataclass(frozen=True)
class ProgressRecord:
    """What an account has unlocked."""

    ascension: int
    infinite: int
    titles: tuple[str, ...]
    bosses: Mapping[str, Mapping[str, int]]


class Unit(Protocol):
    """Reads and writes that stand or fall together: what is not committed is not kept, whatever
    the way out. It goes on after a commit."""

    async def commit(self) -> None: ...

    # ----------------------------------------------------------------- rooms
    async def add_room(
        self, *, id: uuid.UUID, token_hash: str, host_id: uuid.UUID, game: str, config: Json
    ) -> None: ...
    async def open_rooms(self) -> Sequence[RoomRow]: ...
    async def close_room(self, room_id: uuid.UUID) -> None: ...
    async def update_room_config(self, room_id: uuid.UUID, config: Json) -> None: ...
    async def room_hands(self, room_id: uuid.UUID) -> dict[str, list[str]]: ...
    async def save_room_hands(self, room_id: uuid.UUID, hands: Mapping[str, Sequence[str]]) -> None:
        """Each holder's chaos hand replaces the one they had; the others stay."""
        ...

    async def username_of(self, user_id: uuid.UUID) -> str | None: ...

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
    ) -> None: ...
    async def get_match(self, match_id: uuid.UUID) -> MatchRecord | None: ...
    async def in_progress_match(self, room_id: uuid.UUID) -> MatchRecord | None:
        """The last one the room began, of those that did not end."""
        ...

    async def add_action(self, match_id: uuid.UUID, seq: int, actor: str, action: Json) -> None: ...
    async def actions(self, match_id: uuid.UUID) -> Sequence[Json]:
        """In order, the actions alone."""
        ...

    async def finish_match(self, match_id: uuid.UUID, status: str, result: Json | None) -> None: ...
    async def save_analysis(self, match_id: uuid.UUID, analysis: Json) -> None: ...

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
        """An active run at step 0. False when the account already has one."""
        ...

    async def active_run(self, user_id: uuid.UUID) -> RunRecord | None: ...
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
        """The action and the state it leaves, together. False when the run is not at the step
        before this one any more, or it ended."""
        ...

    async def fight_in_play(self, run_id: uuid.UUID) -> MatchRecord | None: ...
    async def is_settled(self, match_id: uuid.UUID) -> bool:
        """Whether a step of its run already tells how this fight ended."""
        ...

    async def progress(self, user_id: uuid.UUID) -> ProgressRecord:
        """The account's, empty on the first look, and locked until the unit ends."""
        ...

    async def save_progress(self, user_id: uuid.UUID, progress: ProgressRecord) -> None: ...


class Store(Protocol):
    def unit(self) -> AbstractAsyncContextManager[Unit]: ...
