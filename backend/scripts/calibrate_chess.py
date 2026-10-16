"""Calibrate our chess AI against Stockfish (spec F3 §6.3). Outside CI: run it on the production
machine, where the times count.

Each level of our AI plays its Stockfish pair (scripts' LEVEL_OPTIONS) from ten classical
openings, colours alternating, with no chaos and no clock. It prints the score and the time per
move; with --search it bisects the budget until the score is near 50%. Put the budgets it finds in
app/engine/bots/chess.py (LEVELS) and write down the gap that remains at the strong level.

    uv run python scripts/calibrate_chess.py --games 20
    uv run python scripts/calibrate_chess.py --level strong --search --stockfish /path/to/stockfish
"""

from __future__ import annotations

import argparse
import asyncio
import statistics
import sys
import time
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engine.bots import chess as bot
from app.engine.chess.board import square, to_fen
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.core.rng import Rng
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
R = ChessRules()


async def game(n: int, level: str, stockfish: StockfishClient) -> tuple[float, list[float]]:
    """One game; our AI's points (1, ½ or 0) and its seconds per move."""
    ours = n % 2  # seat 0 plays white
    state = R.setup(ChessConfig(white=0, clock_ms=0), n.to_bytes(16, "big"))
    for text in OPENINGS[(n // 2) % len(OPENINGS)].split():
        seat = R.seat_to_move(state)
        state = R.apply(state, Action("move", seat, square(text[:2]), square(text[2:4]))).state
    rng, times, plies = Rng.from_seed(bytes(16), f"calibrate:{n}"), [], 0
    while state.phase is Phase.PLAYING and plies < MAX_PLIES:
        seat = R.seat_to_move(state)
        if seat == ours:
            started = time.perf_counter()
            move = bot.choose_move(R.view(state, seat), level, rng)
            times.append(time.perf_counter() - started)
            frm, to, promotion = move.frm, move.to, move.promotion
        else:
            uci = await stockfish.best_move(to_fen(state.pos), level)
            if uci is None:
                raise SystemExit("Stockfish gave no move")
            frm, to, promotion = square(uci[:2]), square(uci[2:4]), uci[4:]
        state = R.apply(state, Action("move", seat, frm, to, promotion)).state
        plies += 1
    if state.result is None or len(state.result.winners) == 2:
        return 0.5, times
    return (1.0 if state.result.winners == (ours,) else 0.0), times


async def match(level: str, games: int, stockfish: StockfishClient) -> tuple[float, list[float]]:
    points, times = 0.0, []
    for n in range(games):
        p, t = await game(n, level, stockfish)
        points += p
        times += t
        print(f"  game {n + 1}/{games}: {p}", flush=True)
    return points / games, times


def report(level: str, budget: int, score: float, times: list[float]) -> None:
    p95 = statistics.quantiles(times, n=20)[-1] if len(times) >= 20 else max(times)
    print(
        f"{level}: budget {budget}, score {score:.0%} against Stockfish, "
        f"move {statistics.mean(times):.2f} s on average, {p95:.2f} s p95"
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--games", type=int, default=20)
    parser.add_argument("--level", choices=sorted(bot.LEVELS), action="append")
    parser.add_argument("--search", action="store_true", help="bisect the budget toward 50%")
    parser.add_argument("--stockfish", default="/usr/games/stockfish")
    args = parser.parse_args()
    stockfish = StockfishClient([args.stockfish])
    try:
        for level in args.level or sorted(bot.LEVELS):
            spec = bot.LEVELS[level]
            low, high = spec.budget // 4, spec.budget * 4
            while True:
                score, times = await match(level, args.games, stockfish)
                report(level, bot.LEVELS[level].budget, score, times)
                if not args.search or abs(score - 0.5) <= 0.1 or high - low < spec.budget // 8:
                    break
                budget = bot.LEVELS[level].budget
                low, high = (budget, high) if score < 0.5 else (low, budget)
                bot.LEVELS[level] = replace(bot.LEVELS[level], budget=(low + high) // 2)
    finally:
        await stockfish.close()


if __name__ == "__main__":
    asyncio.run(main())
