"""The five board cards of chess: Lava, Gelo, Muralha, Coroação and Troca de papéis (wave 1 spec
§12.3), played by version 11's turn."""

from __future__ import annotations

from dataclasses import replace

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import BLACK, WHITE, kind_of, square, square_name
from app.engine.chess.cards.base import Need, marked
from app.engine.chess.movegen import exposed, in_check, legal_moves
from app.engine.chess.rules11 import ChessRules11
from app.engine.chess.state import Action, CardPlay, ChessState, Effect, Phase
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from tests.unit.engine.chess_helpers import card11, match11, move11, squares, targets

R = ChessRules11()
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
        card11(R, state, card_id, sqs)
    except EngineError as error:
        return error.code == "CARD_NOT_PLAYABLE"
    return False


# ------------------------------------------------------------------------------ Lava and Gelo
@pytest.mark.parametrize("card_id", [LAVA, ICE])
def test_lava_and_ice_take_4_empty_squares_anywhere_but_beside_a_king(card_id: str) -> None:
    state = match11(R, "8/4k3/8/8/3p4/8/4K3/8 w - - 0 1", white=[card_id])
    asked = need(state, card_id)
    options = names(asked.options)
    assert asked.count == 4 and asked.sets is None and asked.allows(asked.suggest)
    assert {"a8", "h1", "a1", "h8"} <= options
    assert not options & {"d1", "e1", "f1", "d2", "f2", "d3", "e3", "f3", "d8", "e6", "f7"}
    assert "d4" not in options
    # all four on the other side's half
    state = card11(R, state, card_id, "a8 b8 g8 h8")
    assert refused(match11(R, OPEN, white=[card_id]), card_id, "a4 b4 c4")
    assert names(state.effects[0].squares) == {"a8", "b8", "g8", "h8"}


def test_lava_burns_at_the_start_of_the_owners_next_turn_for_both_colours() -> None:
    fen = "4k3/p7/2n5/8/8/2N5/7P/4K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = move11(R, state, "e1f1 e8f8")
    assert live(state) == [LAVA]
    state = move11(R, state, "c3d5")
    assert kind(state, "d5") == "n"  # it may stop there, capture and give check
    state = move11(R, state, "c6d4")
    assert (kind(state, "d5"), kind(state, "d4")) == ("", "n")  # white's turn began
    state = move11(R, state, "f1g1")
    assert kind(state, "d4") == ""  # and now black's
    assert state.burned == ((WHITE, "n"), (BLACK, "n"))


def test_lava_that_ends_at_the_turn_does_not_burn() -> None:
    fen = "4k3/p7/8/8/8/2N5/7P/4K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = move11(R, state, "e1f1 e8f8 f1g1 f8g8 g1h1 g8h8 h1g1 h8g8")
    assert R.turns.turns_left(state, state.effects[0]) == 1
    state = move11(R, state, "c3d5 g8f8")
    assert state.effects == () and state.pos.lava == frozenset()
    assert kind(state, "d5") == "n"


def test_lava_that_opens_now_burns_only_from_the_next_turn() -> None:
    fen = "4k3/p7/8/8/8/2N5/7P/4K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[LAVA]), LAVA, "a2 b8 d4 d5")
    state = move11(R, state, "c3d5 e8f8")
    assert live(state) == [LAVA] and kind(state, "d5") == "n"  # it may still leave
    assert kind(move11(R, state, "d5b4 f8g8"), "b4") == "n"
    assert kind(move11(R, state, "e1f1 f8g8"), "d5") == ""


def test_a_burn_that_would_open_a_check_on_the_side_that_moved_waits() -> None:
    fen = "4k2p/8/8/8/4N3/8/8/K3R3 b - - 0 1"
    state = match11(R, fen)
    lava = Effect(LAVA, 0, 0, 7, squares=squares("e4"))
    state = replace(state, effects=(lava,), pos=replace(state.pos, lava=frozenset(lava.squares)))
    state = move11(R, state, "h8h7")
    assert kind(state, "e4") == "n"
    state = move11(R, state, "a1b1 e8d8")
    assert kind(state, "e4") == ""


@pytest.mark.parametrize("card_id", [LAVA, ICE])
def test_a_square_a_king_stands_on_is_not_covered(card_id: str) -> None:
    """A Pressa gives a king two moves, enough to reach a square that was announced."""
    state = match11(R, OPEN)
    effect = Effect(card_id, 0, 0, 8, squares=squares("e1 e2 a5 b5"))
    state = replace(state, effects=(effect,))
    state, _ = R.turns.card(card_id).start(state, effect, Rng.from_seed(bytes(16), "test"))
    assert state.pos.lava | state.pos.ice == frozenset(squares("e2 a5 b5"))
    assert names(state.effects[0].squares) == {"e2", "a5", "b5"}


def test_ice_holds_what_it_forms_under_and_lets_go_at_the_end() -> None:
    state = card11(R, match11(R, OPEN, white=[ICE]), ICE, "a3 b4 c4 d5")
    state = move11(R, state, "a2a3 a7a6")
    assert state.pos.locked == frozenset(squares("a3"))
    assert not targets(state.pos, "a3")
    state = replace(state, effects=(replace(state.effects[0], until=state.turns + 2),))
    state = move11(R, state, "e1d1 a6a5")
    assert state.pos.ice == state.pos.locked == frozenset()
    assert targets(state.pos, "a3") == {"a4": "a4"}


# ---------------------------------------------------------------------------------- Muralha
def test_walls_rise_at_once_beside_my_king_but_never_beside_the_other() -> None:
    state = match11(R, OPEN, white=[WALL])
    options = names(need(state, WALL).options)
    assert {"d1", "e2", "f1", "a8", "h1"} <= options
    assert not options & {"d8", "e7", "f8", "d7", "f7"}
    state = card11(R, state, WALL, "a3 e2")
    assert live(state) == [WALL] and state.pos.walls == frozenset(squares("a3 e2"))
    assert not targets(state.pos, "a2") and "e2" not in targets(state.pos, "e1")


def test_walls_may_be_played_with_lava_live_or_announced_but_not_with_my_own_up() -> None:
    state = card11(R, match11(R, OPEN, white=[LAVA, WALL, WALL]), LAVA, "a4 b4 c4 d4")
    assert "a4" not in names(need(state, WALL).options)  # nor on the squares announced
    state = card11(R, state, WALL, "g4 h4")
    state = move11(R, state, "e1e2 e8d8")
    assert live(state) == [LAVA, WALL]
    assert R.turns.blocked(state, 0, 0) == "already_on"
    # the other side's own walls are another matter
    theirs = replace(match11(R, OPEN_BLACK, black=[WALL]), effects=state.effects)
    assert R.turns.blocked(theirs, 1, 0) is None


def test_walls_that_leave_me_without_a_move_are_not_offered() -> None:
    state = match11(R, "k7/8/8/8/8/2b5/2r5/K7 w - - 0 1", white=[WALL])
    asked = need(state, WALL)
    assert in_check(state.pos) and not refused(state, WALL, " ".join(names(asked.suggest)))
    assert refused(state, WALL, "b1 h1")  # the last square the king had


def test_checkmate_goes_on_when_a_wall_saves_and_ends_when_none_does() -> None:
    state = move11(R, match11(R, BEFORE_MATE, white=[WALL]), "e8e1")
    assert state.phase is Phase.PLAYING and R.saving(state)
    assert not state.history[-1].mate
    assert square("f1") in need(state, WALL).suggest
    saved = card11(R, state, WALL, "f1 a5")
    assert saved.phase is Phase.PLAYING and not in_check(saved.pos)
    without = move11(R, match11(R, BEFORE_MATE), "e8e1")
    assert without.result is not None and without.result.reason == "checkmate"
    assert without.history[-1].mate
    smothered = match11(R, "6k1/8/8/8/6n1/8/6PP/6RK b - - 0 1", white=[WALL])
    over = move11(R, smothered, "g4f2")
    assert over.result is not None and over.result.reason == "checkmate"


def test_a_double_check_mate_is_saved_by_one_wall_in_each_line() -> None:
    state = match11(R, "k3r3/8/8/8/7b/3b4/3P4/3RK3 w - - 0 1", white=[WALL])
    assert R.saving(state)
    assert refused(state, WALL, "e5 a5") and refused(state, WALL, "f2 a5")
    state = card11(R, state, WALL, "e5 f2")
    assert not in_check(state.pos) and legal_moves(state.pos)


def test_only_a_save_can_be_played_on_a_mate() -> None:
    start = match11(R, BEFORE_MATE, white=[LAVA, WALL], draw_offers=True)
    state = move11(R, start, "e8e1")
    assert R.legal_actions(state, 0) == ("play_card", "resign")
    assert R.legal_actions(state, 1) == ("resign",)
    assert R.playable_indices(state, 0) == (1,)
    assert R.turns.blocked(state, 0, 0) == "only_a_save"
    for kind_, seat in (("offer_draw", 0), ("accept_draw", 0), ("offer_draw", 1)):
        with pytest.raises(EngineError):
            R.apply(state, Action(kind_, seat))
    with pytest.raises(EngineError):
        move11(R, state, "a2a3")
    assert refused(state, WALL, "a5 b5")  # two walls that save nothing
    gone = R.apply(state, Action("resign", 0)).state
    assert gone.result is not None and gone.result.winners == (1,)


def test_the_clock_still_runs_out_on_a_mate_that_could_be_saved() -> None:
    state = move11(R, match11(R, BEFORE_MATE, white=[WALL]), "e8e1")
    over = R.apply(state, Action("flag", 0, elapsed_ms=600_000)).state
    assert over.result is not None and over.result.winners == (1,)


def test_a_falling_wall_brings_the_mate_back() -> None:
    state = move11(R, match11(R, BEFORE_MATE, white=[WALL]), "e8e1")
    state = card11(R, state, WALL, "f1 b5")
    state = move11(R, state, "a2a3 g8h8 a3a4 h8g8 a4a5")
    assert state.phase is Phase.PLAYING
    state = move11(R, state, "g8h8")
    assert state.result is not None and state.result.winners == (1,)
    assert state.result.reason == "checkmate" and state.history[-1].mate


def test_a_wall_waits_when_its_fall_would_expose_the_side_that_moved() -> None:
    fen = "3k4/8/8/8/8/8/P7/K3R3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[WALL]), WALL, "e4 h8")
    state = move11(R, state, "a2a3 d8e8 a3a4 e8e7 a4a5")
    waits = move11(R, state, "e7e8")
    assert live(waits) == [WALL] and not exposed(waits.pos)
    assert move11(R, waits, "a5a6 e8d8").pos.walls == frozenset()
    assert move11(R, state, "e7d7").pos.walls == frozenset()  # nothing to open: it falls in time


def test_stalemate_stays_a_draw_with_a_wall_in_hand() -> None:
    state = match11(R, "k7/8/8/8/8/1q6/8/K7 b - - 0 1", white=[WALL])
    state = move11(R, state, "b3c2")
    assert state.result is not None and state.result.reason == "stalemate"


def test_walls_the_table_announced_rise_where_they_can() -> None:
    """A square taken in the meantime gets no wall, and the last move is never taken away."""
    state = match11(R, "4k3/8/8/8/8/8/8/K6r w - - 0 1")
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
    state = card11(R, match11(R, fen, white=[CROWN], black=[CROWN]), CROWN)
    state = move11(R, state, f"{mine} {reply}")
    assert live(state) == [CROWN]
    state = move11(R, state, f"{early}q")
    assert kind(state, early[2:]) == "q"
    seat = state.colors.index(1 - state.pos.turn)
    assert state.plays == (CardPlay(CROWN, seat, 0),)


# --------------------------------------------------------------------------- Troca de papéis
def test_role_swap_takes_a_pair_of_different_kinds_and_both_go_back_together() -> None:
    fen = "r3k3/5b2/8/8/8/3p4/2p5/1N2K3 w - - 0 1"
    state = match11(R, fen, white=[SWAP])
    asked = need(state, SWAP)
    assert {frozenset(names(s)) for s in asked.sets or ()} == {
        frozenset({"b1", "a8"}),
        frozenset({"b1", "f7"}),
    }
    assert names(asked.suggest) == {"b1", "a8"}  # the most to gain
    assert refused(state, SWAP, "a8 f7") and refused(state, SWAP, "b1")
    state = card11(R, state, SWAP, "a8 b1")
    state = move11(R, state, "e1f1 e8f8")
    assert (kind(state, "b1"), kind(state, "a8")) == ("r", "n")
    state = move11(R, state, "b1b7 a8c7 b7c7 f7g8 f1f2")
    assert (kind(state, "c7"), live(state)) == ("r", [SWAP])
    state = move11(R, state, "g8h7")
    assert live(state) == [] and kind(state, "c7") == "n"  # the other was captured meanwhile


def test_role_swap_does_nothing_when_one_of_the_pair_is_gone_and_waits_when_it_would_check() -> (
    None
):
    fen = "r3k3/8/8/8/8/8/N7/4K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[SWAP]), SWAP, "a2 a8")
    state = move11(R, state, "e1d1 a8a2")
    assert state.effects == () and kind(state, "a2") == "r"
    fen = "r3k3/8/8/8/8/4N3/8/7K w - - 0 1"
    state = card11(R, match11(R, fen, white=[SWAP]), SWAP, "e3 a8")
    state = move11(R, state, "h1h2 e8e7")
    assert R.turns.announced(state) and kind(state, "e3") == "n"
    state = move11(R, state, "h2h1 e7d7")
    assert live(state) == [SWAP] and kind(state, "e3") == "r"


def test_no_other_card_takes_a_piece_of_a_swap() -> None:
    fen = "r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[SWAP]), SWAP, "b1 a8")
    assert len(marked(state)) == 2
    assert len(marked(move11(R, state, "e1f1 e8f8"))) == 2


# ------------------------------------------------------------------------------- the upgrades
def test_upgrades() -> None:
    for card_id in (LAVA, ICE):
        state = match11(R, OPEN, white=[f"{card_id}+"])
        assert need(state, f"{card_id}+").count == 6
    state = card11(R, match11(R, OPEN, white=[f"{WALL}+"]), f"{WALL}+", "a3 b3 c3")
    assert state.pos.walls == frozenset(squares("a3 b3 c3"))
    state = card11(R, match11(R, OPEN, white=[f"{CROWN}+"]), f"{CROWN}+")
    assert move11(R, state, "e1d1 e8d8").pos.promo_rows == (3, 4)
    fen = "r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1"
    state = card11(R, match11(R, fen, white=[f"{SWAP}+"]), f"{SWAP}+", "b1 a8")
    assert R.turns.turns_left(state, state.effects[0]) == 5
    assert state.plays[0].upgraded and state.plays[0].card_id == SWAP


# ------------------------------------------------------------------------ whole matches at random
def step(state: ChessState, rng: Rng) -> tuple[ChessState, set[str]]:
    seat = R.seat_to_move(state)
    ready = R.playable_indices(state, seat)
    if ready and (R.saving(state) or rng.randbelow(3) == 0):
        index = ready[rng.randbelow(len(ready))]
        asked = R.turns.needs(state, seat)[index]
        if asked.sets is not None:
            picked = asked.sets[rng.randbelow(len(asked.sets))]
        else:
            left = list(asked.options)
            picked = tuple(left.pop(rng.randbelow(len(left))) for _ in range(asked.count))
        done = R.apply(state, Action("play_card", seat, index=index, squares=picked))
    else:
        moves = legal_moves(state.pos)
        captures = [m for m in moves if state.pos.board[m.to]]
        move = (captures or moves)[rng.randbelow(len(captures or moves))]
        done = R.apply(state, Action("move", seat, move.frm, move.to, move.promotion))
    return done.state, {fact.name for fact in done.facts}


@settings(max_examples=30, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_random_matches_keep_the_golden_rule(seed: bytes) -> None:
    """Never a king left in check by the side that moved, never a piece in a wall, never a side
    with nothing to do; and only a move, a burn or a falling wall gives check."""
    rng = Rng.from_seed(seed, "test")
    state = match11(R, seed=seed)
    for _ in range(160):
        if state.phase is not Phase.PLAYING:
            break
        checked = in_check(state.pos)
        state, facts = step(state, rng)
        pos = state.pos
        assert not exposed(pos)
        assert all(k >= 0 for k in pos.kings)
        assert not any(pos.board[sq] for sq in pos.walls)
        assert not set(pos.kings) & pos.walls
        if state.phase is Phase.PLAYING:
            assert legal_moves(pos) or R.saving(state)
        if in_check(pos) and not checked and "card_played" in facts:
            raise AssertionError("a card gave check by itself")
        held = {sq for e in R.turns.live(state) if e.card_id == WALL for sq in e.squares}
        assert pos.walls == held
