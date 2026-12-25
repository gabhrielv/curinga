"""The Stockfish client (spec F3 §6.1, §6.4): UCI against a stand-in engine, every failure turned
into None and a fresh process, and one integration test against the real binary when present."""

from __future__ import annotations

import asyncio
import os
import sys
import time
from pathlib import Path

import pytest

from app.core.config import Settings
from app.engine.bots.chess import LEVELS
from app.engine.chess.analysis import Line
from app.services.stockfish import LEVEL_OPTIONS, StockfishClient

FAKE = Path(__file__).resolve().parents[2] / "fixtures" / "fake_uci.py"
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
REAL = os.environ.get("CURINGA_STOCKFISH_PATH", "/usr/games/stockfish")  # apt puts it there


def fake(tmp_path: Path, mode: str, move: str = "e2e4", movetime_ms: int = 50) -> StockfishClient:
    return StockfishClient(
        [sys.executable, str(FAKE), mode, move, str(tmp_path / "said.txt")], movetime_ms
    )


def said(tmp_path: Path) -> list[str]:
    return (tmp_path / "said.txt").read_text().splitlines()


async def test_it_asks_for_a_move_at_the_level_s_strength(tmp_path: Path) -> None:
    client = fake(tmp_path, "ok", "g1f3")
    assert await client.best_move(START, "club") == "g1f3"
    lines = said(tmp_path)
    assert lines[:2] == ["uci", "setoption name Threads value 1"]
    assert "setoption name UCI_LimitStrength value true" in lines
    assert "setoption name UCI_Elo value 1700" in lines
    assert lines[-2:] == [f"position fen {START}", "go movetime 50"]
    await client.close()


def test_every_level_of_ours_has_its_pair() -> None:
    """A level with no pair would play a person's chess at the club's strength."""
    assert set(LEVEL_OPTIONS) == {*LEVELS, "review"}


async def test_the_level_is_set_once_until_it_changes(tmp_path: Path) -> None:
    client = fake(tmp_path, "ok")
    await client.best_move(START, "strong")
    await client.best_move(START, "strong")
    await client.best_move(START, "beginner")
    lines = said(tmp_path)
    assert lines.count("setoption name UCI_Elo value 2100") == 1
    assert "setoption name Skill Level value 0" in lines
    await client.close()


async def test_a_review_reads_the_two_best_lines_at_full_strength(tmp_path: Path) -> None:
    client = fake(tmp_path, "lines")
    assert await client.lines(START) == [Line("d2d4", cp=35), Line("f2f3", mate=-3)]
    lines = said(tmp_path)
    assert "setoption name MultiPV value 2" in lines and "go depth 12" in lines
    assert "setoption name UCI_LimitStrength value false" in lines
    await client.best_move(START, "club")  # a bot's move goes back to one line, at its level
    assert said(tmp_path)[-5:-2] == [
        "setoption name UCI_LimitStrength value true",
        "setoption name UCI_Elo value 1700",
        "setoption name MultiPV value 1",
    ]
    await client.close()


@pytest.mark.parametrize("mode", ["hang", "die", "none"])
async def test_an_engine_that_hangs_dies_or_has_no_move_answers_none(
    tmp_path: Path, mode: str
) -> None:
    client = fake(tmp_path, mode)
    client.timeout = 1.0
    started = time.monotonic()
    assert await client.best_move(START, "club") is None
    assert time.monotonic() - started < 2
    await client.close()


async def test_after_a_failure_a_fresh_process_answers(tmp_path: Path) -> None:
    client = fake(tmp_path, "die")
    assert await client.best_move(START, "club") is None
    client.command[2] = "ok"  # the next process answers
    assert await client.best_move(START, "club") == "e2e4"
    assert said(tmp_path).count("uci") == 2
    await client.close()


async def test_a_question_cancelled_midway_leaves_no_answer_for_the_next(tmp_path: Path) -> None:
    """A question cancelled while Stockfish thinks (a room or the server stopping) must not leave
    its answer in the pipe, where the next question, about another position, would read it."""
    client = fake(tmp_path, "slow")
    asked = asyncio.create_task(client.best_move(START, "club"))
    while not (tmp_path / "said.txt").exists() or "go movetime 50" not in said(tmp_path):
        await asyncio.sleep(0.01)
    asked.cancel()
    with pytest.raises(asyncio.CancelledError):
        await asked
    black = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    assert await client.best_move(black, "club") == "e7e5"
    await client.close()


def test_without_the_binary_there_is_no_client(caplog: pytest.LogCaptureFixture) -> None:
    assert StockfishClient.from_settings(Settings(stockfish_path="")) is None
    assert StockfishClient.from_settings(Settings(stockfish_path="/nowhere/stockfish")) is None
    assert "our own chess AI plays every position" in caplog.text


@pytest.mark.skipif(not os.access(REAL, os.X_OK), reason="Stockfish is not installed here")
async def test_the_real_stockfish_answers_a_legal_move_in_time() -> None:
    client = StockfishClient([REAL], movetime_ms=300)
    started = time.monotonic()
    move = await client.best_move("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "strong")
    assert move == "a1a8"  # the back-rank mate
    assert time.monotonic() - started < 2
    lines = await client.lines("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1")
    assert lines is not None and lines[0] == Line("a1a8", mate=1) and len(lines) == 2
    await client.close()
