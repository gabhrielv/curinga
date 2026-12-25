"""Match lifecycle: start, submit intents, event sourcing, timers, bots, finalize."""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
import uuid
from collections.abc import Sequence
from typing import Any

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import Match, MatchAction
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import seed_commit
from app.engine.core.types import EngineError
from app.engine.version import RULES_VERSION
from app.services.analysis import AnalysisService
from app.services.bots import BotRunner
from app.services.games import GameAdapter, MatchSeats, adapter_for
from app.services.host import LiveMatch, MatchHost, MatchRow, Pause, SeatSlot
from app.services.runtime import RoomRuntime

log = logging.getLogger("curinga.matches")


def spends_a_card(action: Any) -> bool:
    """A chaos card leaves the actor's hand with this action: a card played, or a poker Mordaça
    that goes with a call, a raise or an all-in (wave 1 spec §11.3)."""
    return bool(action.kind == "play_card" or getattr(action, "gag", -1) != -1)


def from_the_log(
    row: Match, adapter: GameAdapter, state: Any, actions: Sequence[MatchAction]
) -> LiveMatch:
    """A stored match as it was after its last action; ``state`` is how it began. Raises an
    ``EngineError`` or a ``LogDecodeError`` when the log does not replay."""
    for action in actions:
        state = adapter.rules.apply(state, adapter.action_from_json(action.action)).state
    live = LiveMatch(
        id=row.id,
        adapter=adapter,
        seed=row.seed,
        commit=row.seed_commit,
        seats=[SeatSlot.from_json(seat) for seat in row.seats],
        state=state,
        version=len(actions),
    )
    live.refresh_keys()
    return live


SERVER_ONLY_OUTCOME = frozenset({"hands"})


class MatchService:
    def __init__(
        self,
        db: Database,
        settings: Settings,
        bots: BotRunner,
        analysis: AnalysisService | None = None,
    ) -> None:
        self.db = db
        self.settings = settings
        self.bots = bots
        self.analysis = analysis

    # ------------------------------------------------------------------ start
    async def start(self, room: RoomRuntime, user_id: uuid.UUID) -> LiveMatch:
        """Host starts the first match or a rematch. Caller holds ``room.lock``."""
        if user_id != room.host_id:
            raise AppError("NOT_HOST", 403)
        if room.running_match() is not None:
            raise AppError("MATCH_IN_PROGRESS", 409)
        adapter = adapter_for(room.config.game)
        seats: list[SeatSlot] = []
        bots = 0
        for index, slot in enumerate(room.lobby):
            if slot is not None:
                slot.bot_controlled = False
                seats.append(slot)
            elif room.config.fill_with_bots:
                seats.append(
                    SeatSlot(
                        kind="bot",
                        name=f"Bot {index + 1}",
                        holder=f"bot:{index}",
                        lobby_index=index,
                        bot_style=adapter.bot_style(room.config, bots),
                    )
                )
                bots += 1
        humans = [s for s in seats if s.kind == "user"]
        if not humans or len(seats) < 2:
            raise AppError("NOT_ENOUGH_PLAYERS", 409)

        hands = tuple(room.hands.get(slot.holder, ()) for slot in seats)
        white = self._rematch_white(room, adapter, seats)
        kinds = tuple(slot.kind for slot in seats)
        engine_config = adapter.build_config(room.config, MatchSeats(kinds, hands, white))
        row = MatchRow(
            config=room.config.model_dump(mode="json"),
            room_id=room.id,
            seats=[
                {"initial_hand": list(hand), **({"white": True} if i == white else {})}
                for i, hand in enumerate(hands)
            ],
        )
        seed = secrets.token_bytes(16)
        return await self.open(room, adapter, engine_config, seats, seed, row)

    async def open(
        self,
        host: MatchHost,
        adapter: GameAdapter,
        config: Any,
        seats: list[SeatSlot],
        seed: bytes,
        row: MatchRow,
    ) -> LiveMatch:
        """Stores a new match and starts it. Caller holds ``host.lock``."""
        match_id = uuid.uuid4()
        commit = seed_commit(seed, str(match_id))
        state = adapter.rules.setup(config, seed)
        extras = row.seats or [{}] * len(seats)
        async with self.db.session() as session:
            await repo.add_match(
                session,
                Match(
                    id=match_id,
                    room_id=row.room_id,
                    run_id=row.run_id,
                    game=adapter.game_id,
                    config=row.config,
                    seed_commit=commit,
                    seed=seed,
                    rules_version=RULES_VERSION,
                    seats=[
                        {**slot.to_json(), **extra}
                        for slot, extra in zip(seats, extras, strict=True)
                    ],
                ),
            )
            await session.commit()
        live = LiveMatch(
            id=match_id, adapter=adapter, seed=seed, commit=commit, seats=seats, state=state
        )
        live.refresh_keys()
        host.match = live
        host.deadlines.clear()
        host.turn = None
        self._clear_pause(host)
        host.pauses_used.clear()
        # A player who is gone when a rematch starts gets the usual grace, then a bot.
        for slot in seats:
            if slot.user_id is not None and not host.is_connected(slot.user_id):
                self.on_disconnect(host, slot.user_id)
        await self.after_change(host)
        return live

    @staticmethod
    def _rematch_white(room: RoomRuntime, adapter: Any, seats: list[SeatSlot]) -> int | None:
        """Chess: whoever played black in the room's last match plays white now (spec F3 §3.2);
        the first match of a series leaves it to the seed."""
        previous = room.match
        if adapter.black_seat is None or previous is None or previous.adapter is not adapter:
            return None
        holder = previous.seats[adapter.black_seat(previous.state)].holder
        return next((i for i, slot in enumerate(seats) if slot.holder == holder), None)

    # ----------------------------------------------------------------- submit
    async def submit(
        self,
        host: MatchHost,
        user_id: uuid.UUID,
        match_id: uuid.UUID,
        expected_version: int,
        payload: dict[str, Any],
    ) -> None:
        """A human intent. Caller holds ``host.lock``."""
        match = host.running_match()
        if match is None or match.id != match_id:
            raise AppError("MATCH_NOT_FOUND", 404)
        seat = match.seat_of(user_id)
        if seat is None:
            raise AppError("FORBIDDEN", 403)
        if host.pause is not None:
            raise AppError("GAME_PAUSED", 409)
        if expected_version > match.version or expected_version < match.last_change[seat]:
            raise AppError("STALE_ACTION", 409)
        try:
            action = match.adapter.rules.parse_action(seat, payload)
        except EngineError as exc:
            raise AppError(exc.code, 409) from exc
        await self.apply(host, action, actor=f"user:{user_id}")

    async def apply(self, host: MatchHost, action: Any, actor: str) -> None:
        """Validate with the engine, persist the action, then swap the in-memory state."""
        match = host.running_match()
        if match is None:
            raise AppError("MATCH_NOT_FOUND", 404)
        if match.adapter.stamp is not None and host.turn is not None:
            # The server's own measure of the turn, written into the action before it is applied
            # and logged (a client never sends it).
            action = match.adapter.stamp(action, time.monotonic() - host.turn[1])
        try:
            transition = match.adapter.rules.apply(match.state, action)
        except EngineError as exc:
            raise AppError(exc.code, 409) from exc
        async with self.db.session() as session:
            await repo.add_action(
                session, match.id, match.version + 1, actor, match.adapter.action_to_json(action)
            )
            await session.commit()
        match.state = transition.state
        match.version += 1
        match.refresh_keys()
        if match.adapter.rules.outcome(match.state) is not None:
            await self._finalize(host, match)
        else:
            await self.after_change(host)

    # --------------------------------------------------------------- finalize
    async def _finalize(self, host: MatchHost, match: LiveMatch) -> None:
        outcome = match.adapter.rules.outcome(match.state)
        assert outcome is not None
        # Every seat's chaos hand seeds the room's next match, but other players' hands are
        # never revealed (decision 3): they stay out of match_over and the saved result.
        result = {
            "winners": list(outcome.winners),
            "scores": {str(k): v for k, v in outcome.scores.items()},
            "data": {k: v for k, v in outcome.data.items() if k not in SERVER_ONLY_OUTCOME},
            "seats": [slot.name for slot in match.seats],
        }
        async with self.db.session() as session:
            await repo.finish_match(session, match.id, "finished", result)
            await host.over(session, match, outcome)
            await session.commit()
        match.finished = True
        host.deadlines.clear()
        host.after_over(match, outcome)
        if match.adapter.reviewed and self.analysis is not None and isinstance(host, RoomRuntime):
            self.analysis.submit(host, match.id)  # the end-of-match review is the room's
        self._clear_pause(host)
        if host.timer_task is not None:
            host.timer_task.cancel()
        await host.broadcast()
        await host.send_all(
            {
                "type": "match_over",
                "match_id": str(match.id),
                "result": result,
                "seed": match.seed.hex(),
                "commit": match.commit,
            }
        )
        await host.go_on()

    async def bring_back(self, host: MatchHost, match: LiveMatch) -> None:
        """A match rebuilt from its log goes on. When its last action was stored and its result
        was not (the server stopped between the two), it ends now. Caller holds ``host.lock``."""
        host.match = match
        if match.adapter.rules.outcome(match.state) is not None:
            await self._finalize(host, match)
        else:
            await self.after_change(host)

    async def abort(self, host: MatchHost) -> None:
        match = host.running_match()
        if match is None:
            return
        async with self.db.session() as session:
            await repo.finish_match(session, match.id, "aborted", None)
            await session.commit()
        match.finished = True
        self._clear_pause(host)

    # -------------------------------------------------------------- pause
    async def pause(self, host: MatchHost, user_id: uuid.UUID) -> None:
        """A seated player stops the clocks and the bots (spec §6, Pausa). Against bots it is
        unlimited; with friends each pauses a few times a match and the table resumes on its own.
        The pause lives in the room, never in the match log. Caller holds ``host.lock``."""
        match = host.running_match()
        if match is None:
            raise AppError("MATCH_NOT_FOUND", 404)
        if match.seat_of(user_id) is None:
            raise AppError("FORBIDDEN", 403)
        if not host.pauses:
            raise AppError("FORBIDDEN", 403)
        if host.pause is not None:
            raise AppError("ALREADY_PAUSED", 409)
        alone = sum(1 for slot in match.seats if slot.kind == "user") == 1
        if not alone:
            used = host.pauses_used.get(user_id, 0)
            if used >= self.settings.pauses_per_player:
                raise AppError("PAUSE_LIMIT", 409)
            host.pauses_used[user_id] = used + 1
        for task in (host.timer_task, host.bot_task):
            if task is not None:
                task.cancel()
        host.timer_task = host.bot_task = None
        now = time.monotonic()
        wait = self.settings.pause_auto_resume_seconds
        host.pause = Pause(
            by=user_id,
            name=host.names.get(user_id, "?"),
            left={
                seat: (key, max(0.0, deadline - now))
                for seat, (key, deadline) in host.deadlines.items()
            },
            resume_at=None if alone else now + wait,
            since=now,
        )
        if not alone:
            host.pause_task = asyncio.create_task(self._resume_later(host, wait))
        await host.broadcast()

    async def resume(self, host: MatchHost, user_id: uuid.UUID) -> None:
        """Anyone seated resumes: each clock gets back what it had left.
        Caller holds ``host.lock``."""
        match = host.running_match()
        if match is None:
            raise AppError("MATCH_NOT_FOUND", 404)
        if match.seat_of(user_id) is None:
            raise AppError("FORBIDDEN", 403)
        if host.pause is None:
            raise AppError("NOT_PAUSED", 409)
        await self._unpause(host)

    async def _unpause(self, host: MatchHost) -> None:
        pause = host.pause
        self._clear_pause(host)
        if pause is not None:
            now = time.monotonic()
            host.deadlines = {seat: (key, now + left) for seat, (key, left) in pause.left.items()}
            if host.turn is not None:  # a chess clock stood still in the pause
                host.turn = (host.turn[0], host.turn[1] + now - pause.since)
        await self.after_change(host)

    def _clear_pause(self, host: MatchHost) -> None:
        if host.pause_task is not None and host.pause_task is not asyncio.current_task():
            host.pause_task.cancel()
        host.pause_task = None
        host.pause = None

    async def _resume_later(self, host: MatchHost, delay: float) -> None:
        await asyncio.sleep(delay)
        async with host.lock:
            if host.pause is not None and host.running_match() is not None:
                await self._unpause(host)

    # ---------------------------------------------------- timers and bots
    async def after_change(self, host: MatchHost) -> None:
        self._track_turn(host)
        self._schedule_timer(host)
        self._schedule_bot(host)
        await host.broadcast()

    @staticmethod
    def _track_turn(host: MatchHost) -> None:
        """A chess clock's turn begins when its key changes (after a restart, it begins again:
        the time the server was down is not charged, spec F3 §3.3)."""
        match = host.running_match()
        if match is None or not host.timed or match.adapter.turn_key is None:
            host.turn = None
            return
        key = match.adapter.turn_key(match.state)
        if host.turn is None or host.turn[0] != key:
            host.turn = (key, time.monotonic())

    def _schedule_timer(self, host: MatchHost) -> None:
        if host.pause is not None:  # the clocks wait in the pause
            return
        match = host.running_match()
        if host.timer_task is not None:
            host.timer_task.cancel()
            host.timer_task = None
        if match is None or not host.timed:
            host.deadlines.clear()
            return
        rules = match.adapter.rules
        kind = match.adapter.timer_kind(match.state)
        seconds = self.settings.bet_seconds if kind == "bet" else self.settings.turn_seconds
        now = time.monotonic()
        waiting: dict[int, tuple[Any, float]] = {}
        for seat in rules.pending_seats(match.state):
            if match.seats[seat].is_bot_driven:
                continue
            key = match.keys[seat]
            if kind == "clock":  # the flag falls when the seat's own time runs out
                assert match.adapter.clock_left is not None and host.turn is not None
                left = match.adapter.clock_left(match.state, seat)
                if left is not None:
                    waiting[seat] = (key, host.turn[1] + left / 1000)
                continue
            previous = host.deadlines.get(seat)
            waiting[seat] = previous if previous and previous[0] == key else (key, now + seconds)
        host.deadlines = waiting
        if waiting:
            wake_at = min(deadline for _, deadline in waiting.values())
            host.timer_task = asyncio.create_task(self._timer_fired(host, wake_at - now))

    async def _timer_fired(self, host: MatchHost, delay: float) -> None:
        await asyncio.sleep(max(0.0, delay))
        async with host.lock:
            host.timer_task = None
            match = host.running_match()
            if match is None or host.pause is not None:
                return
            now = time.monotonic()
            for seat, (key, deadline) in sorted(host.deadlines.items()):
                current = host.running_match()
                if current is None:
                    return
                if deadline <= now and current.keys[seat] == key:
                    try:
                        await self.apply(host, current.adapter.timeout_action(seat), actor="system")
                    except AppError as exc:
                        log.info("timeout for seat %s ignored: %s", seat, exc.code)
            if host.running_match() is not None:
                self._schedule_timer(host)

    def _schedule_bot(self, host: MatchHost) -> None:
        if host.pause is not None or not host.bots_may_move():
            return
        if host.bot_task is not None and not host.bot_task.done():
            return
        if self._bot_pending(host):
            host.bot_task = asyncio.create_task(self._bot_step(host))

    def _bot_pending(self, host: MatchHost) -> bool:
        match = host.running_match()
        return match is not None and any(
            match.seats[seat].is_bot_driven
            for seat in match.adapter.rules.pending_seats(match.state)
        )

    async def _bot_move(self, host: MatchHost) -> tuple[int, dict[str, Any]] | None:
        """The next bot decision, if a bot-driven seat has one, thought once in the bot pool (the
        room waits for it, the other rooms play on). Each decision draws from its own stream of
        the match seed ("bots", per version and seat), so a restart does not change it."""
        match = host.running_match()
        if match is None:
            return None
        rules = match.adapter.rules
        for seat in rules.pending_seats(match.state):
            slot = match.seats[seat]
            if not slot.is_bot_driven:
                continue
            style = slot.bot_style if slot.kind == "bot" else match.adapter.takeover_style
            view = rules.view(match.state, seat)
            if slot.kind == "user" and match.adapter.takeover_view is not None:
                view = match.adapter.takeover_view(view)  # poker: never the person's cards
            stream = f"bots:{match.version}:{seat}"
            payload = await self.bots.decide(match.adapter.game_id, view, style, match.seed, stream)
            if payload is not None:
                return seat, payload
        return None

    async def _bot_step(self, host: MatchHost) -> None:
        await asyncio.sleep(self.settings.bot_delay_seconds)
        async with host.lock:
            host.bot_task = None
            if host.pause is not None or not host.bots_may_move():
                return
            move = await self._bot_move(host)
            match = host.running_match()
            if move is None or match is None:
                return
            seat, payload = move
            try:
                action = match.adapter.rules.parse_action(seat, payload)
                if spends_a_card(action) and self._keeps_the_cards(match, seat):
                    raise AppError("CARD_NOT_PLAYABLE", 409)
                await self.apply(host, action, actor="bot")
            except (AppError, EngineError) as exc:  # a buggy bot must never freeze the table
                log.warning("bot move rejected (%s); timing the seat out", exc.code)
                await self.apply(host, match.adapter.timeout_action(seat), actor="system")

    @staticmethod
    def _keeps_the_cards(match: LiveMatch, seat: int) -> bool:
        """A person's seat under a takeover that never plays their chaos cards (poker, decision
        8): the takeover's view already hides them, and the server refuses a card all the same."""
        return match.seats[seat].kind == "user" and match.adapter.takeover_view is not None

    # ----------------------------------------------------- disconnections
    def on_disconnect(self, host: MatchHost, user_id: uuid.UUID) -> None:
        match = host.running_match()
        if not host.stands_in or match is None or match.seat_of(user_id) is None:
            return
        old = host.disconnect_tasks.pop(user_id, None)
        if old is not None:
            old.cancel()
        host.disconnect_tasks[user_id] = asyncio.create_task(self._grace_expired(host, user_id))

    async def _grace_expired(self, host: MatchHost, user_id: uuid.UUID) -> None:
        await asyncio.sleep(self.settings.reconnect_grace_seconds)
        async with host.lock:
            host.disconnect_tasks.pop(user_id, None)
            match = host.running_match()
            if match is None or host.is_connected(user_id):
                return
            seat = match.seat_of(user_id)
            if seat is None:
                return
            if match.adapter.abandon_action is not None:  # chess: a loss by abandonment
                await self.apply(host, match.adapter.abandon_action(seat), actor="system")
                return
            match.seats[seat].bot_controlled = True
            await self.after_change(host)

    async def on_reconnect(self, host: MatchHost, user_id: uuid.UUID) -> None:
        task = host.disconnect_tasks.pop(user_id, None)
        if task is not None:
            task.cancel()
        match = host.running_match()
        if match is not None:
            seat = match.seat_of(user_id)
            if seat is not None and match.seats[seat].bot_controlled:
                match.seats[seat].bot_controlled = False
                self._schedule_timer(host)
