"""The end-of-match review of chess (spec F3 §6.5): after a match ends, in the background and one
match at a time, every position is rebuilt from the event log and evaluated once (Stockfish at
depth 12 on clean positions, our own search on the ones with chaos), the review is computed
(chances, marks, key moments), stored in ``matches.analysis`` and sent to the room's members as
``match_extras``. A failure only loses the review: the match result never depends on it."""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.core.config import Settings
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.chess.analysis import PlyRecord, PositionEval, review
from app.engine.chess.board import Position, extra_of, kind_of, square_name, to_fen
from app.engine.chess.state import ChessState
from app.services.bots import BotRunner
from app.services.runtime import RoomRuntime
from app.services.verification import setup_state

log = logging.getLogger("curinga.analysis")

_CHAOS_FACTS = {"piece_burned": "burn", "piece_transformed": "swap"}
Ended = Literal["mate", "draw"] | None  # how the match ended in a position


class AnalysisService:
    def __init__(self, db: Database, settings: Settings, bots: BotRunner) -> None:
        self.db = db
        self.settings = settings
        self.bots = bots
        self.queue: asyncio.Queue[tuple[RoomRuntime, uuid.UUID]] = asyncio.Queue()
        self.task: asyncio.Task[None] | None = None

    def start(self) -> None:
        self.task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self.task is not None:
            self.task.cancel()
            self.task = None

    def submit(self, room: RoomRuntime, match_id: uuid.UUID) -> None:
        self.queue.put_nowait((room, match_id))

    async def _run(self) -> None:
        while True:
            room, match_id = await self.queue.get()
            try:
                await self.review(room, match_id)
            except Exception:  # a review is a bonus: it must never take the server down
                log.exception("the review of match %s failed", match_id)
            finally:
                self.queue.task_done()

    async def review(self, room: RoomRuntime, match_id: uuid.UUID) -> dict[str, Any]:
        async with self.db.session() as session:
            row = await repo.get_match(session, match_id)
            assert row is not None
            actions = [stored.action for stored in await repo.actions(session, match_id)]
        walked = await self.bots.compute(walk, row.game, row.config, row.seats, row.seed, actions)
        positions = [await self._evaluate(*position) for position in walked.positions]
        analysis = review(walked.plies, positions)
        async with self.db.session() as session:
            await repo.save_analysis(session, match_id, analysis)
            await session.commit()
        async with room.lock:
            # Only the room's last match: a review that ends after the next match did is stored
            # but never replaces that match's own.
            if room.match is not None and room.match.id == match_id:
                room.extras = {
                    "type": "match_extras",
                    "match_id": str(match_id),
                    "analysis": analysis,
                }
                await room.send_all(room.extras)
        return analysis

    async def _evaluate(self, pos: Position, ended: Ended, fen: str | None) -> PositionEval:
        if ended is not None:
            return PositionEval(ended=ended)
        stockfish = self.bots.stockfish
        if stockfish is not None and fen is not None:
            lines = await stockfish.lines(fen)
            if lines:
                return PositionEval(tuple(lines))
        lines = await self.bots.review_lines(pos, self.settings.chess_review_budget)
        return PositionEval(tuple(lines))


@dataclass(frozen=True, slots=True)
class Walked:
    """A finished match re-simulated from its log, as the review needs it: every position (the
    start and after each move that stands) with how the match ended there and its FEN when
    Stockfish knows it, and every move."""

    positions: tuple[tuple[Position, Ended, str | None], ...]
    plies: tuple[PlyRecord, ...]


def walk(
    game: str,
    config: Mapping[str, Any],
    seats: Sequence[Mapping[str, Any]],
    seed: bytes,
    actions: Sequence[Mapping[str, Any]],
) -> Walked:
    """Re-simulates a stored match. CPU work: it runs in the bot pool, off the event loop."""
    adapter, state = setup_state(game, config, seats, seed)
    # The state right before each move that stands (a takeback drops the moves it undid),
    # and what the chaos did on each move.
    before: list[ChessState] = [state]
    chaos: list[str | None] = []
    for stored in actions:
        transition = adapter.rules.apply(state, adapter.action_from_json(stored))
        state = transition.state
        plies = len(state.history)
        del before[plies + 1 :], chaos[plies:]
        if plies == len(chaos) + 1:
            ply = state.history[-1]
            facts = {f.name for f in transition.facts}
            slip = "slip" if ply.lands != ply.to else None
            chaos.append(slip or next((v for k, v in _CHAOS_FACTS.items() if k in facts), None))
            before.append(state)
        else:
            before[plies] = state  # a card, an offer chosen or a takeback: same position count
    return Walked(
        positions=tuple((s.pos, _ended(s), to_fen(s.pos) if _clean(s) else None) for s in before),
        plies=tuple(
            PlyRecord(
                color=0 if i % 2 == 0 else 1,
                move=square_name(ply.frm) + square_name(ply.to) + ply.promotion,
                piece=ply.piece,
                lands=square_name(ply.lands),
                chaos=chaos[i],
            )
            for i, ply in enumerate(state.history)
        ),
    )


def _ended(state: ChessState) -> Ended:
    result = state.result
    if result is not None and result.reason == "checkmate":
        return "mate"
    if result is not None and len(result.winners) == 2:
        return "draw"
    return None


def _clean(state: ChessState) -> bool:
    """A position Stockfish knows: no terrain, no chaos event active or on the way, and only the
    six classical pieces."""
    pos = state.pos
    if pos.lava or pos.ice or state.scheduler.active or state.scheduler.pending:
        return False
    return all(not p or (kind_of(p) in "pnbrqk" and not extra_of(p)) for p in pos.board)
