"""How strong each chess AI is (spec F3 §6.3): run it after an edit of a level's line in
``app/engine/bots/chess_levels.py``. Outside CI.

Each level plays as on the server, with its mistakes: the opening book, Stockfish and our own
search, from ten classical openings, colours alternating, with no chaos and no clock. It meets the
level below it, or whom you say: another level, or a number, Stockfish at that strength. The
defaults take about a minute a pair.

    uv run python scripts/calibrate_chess.py
    uv run python scripts/calibrate_chess.py beginner --against casual
    uv run python scripts/calibrate_chess.py club --against 1320 --games 100

Without a Stockfish on the machine, run it where the server has one, from ``backend/``:

    docker run --rm -v "$PWD:/work:ro" -w /work curinga-api \\
        /app/.venv/bin/python scripts/calibrate_chess.py beginner
"""

from __future__ import annotations

import argparse
import asyncio
import math
import os
import statistics
import sys
import time
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engine.bots.chess import engine_payload
from app.engine.bots.chess_levels import LEVELS
from app.engine.chess.board import square, to_fen
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.services.bots import BotRunner
from app.services.stockfish import StockfishClient

OPENINGS = (
    "e2e4 e7e5",
    "d2d4 d7d5",
    "c2c4 e7e5",
    "e2e4 c7c5",
    "d2d4 g8f6 c2c4 e7e6",
    "e2e4 e7e6",
    "e2e4 c7c6",
    "g1f3 d7d5",
    "e2e4 d7d5",
    "d2d4 f7f5",
)
MAX_PLIES = 240  # longer games are scored as draws
# Held to a strength, Stockfish picks its move at a depth it reaches at once: more time than this
# only makes the games longer.
MOVETIME_MS = 30
R = ChessRules()


@dataclass(frozen=True, slots=True)
class Pair:
    level: str
    against: str | int  # another level, or Stockfish at this strength


@dataclass(frozen=True, slots=True)
class Played:
    points: float  # the level's: 1, ½ or 0
    seconds: tuple[float, ...]  # of each of its moves


def pairs(level: str | None, against: str | None) -> list[Pair]:
    names = list(LEVELS)
    foe: str | int | None = int(against) if against and against.isdigit() else against
    if isinstance(foe, str) and foe not in LEVELS:
        raise SystemExit(f"against whom? One of {', '.join(names)}, or a strength such as 1320")
    chosen = names if level is None else [level]
    return [Pair(name, foe or names[abs(names.index(name) - 1)]) for name in chosen]


def apart(points: float) -> float:
    """How many rating points above the other a share of the points puts one (below 0: under)."""
    share = min(max(points, 0.01), 0.99)
    return 400 * math.log10(share / (1 - share))


async def game(pair: Pair, n: int, runner: BotRunner) -> Played:
    ours = n % 2  # seat 0 plays white
    seed = n.to_bytes(16, "big")
    state = R.setup(ChessConfig(white=0, clock_ms=0), seed)
    for text in OPENINGS[(n // 2) % len(OPENINGS)].split():
        seat = R.seat_to_move(state)
        state = R.apply(state, Action("move", seat, square(text[:2]), square(text[2:4]))).state
    seconds = []
    for ply in range(MAX_PLIES):
        if state.phase is not Phase.PLAYING:
            break
        seat = R.seat_to_move(state)
        view = R.view(state, seat)
        player = pair.level if seat == ours else pair.against
        started = time.perf_counter()
        if isinstance(player, int):
            assert runner.stockfish is not None, "a strength is Stockfish's: there is none here"
            said = await runner.stockfish.best_move(to_fen(state.pos), player)
            payload = engine_payload(view, said)
        else:
            payload = await runner.decide("chess", view, player, seed, f"bots:{ply}:{seat}")
        assert payload is not None
        if seat == ours:
            seconds.append(time.perf_counter() - started)
        state = R.apply(state, R.parse_action(seat, payload)).state
    winners = state.result.winners if state.result else ()
    points = 1.0 if winners == (ours,) else 0.0 if winners == (1 - ours,) else 0.5
    return Played(points, tuple(seconds))


def _play(job: tuple[Pair, Sequence[int], Sequence[str] | None]) -> list[Played]:
    """Some games of a pair, in a process of their own with a Stockfish of their own."""
    pair, numbers, command = job

    async def play() -> list[Played]:
        runner = BotRunner(0, StockfishClient(command, MOVETIME_MS) if command else None)
        try:
            return [await game(pair, n, runner) for n in numbers]
        finally:
            await runner.close()

    return asyncio.run(play())


def told(pair: Pair, points: Sequence[float], seconds: Sequence[float]) -> str:
    share = statistics.mean(points)
    margin = 2 * statistics.pstdev(points) / len(points) ** 0.5
    gap = apart(share)
    late = statistics.quantiles(seconds, n=20)[-1]
    return (
        f"{pair.level} against {pair.against}: {share:.0%} of {len(points)} games, about "
        f"{abs(round(gap, -1)):.0f} points {'below' if gap < 0 else 'above'} (share within "
        f"{margin:.0%}); a move takes {statistics.mean(seconds):.2f} s, {late:.2f} s at its slowest"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("level", nargs="?", choices=list(LEVELS))
    parser.add_argument(
        "--against", help="a level, or Stockfish's strength (default: the one below)"
    )
    parser.add_argument("--games", type=int, default=60)
    parser.add_argument("--workers", type=int, default=min(6, os.cpu_count() or 1))
    parser.add_argument("--stockfish", default="/usr/games/stockfish")
    args = parser.parse_args()
    command = [args.stockfish] if os.access(args.stockfish, os.X_OK) else None
    if command is None:
        print("no Stockfish here: our own search plays every position", flush=True)
    with ProcessPoolExecutor(args.workers) as pool:
        for pair in pairs(args.level, args.against):
            batches = [range(i, args.games, args.workers * 2) for i in range(args.workers * 2)]
            jobs = [(pair, batch, command) for batch in batches if batch]
            games = [played for batch in pool.map(_play, jobs) for played in batch]
            seconds = [second for played in games for second in played.seconds]
            print(told(pair, [played.points for played in games], seconds), flush=True)


if __name__ == "__main__":
    main()
