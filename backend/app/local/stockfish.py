"""Stockfish in the browser: the server's talk with it, carried line by line by a worker of the
page (``frontend/src/local/stockfish.ts``)."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Protocol

from app.services.stockfish import UciClient


class Engine(Protocol):
    def send(self, line: str) -> None: ...
    def stop(self) -> None: ...


# Begins an engine and says each line of it; None when it broke.
OpenEngine = Callable[[Callable[[str | None], None]], Engine]


class BrowserStockfish(UciClient):
    def __init__(self, open_engine: OpenEngine, movetime_ms: int = 300, timeout: float = 5) -> None:
        """``timeout``: longer than the server's, as the first question waits for a download."""
        super().__init__(movetime_ms, timeout)
        self._open_engine = open_engine
        self._engine: Engine | None = None
        self._heard: asyncio.Queue[str | None] = asyncio.Queue()

    async def _open(self) -> bool:
        if self._engine is not None:
            return False
        self._heard = asyncio.Queue()  # what an engine we gave up on still says is not read
        self._engine = self._open_engine(self._heard.put_nowait)
        return True

    async def _stop(self) -> None:
        engine, self._engine = self._engine, None
        if engine is not None:
            engine.stop()

    async def _send(self, line: str) -> None:
        assert self._engine is not None
        self._engine.send(line)

    async def _read(self) -> str:
        line = await self._heard.get()
        if line is None:
            raise EOFError("Stockfish broke")
        return line.strip()
