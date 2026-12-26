"""Every bot decision of every room (spec F3 §6.4): computed once, off the event loop, in a pool of
worker processes, from the bot's own view and its stream of the match seed. For chess the order
is the book, then Stockfish on clean positions, then our own search; a Stockfish that fails or
answers a move the server does not allow hands the decision back to our search."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from concurrent.futures import BrokenExecutor
from typing import TYPE_CHECKING, Any

from app.engine.bots import chess as chess_bot
from app.engine.chess.analysis import Line
from app.engine.chess.board import Position
from app.engine.core.rng import Rng
from app.services.games import adapter_for
from app.services.stockfish import StockfishClient, StockfishLike

if TYPE_CHECKING:
    from concurrent.futures import ProcessPoolExecutor

    from app.core.config import Settings

log = logging.getLogger("curinga.bots")

Payload = dict[str, Any]


def think(
    game: str, view: dict[str, Any], style: str | None, seed: bytes, stream: str, ask: bool
) -> Payload | chess_bot.AskStockfish | None:
    """One decision, in a worker process (or inline): the game's pure bot on its own stream."""
    rng = Rng.from_seed(seed, stream)
    if game == "chess":
        return (chess_bot.plan if ask else chess_bot.decide)(view, style, rng)
    return adapter_for(game).bot_decide(view, style, rng)


def _warm() -> None:
    """Nothing to do: running it imports this module in a fresh worker, and with it the engines
    and the opening book, before the worker's first decision."""


def _pool(workers: int) -> ProcessPoolExecutor:
    # Imported here: the browser, which has no workers, has no processes either.
    from concurrent.futures import ProcessPoolExecutor
    from multiprocessing import get_context

    # Spawned, not forked: a fork of a running event loop and its threads is unsafe.
    return ProcessPoolExecutor(workers, mp_context=get_context("spawn"))


class BotRunner:
    def __init__(self, workers: int, stockfish: StockfishLike | None = None) -> None:
        self.pool = _pool(workers) if workers > 0 else None
        self.workers = workers
        self.stockfish = stockfish

    @classmethod
    def from_settings(cls, settings: Settings) -> BotRunner:
        return cls(settings.bot_workers, StockfishClient.from_settings(settings))

    async def warm(self) -> None:
        if self.pool is not None:
            loop = asyncio.get_running_loop()
            await asyncio.gather(
                *(loop.run_in_executor(self.pool, _warm) for _ in range(self.workers))
            )

    async def decide(
        self, game: str, view: dict[str, Any], style: str | None, seed: bytes, stream: str
    ) -> Payload | None:
        out = await self._think(game, view, style, seed, stream, ask=self.stockfish is not None)
        if isinstance(out, chess_bot.AskStockfish):
            assert self.stockfish is not None
            payload = chess_bot.engine_payload(
                view, await self.stockfish.best_move(out.fen, out.elo)
            )
            if payload is not None:
                return payload
            log.info("no usable move from Stockfish; our own search decides")
            out = await self._think(game, view, style, seed, stream, ask=False)
        return None if isinstance(out, chess_bot.AskStockfish) else out

    async def review_lines(self, pos: Position, budget: int) -> list[Line]:
        """Our search's two best lines for the end-of-match review, off the event loop."""
        return await self.compute(chess_bot.review_lines, pos, budget)

    async def compute[T](self, fn: Callable[..., T], *args: Any) -> T:
        """Pure CPU work off the event loop, in the same worker processes (inline without them).
        ``fn`` and what goes in and out must pickle."""
        pool = self.pool
        if pool is None:
            await asyncio.sleep(0)  # a long review lets the table play between two positions
            return fn(*args)
        loop = asyncio.get_running_loop()
        try:
            return await loop.run_in_executor(pool, fn, *args)
        except BrokenExecutor:
            # A worker died (a computer short of memory kills it), and its pool takes no more work:
            # a new one, once for everybody who was waiting, or no bot here would ever move again.
            if self.pool is pool:
                log.warning("a bot worker died; starting new ones")
                self.pool = _pool(self.workers)
                pool.shutdown(wait=False)
            return await loop.run_in_executor(self.pool, fn, *args)

    async def close(self) -> None:
        if self.pool is not None:
            self.pool.shutdown(wait=False, cancel_futures=True)
        if self.stockfish is not None:
            await self.stockfish.close()

    async def _think(
        self,
        game: str,
        view: dict[str, Any],
        style: str | None,
        seed: bytes,
        stream: str,
        *,
        ask: bool,
    ) -> Payload | chess_bot.AskStockfish | None:
        if self.pool is None:  # inline: tests, or a server configured with no workers
            return think(game, view, style, seed, stream, ask)
        return await self.compute(think, game, view, style, seed, stream, ask)
