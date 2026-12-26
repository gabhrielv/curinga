"""Stockfish over UCI (spec F3 §6.1, §6.4): one engine for the whole server, one question at a
time, a time limit on every answer, and a fresh engine after any failure. A failure answers None
and the bot's own brain decides instead, so the table never freezes. Without the binary the server
starts with a warning and our own search plays every position."""

from __future__ import annotations

import asyncio
import logging
import os
from abc import ABC, abstractmethod
from collections.abc import Sequence
from typing import TYPE_CHECKING, Protocol

from app.engine.chess.analysis import Line

if TYPE_CHECKING:
    from app.core.config import Settings

log = logging.getLogger("curinga.stockfish")

# The end-of-match review (spec F3 §6.5): full strength, the two best lines.
REVIEW = {"UCI_LimitStrength": "false", "Skill Level": "20", "MultiPV": "2"}
REVIEW_DEPTH = 12


class StockfishLike(Protocol):
    """Who plays and reviews the positions without chaos: this module's process on the server,
    another one in the browser. ``None`` when it could not answer."""

    async def best_move(self, fen: str, elo: int) -> str | None: ...
    async def lines(self, fen: str) -> list[Line] | None: ...
    async def close(self) -> None: ...


class UciClient(ABC):
    """What is said to Stockfish, whatever carries the lines: the same strength and the same time
    a move everywhere. The carrier raises ``OSError`` or ``EOFError`` when it breaks."""

    def __init__(self, movetime_ms: int, timeout: float) -> None:
        self.movetime_ms = movetime_ms
        self.timeout = timeout  # the start-up handshake included
        self._options: dict[str, str] | None = None
        self._lock = asyncio.Lock()

    @abstractmethod
    async def _open(self) -> bool:
        """An engine to talk to; True for a fresh one, which was told nothing yet."""

    @abstractmethod
    async def _stop(self) -> None: ...

    @abstractmethod
    async def _send(self, line: str) -> None: ...

    @abstractmethod
    async def _read(self) -> str: ...

    async def best_move(self, fen: str, elo: int) -> str | None:
        """Stockfish's move in UCI (e2e4, e7e8q) at that strength, or None if it failed to answer.
        How strong each level is, is a number of its line (``app/engine/bots/chess_levels.py``)."""
        async with self._lock:
            try:
                return await asyncio.wait_for(self._ask(fen, elo), self.timeout)
            except (TimeoutError, OSError, EOFError) as exc:
                log.warning("Stockfish failed (%r); a fresh process answers next time", exc)
                await self._stop()
                return None
            except asyncio.CancelledError:
                await self._stop()  # its answer would reach the next question
                raise

    async def lines(self, fen: str, depth: int = REVIEW_DEPTH) -> list[Line] | None:
        """The two best lines of a position at full strength, or None if Stockfish failed."""
        async with self._lock:
            try:
                return await asyncio.wait_for(self._lines(fen, depth), self.timeout + 10)
            except (TimeoutError, OSError, EOFError) as exc:
                log.warning("Stockfish failed (%r); a fresh process answers next time", exc)
                await self._stop()
                return None
            except asyncio.CancelledError:
                await self._stop()
                raise

    async def close(self) -> None:
        async with self._lock:
            await self._stop()

    async def _ask(self, fen: str, elo: int) -> str | None:
        await self._start()
        await self._set({"UCI_LimitStrength": "true", "UCI_Elo": str(elo), "MultiPV": "1"})
        await self._send(f"position fen {fen}")
        await self._send(f"go movetime {self.movetime_ms}")
        while True:
            words = (await self._read()).split()
            if words and words[0] == "bestmove":
                return words[1] if len(words) > 1 and words[1] != "(none)" else None

    async def _lines(self, fen: str, depth: int) -> list[Line]:
        await self._start()
        await self._set(REVIEW)
        await self._send(f"position fen {fen}")
        await self._send(f"go depth {depth}")
        found: dict[int, Line] = {}
        while True:
            words = (await self._read()).split()
            if words and words[0] == "bestmove":
                return [found[k] for k in sorted(found)]
            line = _info_line(words)
            if line is not None:
                found[line[0]] = line[1]

    async def _set(self, options: dict[str, str]) -> None:
        if options != self._options:
            for name, value in options.items():
                await self._send(f"setoption name {name} value {value}")
            self._options = options

    async def _start(self) -> None:
        if not await self._open():
            return
        self._options = None
        await self._send("uci")
        await self._until("uciok")
        await self._send("setoption name Threads value 1")
        await self._send("setoption name Hash value 16")
        await self._send("isready")
        await self._until("readyok")

    async def _until(self, token: str) -> None:
        while await self._read() != token:
            pass


class StockfishClient(UciClient):
    """The binary, in a process of its own."""

    def __init__(self, command: Sequence[str], movetime_ms: int = 300) -> None:
        super().__init__(movetime_ms, movetime_ms / 1000 + 2)
        self.command = list(command)
        self._proc: asyncio.subprocess.Process | None = None

    @classmethod
    def from_settings(cls, settings: Settings) -> StockfishClient | None:
        path = settings.stockfish_path
        if not path:
            return None
        if not os.access(path, os.X_OK):
            log.warning("no Stockfish at %s: our own chess AI plays every position", path)
            return None
        return cls([path], settings.stockfish_movetime_ms)

    async def _open(self) -> bool:
        if self._proc is not None and self._proc.returncode is None:
            return False
        self._proc = await asyncio.create_subprocess_exec(
            *self.command,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        return True

    async def _stop(self) -> None:
        proc, self._proc = self._proc, None
        if proc is not None and proc.returncode is None:
            proc.kill()
            await proc.wait()

    async def _send(self, line: str) -> None:
        assert self._proc is not None and self._proc.stdin is not None
        self._proc.stdin.write(f"{line}\n".encode())
        await self._proc.stdin.drain()

    async def _read(self) -> str:
        assert self._proc is not None and self._proc.stdout is not None
        line = await self._proc.stdout.readline()
        if not line:
            raise EOFError("Stockfish closed its output")
        return line.decode().strip()


def _info_line(words: list[str]) -> tuple[int, Line] | None:
    """``info depth 12 multipv 2 score cp -31 ... pv e7e5 g1f3`` as (2, Line("e7e5", cp=-31));
    the deepest report of each line wins, as it comes last."""
    if not words or words[0] != "info" or "pv" not in words or "score" not in words:
        return None
    rank = int(words[words.index("multipv") + 1]) if "multipv" in words else 1
    at = words.index("score")
    kind, value = words[at + 1], int(words[at + 2])
    move = words[words.index("pv") + 1]
    return rank, Line(move, cp=value) if kind == "cp" else Line(move, mate=value)
