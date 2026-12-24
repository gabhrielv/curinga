"""The five board cards of chess: Lava, Gelo, Muralha, Coroação and Troca de papéis (wave 1 spec
§12.3)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.chess.board import (
    BLACK,
    WHITE,
    find_kings,
    from_fen,
    kind_of,
    square,
    square_name,
)
from app.engine.chess.cards.base import Need, marked
from app.engine.chess.movegen import exposed, in_check, legal_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, CardPlay, ChessState, Effect, Phase
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from tests.unit.engine.chess_helpers import (
    chaos_match,
    play_card,
    play_moves,
    settle,
    squares,
    targets,
)

R = ChessRules()
LAVA, ICE, WALL = "chess.lava", "chess.ice", "chess.wall"
CROWN, SWAP = "chess.coronation", "chess.role_swap"
OPEN = "4k3/p6p/8/8/8/8/P6P/4K3 w - - 0 1"
OPEN_BLACK = OPEN.replace(" w ", " b ")
# black plays Re1, mate on the back rank
BEFORE_MATE = "4r1k1/p7/8/8/8/8/P4PPP/6K1 b - - 0 1"


def need(state: ChessState, card_id: str) -> Need:
    seat = R.seat_to_move(state)
    return R.turns.needs(state, seat)[state.hands[seat].index(card_id)]


def names(sqs: tuple[int, ...]) -> set[str]:
    return {square_name(sq) for sq in sqs}


def kind(state: ChessState, name: str) -> str:
    p = state.pos.board[square(name)]
    return kind_of(p) if p else ""


def live(state: ChessState) -> list[str]:
    return [e.card_id for e in R.turns.live(state)]


def refused(state: ChessState, card_id: str, sqs: str = "") -> bool:
    try:
        play_card(R, state, card_id, sqs)
    except EngineError as error:
        return error.code == "CARD_NOT_PLAYABLE"
    return False


# ------------------------------------------------------------------------------ Lava and Gelo
@pytest.mark.parametrize("card_id", [LAVA, ICE])
def test_lava_and_ice_take_4_empty_squares_anywhere_but_beside_a_king(card_id: str) -> None:
    state = chaos_match(R, "8/4k3/8/8/3p4/8/4K3/8 w - - 0 1", white=[card_id])
    asked = need(state, card_id)
    options = names(asked.options)
    assert asked.count == 4 and asked.sets is None and asked.allows(asked.suggest)
    assert {"a8", "h1", "a1", "h8"} <= options
    assert not options & {"d1", "e1", "f1", "d2", "f2", "d3", "e3", "f3", "d8", "e6", "f7"}
    assert "d4" not in options
    # all four on the other side's half
    state = play_card(R, state, card_id, "a8 b8 g8 h8")
    assert refused(chaos_match(R, OPEN, white=[card_id]), card_id, "a4 b4 c4")
    assert names(state.effects[0].squares) == {"a8", "b8", "g8", "h8"}


def test_lava_burns_at_the_start_of_the_owners_next_turn_for_both_colours() -> None:
    fen = "4k3/p7/2n5/8/8/2N5/7P/4K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = play_moves(R, state, "e1f1 e8f8")
    assert live(state) == [LAVA]
    state = play_moves(R, state, "c3d5")
    assert kind(state, "d5") == "n"  # it may stop there, capture and give check
    state = play_moves(R, state, "c6d4")
    assert (kind(state, "d5"), kind(state, "d4")) == ("", "n")  # white's turn began
    state = play_moves(R, state, "f1g1")
    assert kind(state, "d4") == ""  # and now black's
    assert state.burned == ((WHITE, "n"), (BLACK, "n"))


def test_lava_that_ends_at_the_turn_does_not_burn() -> None:
    fen = "4k3/p7/8/8/8/2N5/7P/4K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = play_moves(R, state, "e1f1 e8f8 f1g1 f8g8 g1h1 g8h8 h1g1 h8g8")
    assert R.turns.turns_left(state, state.effects[0]) == 1
    state = play_moves(R, state, "c3d5 g8f8")
    assert state.effects == () and state.pos.lava == frozenset()
    assert kind(state, "d5") == "n"


def test_lava_that_opens_now_burns_only_from_the_next_turn() -> None:
    fen = "4k3/p7/8/8/8/2N5/7P/4K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = play_moves(R, state, "c3d5 e8f8")
    assert live(state) == [LAVA] and kind(state, "d5") == "n"  # it may still leave
    assert kind(play_moves(R, state, "d5b4 f8g8"), "b4") == "n"
    assert kind(play_moves(R, state, "e1f1 f8g8"), "d5") == ""


def test_a_burn_that_would_open_a_check_on_the_side_that_moved_waits() -> None:
    fen = "4k2p/8/8/8/4N3/8/8/K3R3 b - - 0 1"
    state = chaos_match(R, fen)
    lava = Effect(LAVA, 0, 0, 7, squares=squares("e4"))
    state = replace(state, effects=(lava,), pos=replace(state.pos, lava=frozenset(lava.squares)))
    state = play_moves(R, state, "h8h7")
    assert kind(state, "e4") == "n"
    state = play_moves(R, state, "a1b1 e8d8")
    assert kind(state, "e4") == ""


@pytest.mark.parametrize("card_id", [LAVA, ICE])
def test_a_square_a_king_stands_on_is_not_covered(card_id: str) -> None:
    """A Pressa gives a king two moves, enough to reach a square that was announced."""
    state = chaos_match(R, OPEN)
    effect = Effect(card_id, 0, 0, 8, squares=squares("e1 e2 a5 b5"))
    state = replace(state, effects=(effect,))
    state, _ = R.turns.card(card_id).start(state, effect, Rng.from_seed(bytes(16), "test"))
    assert state.pos.lava | state.pos.ice == frozenset(squares("e2 a5 b5"))
    assert names(state.effects[0].squares) == {"e2", "a5", "b5"}


def test_ice_holds_what_it_forms_under_and_lets_go_at_the_end() -> None:
    state = play_card(R, chaos_match(R, OPEN, white=[ICE]), ICE, "a3 b4 c4 d5")
    state = play_moves(R, state, "a2a3 a7a6")
    assert state.pos.locked == frozenset(squares("a3"))
    assert not targets(state.pos, "a3")
    state = replace(state, effects=(replace(state.effects[0], until=state.turns + 2),))
    state = play_moves(R, state, "e1d1 a6a5")
    assert state.pos.ice == state.pos.locked == frozenset()
    assert targets(state.pos, "a3") == {"a4": "a4"}


def test_a_knock_out_on_the_ice_counts_as_a_capture() -> None:
    state = chaos_match(R, "4k3/8/8/n7/8/8/8/R3K3 w - - 0 1", white=[ICE])
    state = play_moves(R, play_card(R, state, ICE, "a4 b5 c6 h3"), "e1d1 e8d8")
    out = R.apply(state, Action("move", 0, square("a1"), square("a4")))
    ply = out.state.history[-1]
    assert ply.lands == square("a5") and ply.capture == "" and ply.knocked == "n"
    assert ("piece_captured", {"seat": 0, "piece": "n"}) in [(f.name, f.data) for f in out.facts]
    view = R.view(out.state, 1)
    assert view["captured"][0] == [{"piece": "n", "burned": False}]
    assert view["history"][-1]["knocked"] == "n" and view["material"] == [5, 0]
    assert out.state.pos.halfmove == 0


def test_a_held_piece_still_gives_check_and_can_be_taken() -> None:
    state = play_card(R, chaos_match(R, OPEN, white=[ICE]), ICE, "a4 b5 c6 h3")
    held = from_fen("3k4/8/8/8/R6r/8/8/4K3 w - - 0 1")
    state = play_moves(R, settle(R, replace(state, pos=held)), "e1e2 d8d7")
    assert state.pos.locked == {square("a4")}
    checked = replace(state.pos, board=from_fen("8/8/8/8/R2k4/8/8/4K3 b - - 0 1").board, turn=BLACK)
    checked = replace(checked, kings=find_kings(checked.board))
    assert in_check(checked)
    state = play_moves(R, state, "e2e3 h4a4")
    assert state.pos.locked == frozenset() and kind(state, "a4") == "r"


@pytest.mark.parametrize(
    "fen, held", [("k5r1/8/8/8/2R5/7p/7P/7K", ""), ("k5r1/8/8/8/2R5/7p/7P/N6K", "c4")]
)
def test_ice_never_holds_the_last_piece_that_can_move(fen: str, held: str) -> None:
    """The chaos never stalemates nor mates by itself: white's king has no square, and its rook on
    c4 is held only while the knight can still move."""
    state = settle(R, replace(chaos_match(R, OPEN), pos=from_fen(f"{fen} w - - 0 1")))
    ice = Effect(ICE, None, state.turns + 2, 20, squares=squares("c4 b5 d6 e6"))
    state = replace(state, pos=replace(state.pos, turn=BLACK), turns=1, effects=(ice,))
    state = play_moves(R, state, "a8b8")
    assert square("c4") in state.pos.ice and state.pos.locked == frozenset(squares(held))
    assert legal_moves(state.pos)


# ---------------------------------------------------------------------------------- Muralha
def test_walls_rise_at_once_beside_my_king_but_never_beside_the_other() -> None:
    state = chaos_match(R, OPEN, white=[WALL])
    options = names(need(state, WALL).options)
    assert {"d1", "e2", "f1", "a8", "h1"} <= options
    assert not options & {"d8", "e7", "f8", "d7", "f7"}
    state = play_card(R, state, WALL, "a3 e2")
    assert live(state) == [WALL] and state.pos.walls == frozenset(squares("a3 e2"))
    assert not targets(state.pos, "a2") and "e2" not in targets(state.pos, "e1")


def test_walls_may_be_played_with_lava_live_or_announced_but_not_with_my_own_up() -> None:
    state = play_card(R, chaos_match(R, OPEN, white=[LAVA, WALL, WALL]), LAVA, "a4 b4 c4 d4")
    assert "a4" not in names(need(state, WALL).options)  # nor on the squares announced
    state = play_card(R, state, WALL, "g4 h4")
    state = play_moves(R, state, "e1e2 e8d8")
    assert live(state) == [LAVA, WALL]
    assert R.turns.blocked(state, 0, 0) == "already_on"
    # the other side's own walls are another matter
    theirs = replace(chaos_match(R, OPEN_BLACK, black=[WALL]), effects=state.effects)
    assert R.turns.blocked(theirs, 1, 0) is None


def test_walls_that_leave_me_without_a_move_are_not_offered() -> None:
    state = chaos_match(R, "k7/8/8/8/8/2b5/2r5/K7 w - - 0 1", white=[WALL])
    asked = need(state, WALL)
    assert in_check(state.pos) and not refused(state, WALL, " ".join(names(asked.suggest)))
    assert refused(state, WALL, "b1 h1")  # the last square the king had


def test_checkmate_goes_on_when_a_wall_saves_and_ends_when_none_does() -> None:
    state = play_moves(R, chaos_match(R, BEFORE_MATE, white=[WALL]), "e8e1")
    assert state.phase is Phase.PLAYING and R.saving(state)
    assert not state.history[-1].mate
    assert square("f1") in need(state, WALL).suggest
    saved = play_card(R, state, WALL, "f1 a5")
    assert saved.phase is Phase.PLAYING and not in_check(saved.pos)
    without = play_moves(R, chaos_match(R, BEFORE_MATE), "e8e1")
    assert without.result is not None and without.result.reason == "checkmate"
    assert without.history[-1].mate
    smothered = chaos_match(R, "6k1/8/8/8/6n1/8/6PP/6RK b - - 0 1", white=[WALL])
    over = play_moves(R, smothered, "g4f2")
    assert over.result is not None and over.result.reason == "checkmate"


def test_a_double_check_mate_is_saved_by_one_wall_in_each_line() -> None:
    state = chaos_match(R, "k3r3/8/8/8/7b/3b4/3P4/3RK3 w - - 0 1", white=[WALL])
    assert R.saving(state)
    assert refused(state, WALL, "e5 a5") and refused(state, WALL, "f2 a5")
    state = play_card(R, state, WALL, "e5 f2")
    assert not in_check(state.pos) and legal_moves(state.pos)


def test_only_a_save_can_be_played_on_a_mate() -> None:
    start = chaos_match(R, BEFORE_MATE, white=[LAVA, WALL], draw_offers=True)
    state = play_moves(R, start, "e8e1")
    assert R.legal_actions(state, 0) == ("play_card", "resign")
    assert R.legal_actions(state, 1) == ("resign",)
    assert R.playable_indices(state, 0) == (1,)
    assert R.turns.blocked(state, 0, 0) == "only_a_save"
    for kind_, seat in (("offer_draw", 0), ("accept_draw", 0), ("offer_draw", 1)):
        with pytest.raises(EngineError):
            R.apply(state, Action(kind_, seat))
    with pytest.raises(EngineError):
        play_moves(R, state, "a2a3")
    assert refused(state, WALL, "a5 b5")  # two walls that save nothing
    gone = R.apply(state, Action("resign", 0)).state
    assert gone.result is not None and gone.result.winners == (1,)


def test_the_clock_still_runs_out_on_a_mate_that_could_be_saved() -> None:
    state = play_moves(R, chaos_match(R, BEFORE_MATE, white=[WALL]), "e8e1")
    over = R.apply(state, Action("flag", 0, elapsed_ms=600_000)).state
    assert over.result is not None and over.result.winners == (1,)


def test_a_falling_wall_brings_the_mate_back() -> None:
    state = play_moves(R, chaos_match(R, BEFORE_MATE, white=[WALL]), "e8e1")
    state = play_card(R, state, WALL, "f1 b5")
    state = play_moves(R, state, "a2a3 g8h8 a3a4 h8g8 a4a5")
    assert state.phase is Phase.PLAYING
    state = play_moves(R, state, "g8h8")
    assert state.result is not None and state.result.winners == (1,)
    assert state.result.reason == "checkmate" and state.history[-1].mate


def test_a_wall_waits_when_its_fall_would_expose_the_side_that_moved() -> None:
    fen = "3k4/8/8/8/8/8/P7/K3R3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[WALL]), WALL, "e4 h8")
    state = play_moves(R, state, "a2a3 d8e8 a3a4 e8e7 a4a5")
    waits = play_moves(R, state, "e7e8")
    assert live(waits) == [WALL] and not exposed(waits.pos)
    assert play_moves(R, waits, "a5a6 e8d8").pos.walls == frozenset()
    assert (
        play_moves(R, state, "e7d7").pos.walls == frozenset()
    )  # nothing to open: it falls in time


def test_stalemate_stays_a_draw_with_a_wall_in_hand() -> None:
    state = chaos_match(R, "k7/8/8/8/8/1q6/8/K7 b - - 0 1", white=[WALL])
    state = play_moves(R, state, "b3c2")
    assert state.result is not None and state.result.reason == "stalemate"


def test_walls_the_table_announced_rise_where_they_can() -> None:
    """A square taken in the meantime gets no wall, and the last move is never taken away."""
    state = chaos_match(R, "4k3/8/8/8/8/8/8/K6r w - - 0 1")
    rng = Rng.from_seed(bytes(16), "test")
    card = R.turns.card(WALL)
    drawn = Effect(WALL, None, 0, 6, squares=squares("a2 b2"))
    after, _ = card.start(replace(state, effects=(drawn,)), drawn, rng)
    assert len(after.pos.walls) == 1 and legal_moves(after.pos)
    taken = Effect(WALL, None, 0, 6, squares=squares("h1 d5"))
    after, _ = card.start(replace(state, effects=(taken,)), taken, rng)
    assert after.pos.walls == frozenset(squares("d5"))


# --------------------------------------------------------------------------------- Coroação
@pytest.mark.parametrize(
    ("fen", "mine", "reply", "early"),
    [
        ("4k3/p7/8/1P6/6p1/8/7P/4K3 w - - 0 1", "e1d1", "e8d8", "b5b6"),
        ("4k3/p7/8/1P6/6p1/8/7P/4K3 b - - 0 1", "e8d8", "e1d1", "g4g3"),
    ],
)
def test_the_player_of_coronation_promotes_first(
    fen: str, mine: str, reply: str, early: str
) -> None:
    state = play_card(R, chaos_match(R, fen, white=[CROWN], black=[CROWN]), CROWN)
    state = play_moves(R, state, f"{mine} {reply}")
    assert live(state) == [CROWN]
    state = play_moves(R, state, f"{early}q")
    assert kind(state, early[2:]) == "q"
    seat = state.colors.index(1 - state.pos.turn)
    assert state.plays == (CardPlay(CROWN, seat, 0),)


# --------------------------------------------------------------------------- Troca de papéis
def test_role_swap_takes_a_pair_of_different_kinds_and_both_go_back_together() -> None:
    fen = "r3k3/5b2/8/8/8/3p4/2p5/1N2K3 w - - 0 1"
    state = chaos_match(R, fen, white=[SWAP])
    asked = need(state, SWAP)
    assert {frozenset(names(s)) for s in asked.sets or ()} == {
        frozenset({"b1", "a8"}),
        frozenset({"b1", "f7"}),
    }
    assert names(asked.suggest) == {"b1", "a8"}  # the most to gain
    assert refused(state, SWAP, "a8 f7") and refused(state, SWAP, "b1")
    state = play_card(R, state, SWAP, "a8 b1")
    state = play_moves(R, state, "e1f1 e8f8")
    assert (kind(state, "b1"), kind(state, "a8")) == ("r", "n")
    state = play_moves(R, state, "b1b7 a8c7 b7c7 f7g8 f1f2")
    assert (kind(state, "c7"), live(state)) == ("r", [SWAP])
    state = play_moves(R, state, "g8h7")
    assert live(state) == [] and kind(state, "c7") == "n"  # the other was captured meanwhile


def test_a_piece_taken_or_burnt_while_it_is_changed_counts_as_what_it_was() -> None:
    fen = "r3k3/5b2/8/8/8/3p4/2p5/1N2K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[SWAP]), SWAP, "a8 b1")
    state = play_moves(R, state, "e1f1 e8f8 b1b7 a8c7")
    burning = replace(state, pos=replace(state.pos, lava=frozenset({square("b7")})))
    state = play_moves(R, state, "b7c7")
    assert state.history[-1].capture == "r"
    white = state.colors.index(WHITE)
    assert R.view(state, None)["captured"][white] == [{"piece": "r", "burned": False}]
    # the white knight, a rook for now, stays on the Lava until white's turn comes
    burning = play_moves(R, burning, "f1f2 f8g8")
    assert burning.burned == ((WHITE, "n"),)


def test_role_swap_does_nothing_when_one_of_the_pair_is_gone_and_waits_when_it_would_check() -> (
    None
):
    fen = "r3k3/8/8/8/8/8/N7/4K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[SWAP]), SWAP, "a2 a8")
    state = play_moves(R, state, "e1d1 a8a2")
    assert state.effects == () and kind(state, "a2") == "r"
    fen = "r3k3/8/8/8/8/4N3/8/7K w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[SWAP]), SWAP, "e3 a8")
    state = play_moves(R, state, "h1h2 e8e7")
    assert R.turns.announced(state) and kind(state, "e3") == "n"
    state = play_moves(R, state, "h2h1 e7d7")
    assert live(state) == [SWAP] and kind(state, "e3") == "r"


def test_no_other_card_takes_a_piece_of_a_swap() -> None:
    fen = "r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[SWAP]), SWAP, "b1 a8")
    assert len(marked(state)) == 2
    assert len(marked(play_moves(R, state, "e1f1 e8f8"))) == 2


# ------------------------------------------------------------------------------- the upgrades
def test_upgrades() -> None:
    for card_id in (LAVA, ICE):
        state = chaos_match(R, OPEN, white=[f"{card_id}+"])
        assert need(state, f"{card_id}+").count == 6
    state = play_card(R, chaos_match(R, OPEN, white=[f"{WALL}+"]), f"{WALL}+", "a3 b3 c3")
    assert state.pos.walls == frozenset(squares("a3 b3 c3"))
    state = play_card(R, chaos_match(R, OPEN, white=[f"{CROWN}+"]), f"{CROWN}+")
    assert play_moves(R, state, "e1d1 e8d8").pos.promo_rows == (3, 4)
    fen = "r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1"
    state = play_card(R, chaos_match(R, fen, white=[f"{SWAP}+"]), f"{SWAP}+", "b1 a8")
    assert R.turns.turns_left(state, state.effects[0]) == 5
    assert state.plays[0].upgraded and state.plays[0].card_id == SWAP
