"""What the review reads from a stored chess match (spec F3 §6.5): one position per move, seen by
the side to move there even when a Pressa gives one side two moves running, and which of them
Stockfish may be asked about."""

from __future__ import annotations

from typing import Any

from app.engine.chess.board import square
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig
from app.engine.events.modes import EventsMode
from app.services.analysis import _clean, _ended, walk
from app.services.games import CHESS
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves

R = ChessRules()
CONFIG = {"game": "chess", "events_mode": "random", "clock": "none"}
SEATS = [{"kind": "user", "white": True}, {"kind": "user", "white": False}]


def _dealt(card_id: str) -> tuple[bytes, int]:
    """A seed that deals white this card at the start, and where in the hand it is."""
    config = ChessConfig(white=0, clock_ms=0, events_mode=EventsMode.RANDOM)
    for n in range(2_000):
        seed = n.to_bytes(16, "big")
        hand = R.setup(config, seed).hands[0]
        if card_id in hand:
            return seed, hand.index(card_id)
    raise AssertionError(f"no seed deals {card_id}")


def _move(seat: int, text: str) -> dict[str, Any]:
    action = Action("move", seat, square(text[:2]), square(text[2:4]))
    return CHESS.action_to_json(action)


def test_two_moves_running_belong_to_the_side_that_made_them() -> None:
    seed, index = _dealt("chess.haste")
    card = CHESS.action_to_json(Action("play_card", 0, index=index))
    both = [card, _move(0, "e2e4"), _move(0, "d2d4"), _move(1, "e7e5")]
    walked = walk("chess", CONFIG, SEATS, seed, both)
    assert [ply.color for ply in walked.plies] == [0, 0, 1]
    assert [pos.turn for pos, _, _ in walked.positions] == [0, 0, 1, 0]
    assert walked.positions[1][2] is None  # Stockfish knows no second move


def test_a_second_move_left_out_passes_the_turn_in_the_same_position() -> None:
    seed, index = _dealt("chess.haste")
    card = CHESS.action_to_json(Action("play_card", 0, index=index))
    stop = CHESS.action_to_json(Action("end_turn", 0))
    walked = walk("chess", CONFIG, SEATS, seed, [card, _move(0, "e2e4"), stop, _move(1, "e7e5")])
    assert [ply.color for ply in walked.plies] == [0, 1]
    assert [pos.turn for pos, _, _ in walked.positions] == [0, 1, 0]


def test_stockfish_is_asked_only_about_a_board_without_any_card() -> None:
    start = chaos_match(R, white=["chess.lava", "chess.shield"])
    assert _clean(start)
    announced = play_card(R, start, "chess.lava", "a3 b4 c6 d6")
    assert not _clean(announced)
    assert not _clean(play_moves(R, announced, "e2e4 e7e5"))
    assert not _clean(play_moves(R, play_card(R, start, "chess.shield"), "e2e4"))


def test_a_mate_that_nobody_saved_ends_as_a_mate_however_the_match_ended() -> None:
    back_rank = "4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 11"
    state = play_moves(R, chaos_match(R, back_rank, white=["chess.wall"]), "e8e1")
    assert state.result is None  # the Muralha in hand could still save it
    given_up = R.apply(state, Action("resign", 0)).state
    assert _ended(given_up) == "mate"
