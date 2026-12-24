"""What a seat in the Fog sees of the match (spec F3 §4.7, §11.3): everything but the other side's
half and the moves that start or end there, and nothing that tells them."""

from __future__ import annotations

from app.engine.chess.board import square
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessState
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves

R = ChessRules()
FOG = "chess.fog"


def veiled(moves: str = "", *, fen: str = "", by: str = "white", card: str = FOG) -> ChessState:
    """After these moves the side ``by`` plays its Fog, before moving."""
    state = chaos_match(R, fen, **{by: [card]})  # type: ignore[arg-type]
    return play_card(R, play_moves(R, state, moves), card)


def test_only_the_other_player_loses_sight_of_the_half_of_who_played_it() -> None:
    state = play_moves(R, veiled(), "e2e4")
    black, white = R.view(state, 1), R.view(state, 0)
    assert not any(ch.isupper() for ch in black["board"])  # every white piece is on its half
    assert sum(ch.islower() for ch in black["board"]) == 16
    assert "." not in white["board"][:16] and white["material"] == [39, 39]
    assert black["history"] == [{"color": "white", "hidden": True}]
    assert black["last_move"] is None and black["material"] is None
    # the bot plays against what a person keeps in mind
    assert black["you"]["memory"] is not None and "N" in black["you"]["memory"]
    assert R.view(state, None)["board"] == white["board"]


def test_a_piece_that_comes_into_my_half_is_in_sight() -> None:
    state = play_moves(R, veiled("e2e4 d7d5"), "e4d5")  # it takes on black's half, from its own
    black = R.view(state, 1)
    assert black["history"][-1] == {"color": "white", "hidden": True}
    assert black["board"][square("d5")] == "P" and black["last_move"] is None


def test_a_move_is_hidden_when_it_starts_or_ends_in_the_hidden_half() -> None:
    fen = "4k3/7p/8/3N4/8/8/8/4K3 w - - 0 1"  # white's knight stands on black's half
    inside = R.view(play_moves(R, veiled(fen=fen), "d5b6"), 1)
    assert inside["history"][-1]["to"] == "b6" and inside["board"][square("b6")] == "N"
    assert inside["last_move"] == ["d5", "b6"]
    away = R.view(play_moves(R, veiled(fen=fen), "d5e3"), 1)
    assert away["history"][-1] == {"color": "white", "hidden": True}
    assert "N" not in away["board"] and away["last_move"] is None


def test_the_fog_tells_nothing_beyond_my_legal_moves() -> None:
    """Not the other side's castling rights, the en passant square or the 50-move count its hidden
    move left, the opening that move reached, nor which of my moves capture."""
    black = R.view(play_moves(R, veiled("e2e4 e7e5"), "d2d4"), 1)
    assert black["castling"] == "kq" and black["ep"] is None and black["halfmove"] is None
    assert black["opening"] is None and black["in_book"] is False
    assert black["you"]["moves"] and not any(m["capture"] for m in black["you"]["moves"])


def test_my_move_in_the_fog_does_not_tell_whom_it_checks_or_forks() -> None:
    state = play_moves(R, veiled("e2e4", by="black", card=f"{FOG}+"), "f7f6 d1h5")
    mine = R.view(state, 0)["history"][-1]  # Qh5+ forks the hidden king and h7
    assert mine["to"] == "h5" and mine["check"] is False and mine["fork"] == []
    assert R.view(state, 0)["castling"] == "KQ"
    assert R.view(state, 1)["history"][-1]["check"] is True


def test_the_fog_lifts_when_the_match_ends() -> None:
    state = play_moves(R, veiled("e2e4", by="black", card=f"{FOG}+"), "f7f6 d1h5")
    over = R.apply(state, Action("resign", 1)).state
    assert over.veils  # it never ran out, yet the end shows everything
    white = R.view(over, 0)
    assert white["board"][:8] == "rnbqkbnr" and white["history"][-1]["check"] is True
    assert white["opening"] is not None and white["halfmove"] == 1
