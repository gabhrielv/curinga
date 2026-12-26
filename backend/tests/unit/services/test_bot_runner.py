"""The bot runner (spec F3 §6.1, §6.4): the book, Stockfish on clean positions, our own search on
the rest, every failure handed back to our search, and decisions thought in worker processes."""

from __future__ import annotations

import asyncio
from typing import Any

from app.engine.bots import chess as chess_bot
from app.engine.bots.chess_levels import LEVELS
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.core.rng import Rng
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import PokerConfig
from app.services.bots import BotRunner
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves

R = ChessRules()
SEED = bytes(16)
OUT_OF_BOOK = "a2a3 h7h6 h2h3 a7a6"


class FakeStockfish:
    def __init__(self, answer: str | None) -> None:
        self.answer = answer
        self.asked: list[tuple[str, int]] = []

    async def best_move(self, fen: str, elo: int) -> str | None:
        self.asked.append((fen, elo))
        return self.answer

    async def close(self) -> None:
        pass


def runner(stockfish: FakeStockfish | None) -> BotRunner:
    return BotRunner(0, stockfish)  # type: ignore[arg-type]


def chess_view(moves: str) -> dict[str, Any]:
    state = play_moves(R, chaos_match(R), moves)
    return R.view(state, R.seat_to_move(state))


async def test_a_clean_position_out_of_the_book_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    view = chess_view(OUT_OF_BOOK)
    payload = await runner(stockfish).decide("chess", view, "strong", SEED, "bots:1:0")
    assert payload == {"kind": "move", "from": "e2", "to": "e4", "promotion": None}
    fen, elo = stockfish.asked[0]
    assert fen.startswith("rnbqkbnr/1pppppp1/p6p/8/8/P6P/1PPPPPP1/RNBQKBNR w KQkq -")
    assert elo == LEVELS["strong"].elo


async def test_the_book_comes_before_stockfish() -> None:
    stockfish = FakeStockfish("a2a3")
    view = chess_view("")
    payload = await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:0")
    assert payload is not None and stockfish.asked == []
    assert payload["from"] + payload["to"] in book_moves(chess_bot.position_from_view(view))


async def test_a_position_with_chaos_never_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    state = play_moves(R, chaos_match(R, white=["chess.fog"]), "e2e4 e7e5")
    state = play_moves(R, play_card(R, state, "chess.fog"), "g1f3")
    view = R.view(state, 1)  # black is in the Fog
    payload = await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:1")
    assert payload is not None and stockfish.asked == []


async def test_a_failed_or_disallowed_stockfish_answer_hands_over_to_our_search() -> None:
    view = chess_view(OUT_OF_BOOK)
    ours = chess_bot.decide(view, "club", Rng.from_seed(SEED, "bots:1:0"))
    for answer in (None, "e2e5", "a1a1q"):
        stockfish = FakeStockfish(answer)
        assert await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:0") == ours
        assert len(stockfish.asked) == 1


async def test_without_stockfish_our_search_plays_every_position() -> None:
    view = chess_view(OUT_OF_BOOK)
    ours = chess_bot.decide(view, "club", Rng.from_seed(SEED, "bots:1:0"))
    assert await runner(None).decide("chess", view, "club", SEED, "bots:1:0") == ours


async def test_worker_processes_decide_as_the_inline_bot_does() -> None:
    poker = PokerRules()
    state = poker.setup(PokerConfig(seats=3), SEED)
    seat = state.to_act
    assert seat is not None
    view = poker.view(state, seat)
    pooled = BotRunner(1)
    try:
        await pooled.warm()
        decided = await pooled.decide("poker", view, "maniac", SEED, f"bots:1:{seat}")
    finally:
        await pooled.close()
    assert decided == await runner(None).decide("poker", view, "maniac", SEED, f"bots:1:{seat}")


async def test_a_worker_that_dies_is_replaced_and_the_decision_still_comes() -> None:
    # Bug found while testing (26/12/2026): a worker process died on a computer short of memory, and
    # from then on every bot of that server stood still, until it was started again.
    bots = BotRunner(1)
    try:
        await bots.warm()
        view = chess_view(OUT_OF_BOOK)
        assert bots.pool is not None
        for worker in list(bots.pool._processes.values()):
            worker.kill()
        ours = chess_bot.decide(view, "beginner", Rng.from_seed(SEED, "bots:1:0"))
        decisions = [bots.decide("chess", view, "beginner", SEED, "bots:1:0") for _ in range(2)]
        assert await asyncio.gather(*decisions) == [ours, ours]  # two tables were waiting
        assert await bots.compute(abs, -3) == 3
    finally:
        await bots.close()
