"""The solo run (F4 spec §10.3): begin, act, fight, settle, abandon. Every step is stored, the
state and its log in one transaction, before anybody hears of it. A run's fight is a match like a
room's, without clocks, stand-ins or pauses, whose bot moves only while its player is there."""

from __future__ import annotations

import asyncio
import logging
import secrets
import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, ClassVar

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import Run, User
from app.db.repositories import rooms as matches_repo
from app.db.repositories import runs as repo
from app.db.session import Database
from app.engine.core.commit import seed_commit
from app.engine.core.types import EngineError, Outcome
from app.engine.run.creditors import CREDITORS
from app.engine.run.fight import fight_seed, fight_spec, report
from app.engine.run.rules import RunRules
from app.engine.run.signed import here, limit_of
from app.engine.run.state import RunAction, RunPhase, RunState, action_to_json, to_json
from app.engine.version import RULES_VERSION, RUN_VERSION
from app.services.games import LogDecodeError, adapter_for
from app.services.host import Connection, LiveMatch, MatchHost, MatchRow, SeatSlot
from app.services.matches import MatchService, from_the_log

log = logging.getLogger("curinga.runs")
RULES = RunRules()
LAST_ASCENSION = 10


@dataclass(frozen=True)
class RunSummary:
    """A run in progress, as the hub tells it."""

    id: uuid.UUID
    creditor: str
    ascension: int
    infinite: int
    act: int
    floor: int
    debt: int
    limit: int
    commit: str


@dataclass(frozen=True)
class Progress:
    """The highest Ascensão and Infinito an account may choose (0: none yet), its titles, and the
    bosses it beat: for each creditor, the hardest level."""

    ascension: int
    infinite: int
    titles: tuple[str, ...]
    bosses: Mapping[str, Mapping[str, int]]


@dataclass(eq=False, kw_only=True)
class RunHost(MatchHost):
    timed: ClassVar[bool] = False
    stands_in: ClassVar[bool] = False
    pauses: ClassVar[bool] = False

    service: RunService
    run_id: uuid.UUID
    user_id: uuid.UUID
    seed: bytes
    commit: str
    state: RunState
    version: int
    ended: bool = False
    _settled: RunState | None = field(default=None, repr=False)

    def bots_may_move(self) -> bool:
        return bool(self.members)

    async def over(self, session: AsyncSession, match: LiveMatch, outcome: Outcome) -> None:
        self._settled = await self.service.settle(session, self, match, outcome)

    def after_over(self, match: LiveMatch, outcome: Outcome) -> None:
        if self._settled is not None:
            self.service.moved_on(self, self._settled)
        self._settled = None

    async def go_on(self) -> None:
        if self.ended:
            await self.tell_the_end()
        elif self.state.phase is RunPhase.FIGHT:  # the same boss, again
            await self.service.open_fight(self)

    def state_payload(self) -> dict[str, Any]:
        return {
            "type": "run_view",
            "run": {
                "id": str(self.run_id),
                "version": self.version,
                "commit": self.commit,
                "view": RULES.view(self.state),
            },
        }

    async def tell_the_end(self) -> None:
        """The result, and the seed that shows nothing was made up on the way."""
        await self.send_all(
            {
                "type": "run_over",
                "result": result_of(self.state),
                "seed": self.seed.hex(),
                "commit": self.commit,
            }
        )


class RunRegistry:
    """The runs in memory: the ones somebody is playing now."""

    def __init__(self) -> None:
        self._by_user: dict[uuid.UUID, RunHost] = {}

    def get(self, user_id: uuid.UUID) -> RunHost | None:
        return self._by_user.get(user_id)

    def add(self, host: RunHost) -> None:
        self._by_user[host.user_id] = host

    def remove(self, host: RunHost) -> None:
        if self._by_user.get(host.user_id) is host:
            del self._by_user[host.user_id]

    def all(self) -> list[RunHost]:
        return list(self._by_user.values())


def _floor(state: RunState) -> int:
    stop = here(state)
    return stop.floor if stop is not None else 0


def result_of(state: RunState) -> dict[str, Any]:
    return {"won": state.won, "act": state.act, "floor": _floor(state), "debt": state.debt}


class RunService:
    def __init__(self, db: Database, settings: Settings, matches: MatchService) -> None:
        self.db = db
        self.settings = settings
        self.matches = matches
        self.registry = RunRegistry()
        self._loading = asyncio.Lock()  # one host for each run, however many ask at once
        self._joined: dict[Connection, RunHost] = {}

    # ------------------------------------------------------------- the account
    async def current(self, user: User) -> RunSummary | None:
        async with self.db.session() as session:
            row = await repo.active_run(session, user.id)
        return None if row is None else self._summary(row)

    @staticmethod
    def _summary(row: Run) -> RunSummary:
        state = RULES.load(row.state, row.run_version)
        return RunSummary(
            id=row.id,
            creditor=row.creditor,
            ascension=row.ascension,
            infinite=row.infinite,
            act=state.act,
            floor=_floor(state),
            debt=state.debt,
            limit=limit_of(state),
            commit=row.commit,
        )

    async def progress(self, user: User) -> Progress:
        async with self.db.session() as session:
            row = await repo.progress(session, user.id)
            await session.commit()
            return Progress(row.ascension, row.infinite, tuple(row.titles), row.bosses)

    async def begin(self, user: User, creditor: str, ascension: int, infinite: int) -> RunSummary:
        wrong = not 0 <= ascension <= LAST_ASCENSION or infinite < 0
        if creditor not in CREDITORS or wrong or (infinite and ascension != LAST_ASCENSION):
            raise AppError("VALIDATION_ERROR", 422)
        open_to_me = await self.progress(user)
        if ascension > open_to_me.ascension or infinite > open_to_me.infinite:
            raise AppError("ASCENSION_LOCKED", 403)
        run_id, seed = uuid.uuid4(), secrets.token_bytes(16)
        async with self.db.session() as session:
            added = await repo.add_run(
                session,
                id=run_id,
                user_id=user.id,
                status="active",
                creditor=creditor,
                ascension=ascension,
                infinite=infinite,
                seed=seed,
                commit=seed_commit(seed, str(run_id)),
                run_version=RUN_VERSION,
                version=0,
                state=to_json(RULES.start(creditor, ascension, infinite, seed)),
            )
            if not added:
                raise AppError("RUN_ACTIVE", 409)
            await session.commit()
            row = await repo.active_run(session, user.id)
            assert row is not None
            return self._summary(row)

    async def abandon(self, user: User) -> None:
        """A defeat, whatever is on the table."""
        host = await self.host_of(user)
        async with host.lock:
            self._still_on(host)
            match = host.running_match()
            async with self.db.session() as session:
                if match is not None:
                    await matches_repo.finish_match(session, match.id, "aborted", None)
                await self._store(session, host, {"kind": "abandon"}, host.state, "abandoned")
                await session.commit()
            if match is not None:
                match.finished = True
            host.version += 1
            self._end(host)
            await host.tell_the_end()

    # ------------------------------------------------------------- in memory
    async def host_of(self, user: User) -> RunHost:
        """The account's active run, brought to memory when it is not there."""
        async with self._loading:
            host = self.registry.get(user.id)
            if host is not None:
                return host
            async with self.db.session() as session:
                row = await repo.active_run(session, user.id)
            if row is None:
                raise AppError("RUN_NOT_FOUND", 404)
            host = RunHost(
                service=self,
                run_id=row.id,
                user_id=row.user_id,
                seed=row.seed,
                commit=row.commit,
                state=RULES.load(row.state, row.run_version),
                version=row.version,
                names={user.id: user.username},
                send_timeout=self.settings.send_timeout_seconds,
            )
            if row.run_version != RUN_VERSION:
                await self._update(host, row.run_version)
            self.registry.add(host)
            return host

    async def _update(self, host: RunHost, version: int) -> None:
        """A run saved by another version of the game goes on under this one: the log keeps the
        state it goes on from, and a fight in play, whose terms came from the old rules, begins
        again."""
        async with self.db.session() as session:
            if host.state.phase is RunPhase.FIGHT:
                fight = await repo.fight_in_play(session, host.run_id)
                if fight is not None:
                    await matches_repo.finish_match(session, fight.id, "aborted", None)
                host.state = RULES.apply(host.state, RunAction("fight_void")).state
            step = {"from": version, "to": RUN_VERSION, "state": to_json(host.state)}
            await self._store(session, host, {"kind": "update", **step}, host.state)
            await session.commit()
        host.version += 1

    @staticmethod
    def _still_on(host: RunHost) -> None:
        if host.ended:
            raise AppError("RUN_NOT_FOUND", 404)

    def _end(self, host: RunHost) -> None:
        host.ended = True
        host.cancel_tasks()
        self.registry.remove(host)

    def moved_on(self, host: RunHost, state: RunState) -> None:
        """The host after a step already stored."""
        host.state = state
        host.version += 1
        if state.phase is RunPhase.OVER:
            self._end(host)

    # ------------------------------------------------------------ connections
    async def join(self, conn: Connection, user: User) -> None:
        """One more device on the run. The first one brings it to memory, and its fight goes on
        from the move it was at."""
        await self.leave(conn)
        while True:
            host = await self.host_of(user)
            async with host.lock:
                if self.registry.get(user.id) is not host:
                    continue  # its last device left (or it ended) while this one waited
                tabs = host.members.setdefault(user.id, set())
                if len(tabs) >= self.settings.max_tabs_per_member:
                    raise AppError("RATE_LIMITED", 429)
                tabs.add(conn)
                host.names[user.id] = user.username
                self._joined[conn] = host
                if host.state.phase is RunPhase.FIGHT:
                    await self.back_to_the_fight(host)
                else:
                    await host.broadcast()
                return

    async def leave(self, conn: Connection) -> None:
        """The last device to leave takes the run out of memory: everything is stored."""
        host = self._joined.pop(conn, None)
        if host is None:
            return
        async with host.lock:
            tabs = host.members.get(host.user_id, set())
            tabs.discard(conn)
            if not tabs:
                host.members.pop(host.user_id, None)
                host.cancel_tasks()
                self.registry.remove(host)

    def has(self, conn: Connection) -> bool:
        return conn in self._joined

    def run_of(self, conn: Connection) -> RunHost:
        host = self._joined.get(conn)
        if host is None or host.ended:
            raise AppError("RUN_NOT_FOUND", 404)
        return host

    # --------------------------------------------------------------- playing
    async def submit(
        self,
        conn: Connection,
        user: User,
        match_id: uuid.UUID,
        version: int,
        action: Mapping[str, Any],
    ) -> None:
        """A move in the run's fight."""
        host = self.run_of(conn)
        async with host.lock:
            await self.matches.submit(host, user.id, match_id, version, dict(action))

    async def act(self, host: RunHost, payload: Mapping[str, Any], expected_version: int) -> None:
        async with host.lock:
            self._still_on(host)
            if expected_version != host.version:
                raise AppError("STALE_ACTION", 409)
            try:
                action = RULES.parse_action(payload)
                state = RULES.apply(host.state, action).state
            except EngineError as exc:
                raise AppError(exc.code, 409) from exc
            async with self.db.session() as session:
                await self._store(session, host, action_to_json(action), state)
                await session.commit()
            self.moved_on(host, state)
            host.match = None  # the last fight's table is cleared
            if state.phase is RunPhase.FIGHT:
                await self.open_fight(host)
            else:
                await host.broadcast()

    async def open_fight(self, host: RunHost) -> LiveMatch:
        """The match of the stop the run is at. Caller holds ``host.lock``."""
        spec = fight_spec(host.state)
        me = SeatSlot(
            kind="user",
            name=host.names[host.user_id],
            holder=f"user:{host.user_id}",
            user_id=host.user_id,
        )
        foes = [
            SeatSlot(
                kind="bot", name=foe.name, holder=f"bot:{n}", lobby_index=n, bot_style=foe.style
            )
            for n, foe in enumerate(spec.foes, start=1)
        ]
        place = {"act": spec.act, "floor": spec.floor, "attempt": spec.attempt}
        return await self.matches.open(
            host,
            adapter_for(spec.game),
            spec.config,
            [me, *foes],
            fight_seed(host.seed, spec.act, spec.floor, spec.attempt),
            MatchRow(config=place, run_id=host.run_id),
        )

    async def back_to_the_fight(self, host: RunHost) -> None:
        """The fight in play, in memory again. One that cannot go on (played under other rules, or
        a log that does not replay) begins again, with the debt it began with. Caller holds
        ``host.lock``."""
        if host.running_match() is not None:
            await self.matches.after_change(host)
            return
        async with self.db.session() as session:
            row = await repo.fight_in_play(session, host.run_id)
            actions = await matches_repo.actions(session, row.id) if row is not None else []
        if row is None:
            await self.open_fight(host)
            return
        match = None
        if row.rules_version == RULES_VERSION:
            spec = fight_spec(host.state)
            adapter = adapter_for(spec.game)
            try:
                start = adapter.rules.setup(spec.config, row.seed)
                match = from_the_log(row, adapter, start, actions)
            except (EngineError, LogDecodeError) as exc:
                log.warning("fight %s does not replay (%s)", row.id, type(exc).__name__)
        if match is not None:
            await self.matches.bring_back(host, match)
            return
        void = RunAction("fight_void")
        state = RULES.apply(host.state, void).state
        async with self.db.session() as session:
            await matches_repo.finish_match(session, row.id, "aborted", None)
            await self._store(session, host, action_to_json(void), state)
            await session.commit()
        self.moved_on(host, state)
        await self.open_fight(host)

    async def settle(
        self, session: AsyncSession, host: RunHost, match: LiveMatch, outcome: Outcome
    ) -> RunState | None:
        """What a finished fight does to the run, stored in the transaction of the match's own
        result. None when it was already done: a fight settles once."""
        if await repo.is_settled(session, match.id):
            return None
        told = report(fight_spec(host.state), match.state, outcome)
        action = RunAction("fight_over", report=told)
        state = RULES.apply(host.state, action).state
        stop = here(host.state)
        if stop is not None and stop.kind == "boss" and told.result == "win":
            await self._beaten(session, host)
        await self._store(session, host, action_to_json(action), state, match_id=match.id)
        return state

    # --------------------------------------------------------------- storing
    async def _store(
        self,
        session: AsyncSession,
        host: RunHost,
        action: Mapping[str, Any],
        state: RunState,
        status: str = "active",
        match_id: uuid.UUID | None = None,
    ) -> None:
        if state.phase is RunPhase.OVER:
            status = "won" if state.won else "lost"
        added = await repo.add_step(
            session,
            host.run_id,
            host.version + 1,
            action,
            match_id,
            status=status,
            state=to_json(state),
            result=None if status == "active" else result_of(state),
            run_version=RUN_VERSION,
        )
        if not added:
            raise AppError("STALE_ACTION", 409)
        if status == "won":
            await self._unlock_next(session, host)

    @staticmethod
    async def _beaten(session: AsyncSession, host: RunHost) -> None:
        run = host.state
        row = await repo.progress(session, host.user_id)
        boss, level = run.bosses[run.act - 1], run.ascension + run.infinite
        beaten = row.bosses.get(boss, {})
        best = max(level, beaten.get(run.creditor, 0))
        row.bosses = {**row.bosses, boss: {**beaten, run.creditor: best}}

    @staticmethod
    async def _unlock_next(session: AsyncSession, host: RunHost) -> None:
        """Winning at a level opens the next one, and gives the title of this one."""
        run = host.state
        row = await repo.progress(session, host.user_id)
        if run.ascension < LAST_ASCENSION:
            row.ascension = max(row.ascension, run.ascension + 1)
        else:
            row.infinite = max(row.infinite, run.infinite + 1)
        title = f"infinite_{run.infinite}" if run.infinite else f"a{run.ascension}"
        if title not in row.titles:
            row.titles = [*row.titles, title]
