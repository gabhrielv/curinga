"""Stockfish in the browser: the server's own talk with it (tests/unit/services/test_stockfish.py),
carried by the page's worker, which is a stand-in here."""

from __future__ import annotations

from collections.abc import Callable

import pytest

from app.engine.chess.analysis import Line
from app.local.stockfish import BrowserStockfish

START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
Hear = Callable[[str | None], None]


class Engine:
    """What the worker hands over: it takes lines, and its answers are heard one by one."""

    def __init__(self, hear: Hear, answers: list[str | None]) -> None:
        self.hear, self.answers = hear, answers
        self.said: list[str] = []
        self.stopped = False

    def send(self, line: str) -> None:
        self.said.append(line)
        if line == "uci":
            self.hear("uciok")
        elif line == "isready":
            self.hear("readyok")
        elif line.startswith("go"):
            for answer in self.answers:
                self.hear(answer)

    def stop(self) -> None:
        self.stopped = True


class Page:
    def __init__(self, *answers: list[str | None]) -> None:
        self.answers = list(answers)
        self.engines: list[Engine] = []

    def open(self, hear: Hear) -> Engine:
        engine = Engine(hear, self.answers[min(len(self.engines), len(self.answers) - 1)])
        self.engines.append(engine)
        return engine


async def test_it_is_asked_as_the_server_asks_it() -> None:
    page = Page(["info depth 1 score cp 20", "bestmove g1f3 ponder d7d5"])
    stockfish = BrowserStockfish(page.open)
    assert page.engines == []  # only a match of chess brings it
    assert await stockfish.best_move(START, 1700) == "g1f3"
    said = page.engines[0].said
    assert "setoption name UCI_LimitStrength value true" in said
    assert "setoption name UCI_Elo value 1700" in said
    assert said[-2:] == [f"position fen {START}", "go movetime 300"]
    await stockfish.best_move(START, 1700)
    assert len(page.engines) == 1


async def test_a_review_reads_the_two_best_lines() -> None:
    page = Page(
        [
            "info depth 12 multipv 1 score cp 35 nodes 9000 pv d2d4 d7d5",
            "info depth 12 multipv 2 score mate -3 nodes 9000 pv f2f3 e7e5",
            "bestmove d2d4",
        ]
    )
    lines = await BrowserStockfish(page.open).lines(START)
    assert lines == [Line("d2d4", cp=35), Line("f2f3", mate=-3)]


@pytest.mark.parametrize("broken", [[None], []], ids=["did not load", "never answers"])
async def test_a_failure_is_none_and_the_next_question_has_a_fresh_one(
    broken: list[str | None],
) -> None:
    page = Page(broken, ["bestmove e2e4"])
    stockfish = BrowserStockfish(page.open, timeout=0.05)
    assert await stockfish.best_move(START, 1320) is None
    assert page.engines[0].stopped
    page.engines[0].hear("bestmove a2a3")  # too late: it is nobody's answer
    assert await stockfish.best_move(START, 1320) == "e2e4"
    await stockfish.close()
    assert page.engines[1].stopped
