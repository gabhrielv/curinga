"""The bot runner (spec F3 §6.1, §6.4): the book, Stockfish on clean positions, our own search on
the rest, every failure handed back to our search, and decisions thought in worker processes."""

from __future__ import annotations

from typing import Any

from app.engine.bots import chess as chess_bot
from app.engine.chess.events import FOG
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import ChessConfig
from app.engine.core.rng import Rng
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import PokerConfig
from app.services.bots import BotRunner
from tests.unit.engine.test_chess_events import announce, play

R = ChessRules()
SEED = bytes(16)
OUT_OF_BOOK = "a2a3 h7h6 h2h3 a7a6"


class FakeStockfish:
    def __init__(self, answer: str | None) -> None:
        self.answer = answer
        self.asked: list[tuple[str, str]] = []

    async def best_move(self, fen: str, level: str) -> str | None:
        self.asked.append((fen, level))
        return self.answer

    async def close(self) -> None:
        pass


def runner(stockfish: FakeStockfish | None) -> BotRunner:
    return BotRunner(0, stockfish)  # type: ignore[arg-type]


def chess_view(moves: str, **events: Any) -> dict[str, Any]:
    state = R.setup(ChessConfig(white=0), SEED)
    if events.get("fog"):
        state = announce(state, FOG)
    state = play(state, moves)
    return R.view(state, R.seat_to_move(state))


async def test_a_clean_position_out_of_the_book_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    view = chess_view(OUT_OF_BOOK)
    payload = await runner(stockfish).decide("chess", view, "strong", SEED, "bots:1:0")
    assert payload == {"kind": "move", "from": "e2", "to": "e4", "promotion": None}
    fen, level = stockfish.asked[0]
    assert fen.startswith("rnbqkbnr/1pppppp1/p6p/8/8/P6P/1PPPPPP1/RNBQKBNR w KQkq -")
    assert level == "strong"


async def test_the_book_comes_before_stockfish() -> None:
    stockfish = FakeStockfish("a2a3")
    view = chess_view("")
    payload = await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:0")
    assert payload is not None and stockfish.asked == []
    assert payload["from"] + payload["to"] in book_moves(chess_bot.position_from_view(view))


async def test_a_position_with_chaos_never_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    view = chess_view("e2e4 e7e5 g1f3", fog=True)  # black is in the Fog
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
