"""The five personal cards of chess: Escudo, Pressa, Mutação, Metamorfose and Névoa (wave 1 spec
§12.3). Each acts in the move it is played in, the same for both colours."""

from __future__ import annotations

from dataclasses import replace

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import BLACK, WHITE, color_of, kind_of, square, uid_of
from app.engine.chess.cards.base import marked, square_of
from app.engine.chess.movegen import exposed, in_check, legal_moves, make
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, Effect, Offer, Phase
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from tests.unit.engine.chess_helpers import (
    chaos_match,
    mirrored,
    play_card,
    play_moves,
    settle,
    squares,
    targets,
)

R = ChessRules()
SHIELD, HASTE, MUTATION = "chess.shield", "chess.haste", "chess.mutation"
CHANGE, FOG, LAVA, WALL = "chess.metamorphosis", "chess.fog", "chess.lava", "chess.wall"
SIDES = [WHITE, BLACK]


class Side:
    """The same scene for either colour: written for white, turned upside down for black."""

    def __init__(self, color: int, fen: str, mine: list[str], theirs: list[str] | None = None):
        self.color = color
        hands = (mine, theirs or [])
        white, black = hands if color == WHITE else hands[::-1]
        self.state = chaos_match(
            R, fen if color == WHITE else mirrored(fen), white=white, black=black
        )

    def name(self, names: str) -> str:
        if self.color == WHITE:
            return names
        return " ".join(
            "".join(c if c.isalpha() else str(9 - int(c)) for c in n) for n in names.split()
        )

    def card(self, card_id: str, names: str = "") -> Side:
        self.state = play_card(R, self.state, card_id, self.name(names))
        return self

    def move(self, moves: str) -> Side:
        self.state = play_moves(R, self.state, self.name(moves))
        return self

    def act(self, kind: str, index: int = 0) -> Side:
        action = Action(kind, R.seat_to_move(self.state), index=index)  # type: ignore[arg-type]
        self.state = R.apply(self.state, action).state
        return self

    def kind(self, name: str) -> str:
        p = self.state.pos.board[square(self.name(name))]
        return kind_of(p) if p else ""

    def targets(self, name: str) -> set[str]:
        return {self.name(to[:2]) + to[2:] for to in targets(self.state.pos, self.name(name))}

    @property
    def my_turn(self) -> bool:
        return self.state.pos.turn == self.color

    @property
    def shielded(self) -> bool:
        return bool(self.state.pos.shielded)


def refused(side: Side, kind: str, index: int = 0) -> bool:
    try:
        side.act(kind, index)
    except EngineError as error:
        return error.code == "ILLEGAL_ACTION"
    return False


# ------------------------------------------------------------------------------------ Escudo
@pytest.mark.parametrize("color", SIDES)
def test_shield_covers_this_move_for_2_replies_and_travels(color: int) -> None:
    side = Side(color, "4k3/p6p/8/3p4/8/8/P2R3P/4K3 w - - 0 1", [SHIELD]).card(SHIELD)
    side.move("d2d4")
    assert side.shielded
    side.move("a7a6").move("d4c4")  # the shield goes with its piece
    assert "c4" not in side.targets("d5")  # the 2nd reply
    side.move("a6a5")
    assert not side.shielded and side.state.effects == ()
    assert "c4" in Side(color, "4k3/p6p/8/3p4/2R5/8/P6P/4K3 b - - 0 1", []).targets("d5")


@pytest.mark.parametrize("color", SIDES)
def test_a_shield_breaks_when_its_piece_checks(color: int) -> None:
    fen = "4k3/p6p/8/8/8/8/P2R3P/4K3 w - - 0 1"
    side = Side(color, fen, [SHIELD]).card(SHIELD).move("d2e2")
    assert in_check(side.state.pos)
    assert not side.shielded and side.state.effects == ()
    later = Side(color, fen, [SHIELD]).card(SHIELD).move("d2d5 a7a6 d5e5")
    assert not later.shielded and later.state.effects == ()


def test_no_mate_is_ever_given_by_a_shielded_piece() -> None:
    scholar = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 0 3"
    state = play_card(R, chaos_match(R, scholar, white=[SHIELD]), SHIELD)
    state = play_moves(R, state, "h5f7")
    assert state.phase is Phase.PLAYING and "f7" in targets(state.pos, "e8")


def test_a_shield_breaks_when_a_wall_falls_and_its_piece_checks() -> None:
    """What the turn uncovers is a check too: the shield never makes it unanswerable."""
    fen = "6k1/5ppp/8/8/8/8/P7/K3R3 w - - 0 1"
    state = chaos_match(R, fen, white=[SHIELD])
    walls = Effect(WALL, 1, 0, 1, squares=squares("e8 h1"))
    pos = replace(state.pos, walls=frozenset(walls.squares))
    state = settle(R, replace(state, pos=pos, effects=(walls,)))
    state = play_moves(R, play_card(R, state, SHIELD), "e1e7")
    assert state.pos.walls == frozenset() and state.pos.shielded
    behind = settle(R, replace(chaos_match(R, "4k3/8/8/8/8/8/P7/K2R4 w - - 0 1", white=[SHIELD])))
    walls = Effect(WALL, 1, 0, 1, squares=squares("e4 h1"))
    behind = replace(behind, pos=replace(behind.pos, walls=frozenset(walls.squares)))
    behind = play_moves(R, play_card(R, replace(behind, effects=(walls,)), SHIELD), "d1e1")
    assert in_check(behind.pos) and not behind.pos.shielded


@pytest.mark.parametrize("color", SIDES)
def test_lava_takes_a_shielded_piece_and_the_card_with_it(color: int) -> None:
    side = Side(color, "4k3/p6p/8/8/8/8/P2R3P/4K3 w - - 0 1", [SHIELD])
    lava = Effect(LAVA, 1, 0, 9, squares=squares(side.name("d4")))
    pos = replace(side.state.pos, lava=frozenset(lava.squares))
    side.state = replace(side.state, pos=pos, effects=(lava,))
    side.card(SHIELD).move("d2d4 a7a6")
    assert side.kind("d4") == "" and not side.shielded
    assert [e.card_id for e in side.state.effects] == [LAVA]


# ------------------------------------------------------------------------------------ Pressa
QUICK = "4k3/p6p/8/3p4/8/2N5/P6P/4K3 w - - 0 1"


@pytest.mark.parametrize("color", SIDES)
def test_haste_gives_a_second_optional_move_that_neither_takes_nor_checks(color: int) -> None:
    side = Side(color, QUICK, [HASTE]).card(HASTE).move("a2a3")
    assert side.my_turn and side.state.pos.second
    knight = side.targets("c3")
    assert "d5" not in knight and {"e4", "b5"} <= knight  # the pawn on d5 is not taken
    side.move("c3e4")
    assert not side.my_turn and not side.state.pos.second
    assert side.state.turns == 1 and side.state.effects == ()
    assert side.state.pos.fullmove == (1 if color == WHITE else 2)
    # nor a check: from b5 the knight would reach c7 and d6
    checking = Side(color, QUICK, [HASTE]).card(HASTE).move("c3b5")
    assert not {"c7", "d6"} & checking.targets("b5")


@pytest.mark.parametrize("color", SIDES)
def test_haste_ends_when_the_first_move_checks(color: int) -> None:
    side = Side(color, "4k3/p6p/8/1N6/8/8/P6P/4K3 w - - 0 1", [HASTE]).card(HASTE).move("b5c7")
    assert not side.my_turn and side.state.effects == ()


@pytest.mark.parametrize("color", SIDES)
def test_end_turn_runs_the_turn_of_the_other_side(color: int) -> None:
    side = Side(color, "4k3/p6p/8/3n4/8/2N5/P6P/4K3 w - - 0 1", [HASTE])
    lava = Effect(LAVA, 1, 0, 9, squares=squares(side.name("d5")))
    pos = replace(side.state.pos, lava=frozenset(lava.squares))
    side.state = replace(side.state, pos=pos, effects=(lava,))
    side.card(HASTE).move("a2a4")
    assert R.legal_actions(side.state, R.seat_to_move(side.state))[:2] == ("move", "end_turn")
    side.act("end_turn")
    assert not side.my_turn and side.state.turns == 1
    assert side.kind("d5") == ""  # the other side's turn began: its knight burned
    assert len(side.state.history) == 1 and side.state.pos.second == 0


@pytest.mark.parametrize("color", SIDES)
def test_a_pawn_that_ran_two_squares_may_be_taken_in_passing_after_end_turn(color: int) -> None:
    fen = "4k3/8/8/8/1p6/8/P6P/4K3 w - - 0 1"
    side = Side(color, fen, [HASTE]).card(HASTE).move("a2a4").act("end_turn")
    assert "a3" in side.targets("b4")
    moved_on = Side(color, fen, [HASTE]).card(HASTE).move("a2a4 h2h3")
    assert "a3" not in moved_on.targets("b4")


def test_end_turn_is_only_for_the_second_move_and_no_card_goes_between_the_two() -> None:
    side = Side(WHITE, QUICK, [HASTE, FOG])
    assert refused(side, "end_turn")
    side.card(HASTE)
    assert refused(side, "end_turn")  # the first move is not optional
    side.move("a2a3")
    assert R.turns.blocked(side.state, 0, 0) == "second_move"
    assert R.playable_indices(side.state, 0) == ()
    assert "play_card" not in R.legal_actions(side.state, 0)


def test_haste_passes_the_turn_when_no_second_move_is_left() -> None:
    """The pawn is blocked again, and every step of the king is attacked."""
    side = Side(WHITE, "1r6/8/p7/8/P7/8/6r1/K6k w - - 0 1", [HASTE]).card(HASTE).move("a4a5")
    assert not side.my_turn and side.state.effects == () and len(side.state.history) == 1


def test_the_clock_runs_through_both_moves() -> None:
    state = chaos_match(R, QUICK, white=[HASTE], clock_ms=60_000, increment_ms=0)
    state = play_card(R, state, HASTE)
    first = Action("move", 0, square("a2"), square("a3"), elapsed_ms=10_000)
    state = R.apply(state, first).state
    late = R.apply(state, Action("end_turn", 0, elapsed_ms=50_001)).state
    assert late.result is not None and late.result.reason == "time"
    state = R.apply(state, Action("end_turn", 0, elapsed_ms=5_000)).state
    assert state.clocks == (45_000, 60_000)


def test_a_takeback_between_the_two_moves_gives_the_card_back() -> None:
    state = chaos_match(R, QUICK, white=[HASTE], takeback_seats=(0,))
    state = play_moves(R, play_card(R, state, HASTE), "a2a3")
    back = R.apply(state, Action("takeback", 0)).state
    assert back.hands[0] == (HASTE,) and back.pos.second == 0 and back.history == ()


# ----------------------------------------------------------------------------------- Mutação
@pytest.mark.parametrize("color", SIDES)
def test_mutation_waits_for_the_next_promotion_and_may_be_declined(color: int) -> None:
    fen = "4k3/1P5p/8/8/8/8/1P5P/4K3 w - - 0 1"
    side = Side(color, fen, [MUTATION]).card(MUTATION).move("h2h3 h7h6 h3h4 h6h5 b2b3 e8f7")
    assert [e.card_id for e in side.state.effects] == [MUTATION]  # no turn ends it
    amazon = Side(color, fen, [MUTATION]).card(MUTATION).move("b7b8z")
    assert amazon.kind("b8") == "z" and amazon.state.effects == ()
    side.move("b7b8q")
    assert side.kind("b8") == "q" and side.state.effects == ()
    assert "b8z" not in Side(color, fen, []).targets("b7")


def test_a_second_mutation_is_blocked_while_one_waits() -> None:
    side = Side(WHITE, "4k3/7p/8/8/8/8/1P5P/4K3 w - - 0 1", [MUTATION]).card(MUTATION)
    side.move("h2h3 h7h6")
    side.state = replace(side.state, hands=((MUTATION,), (MUTATION,)))
    assert R.turns.blocked(side.state, 0, 0) == "already_on"
    side.move("h3h4")
    assert R.turns.blocked(side.state, 1, 0) is None  # each side has its own


def test_an_amazon_moves_as_a_queen_and_a_knight() -> None:
    side = Side(WHITE, "7k/1P5p/8/8/8/8/7P/4K3 w - - 0 1", [MUTATION]).card(MUTATION)
    side.move("b7b8z")
    assert in_check(side.state.pos)


# ------------------------------------------------------------------------------- Metamorfose
CAMP = "r3k2r/pp4pp/8/8/8/2N2B2/PP4PP/R3K2R w - - 0 1"


@pytest.mark.parametrize("color", SIDES)
def test_metamorphosis_offers_3_at_once_and_the_new_piece_may_take_and_check_now(
    color: int,
) -> None:
    side = Side(color, CAMP, [CHANGE]).card(CHANGE)
    offers = R.turns.offers(side.state)
    assert len(offers) == 3 and len({o.square for o in offers}) == 3
    seat = R.seat_to_move(side.state)
    assert R.legal_actions(side.state, seat) == ("choose", "resign")
    assert R.legal_moves(side.state, seat) == [] == R.view(side.state, seat)["you"]["moves"]
    with pytest.raises(EngineError):
        side.move("a2a3")  # first the choice
    assert refused(side, "choose", 3) and refused(side, "choose", -1)
    knight = Offer(square(side.name("c3")), "b", 0)
    effect = replace(side.state.effects[0], offers=(knight,))
    side.state = replace(side.state, effects=(effect,))
    side.act("choose", 0)
    assert side.kind("c3") == "b" and side.state.effects == ()  # for good
    assert "g7" in side.targets("c3") and side.my_turn
    side.move("c3g7")
    assert not side.my_turn


@pytest.mark.parametrize("color", SIDES)
def test_a_changed_piece_goes_back_after_its_turns_and_a_captured_one_never_does(
    color: int,
) -> None:
    def changed() -> Side:
        side = Side(color, CAMP, [CHANGE]).card(CHANGE)
        rook = Offer(square(side.name("a1")), "c", 3)
        effect = replace(side.state.effects[0], offers=(rook,))
        side.state = replace(side.state, effects=(effect,))
        return side.act("choose", 0)

    side = changed()
    assert side.kind("a1") == "c"
    side.move("a1b3 h7h6 b3b4 h6h5 h2h3")
    assert side.kind("b4") == "c"  # three moves as a Chanceler: this one and two more
    side.move("h5h4")
    assert side.kind("b4") == "r" and side.state.effects == ()
    taken = changed().move("a1c2 e8e7 c2d4 h8d8 b2b3 d8d4")
    assert taken.state.effects == () and taken.kind("d4") == "r"


@pytest.mark.parametrize("color", SIDES)
def test_a_changed_pawn_that_would_go_back_on_the_last_rank_becomes_a_queen(color: int) -> None:
    fen = "7k/4P2p/8/8/8/8/7P/K7 w - - 0 1"
    side = Side(color, fen, [CHANGE]).card(CHANGE)
    pawn = Offer(square(side.name("e7")), "b", 3)
    effect = replace(side.state.effects[0], offers=(pawn,))
    side.state = replace(side.state, effects=(effect,))
    side.act("choose", 0).move("e7d8 h8g7 h2h3 g7f7 h3h4 f7e6")
    assert side.kind("d8") == "q" and side.state.effects == ()


@settings(max_examples=60, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), plies=st.integers(0, 40))
def test_an_offer_never_checks_by_itself_and_never_takes_a_changed_piece(
    seed: bytes, plies: int
) -> None:
    rng = Rng.from_seed(seed, "test")
    state = chaos_match(R, seed=seed)
    pos = state.pos
    for _ in range(plies):
        moves = legal_moves(pos)
        if not moves:
            return
        pos = make(pos, moves[rng.randbelow(len(moves))])
    seat = state.colors.index(pos.turn)
    held = next(p for p in pos.board if p and kind_of(p) != "k" and color_of(p) == pos.turn)
    other = Effect("chess.role_swap", seat, 0, 6, uids=(uid_of(held),), data=(1,))
    hands = ((CHANGE,), ()) if seat == 0 else ((), (CHANGE,))
    state = settle(R, replace(state, pos=pos, hands=hands, effects=(other,)))
    if not legal_moves(pos) or R.turns.blocked(state, seat, 0) == "no_choice":
        return
    state = play_card(R, state, CHANGE)
    offers = R.turns.offers(state)
    assert offers
    for i, offer in enumerate(offers):
        assert pos.board[offer.square] != held
        after = R.apply(state, Action("choose", seat, index=i)).state
        assert not exposed(after.pos) and (in_check(pos) or not in_check(after.pos))


def test_no_offer_takes_the_last_move_away() -> None:
    """In check, only the knight can step in on f1: as a bishop it could not, and the player would
    be left with nothing to do."""
    fen = "6k1/8/8/8/8/4N3/5PPP/4r1K1 w - - 0 1"
    offered: set[tuple[int, str]] = set()
    for n in range(40):
        state = chaos_match(R, fen, white=[CHANGE], seed=bytes([n]) * 16)
        state = play_card(R, state, CHANGE)
        for i, offer in enumerate(R.turns.offers(state)):
            offered.add((offer.square, offer.to))
            assert legal_moves(R.apply(state, Action("choose", 0, index=i)).state.pos)
    knight = square("e3")
    assert (knight, "a") in offered and (knight, "b") not in offered


def test_no_change_left_no_card() -> None:
    side = Side(WHITE, "4k3/8/8/8/8/8/8/Q3K3 w - - 0 1", [CHANGE])
    assert R.turns.blocked(side.state, 0, 0) == "no_choice"


# ------------------------------------------------------------------------------------- Névoa
@pytest.mark.parametrize("color", SIDES)
def test_fog_hides_my_half_and_this_move_during_one_reply(color: int) -> None:
    side = Side(color, QUICK, [FOG])
    before = side.state.pos.board
    side.card(FOG)
    (veil,) = side.state.veils
    assert veil.seat == side.state.colors.index(1 - color)
    assert (veil.since, veil.board) == (0, before)  # this move is hidden already
    side.move("c3b5")
    assert side.state.veils == (veil,)  # the other side answers blind
    side.move("a7a6")
    assert side.state.veils == ()


def test_both_sides_may_have_their_fog() -> None:
    side = Side(WHITE, QUICK, [FOG], [FOG]).card(FOG).move("a2a3").card(FOG)
    assert [(v.seat, v.since) for v in side.state.veils] == [(1, 0), (0, 1)]
    side.move("a7a6")
    assert [v.seat for v in side.state.veils] == [0]


# ------------------------------------------------------------------------------ all together
@pytest.mark.parametrize("color", SIDES)
def test_two_cards_in_one_turn_both_act(color: int) -> None:
    side = Side(color, QUICK, [SHIELD, HASTE]).card(SHIELD).card(HASTE).move("c3e4")
    assert side.my_turn and side.shielded  # the first move's piece
    side.move("a2a3")
    assert not side.my_turn and "e4" not in side.targets("d5")
    (mark,) = side.state.pos.shielded
    assert mark == square(side.name("e4"))


def test_upgrades() -> None:
    side = Side(WHITE, "4k3/p6p/8/8/8/8/P2R3P/4K3 w - - 0 1", [f"{SHIELD}+"]).card(f"{SHIELD}+")
    side.move("d2d4 a7a6 a2a3 a6a5")
    assert side.shielded
    side.move("a3a4 h7h6")
    assert not side.shielded  # three replies
    side = Side(WHITE, QUICK, [f"{HASTE}+"]).card(f"{HASTE}+").move("a2a3")
    assert "d5" in side.targets("c3")  # the second move may take
    side = Side(WHITE, "4k3/7p/1P6/8/8/8/7P/4K3 w - - 0 1", [f"{MUTATION}+"]).card(f"{MUTATION}+")
    assert "b7z" in side.targets("b6")
    side = Side(BLACK, "4k3/7p/1P6/8/8/8/7P/4K3 w - - 0 1", [f"{MUTATION}+"]).card(f"{MUTATION}+")
    assert "b7z" in side.targets("b6")
    side.move("b6b7z")
    assert side.state.pos.early == (0, 7)
    side = Side(WHITE, CAMP, [f"{CHANGE}+"]).card(f"{CHANGE}+")
    assert len(R.turns.offers(side.state)) == 4
    side = Side(WHITE, QUICK, [f"{FOG}+"]).card(f"{FOG}+").move("a2a3 a7a6 a3a4")
    assert side.state.veils
    assert side.move("a6a5").state.veils == ()


def test_a_shielded_piece_may_still_be_changed_but_not_one_already_changed() -> None:
    side = Side(WHITE, CAMP, [SHIELD]).card(SHIELD).move("c3e4 a7a6")
    assert marked(side.state) == frozenset()
    (uid,) = side.state.effects[0].uids
    assert square_of(side.state.pos, uid) == square("e4")
