"""Stockfish over UCI (spec F3 §6.1, §6.4): one process for the whole server, one question at a
time, a time limit on every answer, and a fresh process after any failure. A failure answers
None and the bot's own brain decides instead, so the table never freezes. Without the binary the
server starts with a warning and our own search plays every position."""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Sequence

from app.core.config import Settings

log = logging.getLogger("curinga.stockfish")

# Spec F3 §6.3; the calibration script (scripts/calibrate_chess.py) checks each pair.
LEVEL_OPTIONS: dict[str, dict[str, str]] = {
    "beginner": {"UCI_LimitStrength": "false", "Skill Level": "1"},
    "club": {"UCI_LimitStrength": "true", "UCI_Elo": "1700"},
    "strong": {"UCI_LimitStrength": "true", "UCI_Elo": "2100"},
}


class StockfishClient:
    def __init__(self, command: Sequence[str], movetime_ms: int = 300) -> None:
        self.command = list(command)
        self.movetime_ms = movetime_ms
        self.timeout = movetime_ms / 1000 + 2  # the start-up handshake included
        self._proc: asyncio.subprocess.Process | None = None
        self._level: str | None = None
        self._lock = asyncio.Lock()

    @classmethod
    def from_settings(cls, settings: Settings) -> StockfishClient | None:
        path = settings.stockfish_path
        if not path:
            return None
        if not os.access(path, os.X_OK):
            log.warning("no Stockfish at %s: our own chess AI plays every position", path)
            return None
        return cls([path], settings.stockfish_movetime_ms)

    async def best_move(self, fen: str, level: str) -> str | None:
        """Stockfish's move in UCI (e2e4, e7e8q) at ``level``, or None if it failed to answer."""
        async with self._lock:
            try:
                return await asyncio.wait_for(self._ask(fen, level), self.timeout)
            except (TimeoutError, OSError, EOFError) as exc:
                log.warning("Stockfish failed (%r); a fresh process answers next time", exc)
                await self._stop()
                return None
            except asyncio.CancelledError:
                await self._stop()  # its answer would reach the next question
                raise

    async def close(self) -> None:
        async with self._lock:
            await self._stop()

    async def _ask(self, fen: str, level: str) -> str | None:
        await self._start()
        if level != self._level:
            for name, value in LEVEL_OPTIONS.get(level, LEVEL_OPTIONS["club"]).items():
                await self._send(f"setoption name {name} value {value}")
            self._level = level
        await self._send(f"position fen {fen}")
        await self._send(f"go movetime {self.movetime_ms}")
        while True:
            words = (await self._read()).split()
            if words and words[0] == "bestmove":
                return words[1] if len(words) > 1 and words[1] != "(none)" else None

    async def _start(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            return
        self._proc = await asyncio.create_subprocess_exec(
            *self.command,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        self._level = None
        await self._send("uci")
        await self._until("uciok")
        await self._send("setoption name Threads value 1")
        await self._send("setoption name Hash value 16")
        await self._send("isready")
        await self._until("readyok")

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

    async def _until(self, token: str) -> None:
        while await self._read() != token:
            pass
