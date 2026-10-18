"""The chess chaos cards and the golden rule (spec F3 §4). The three cards that wait for later
(spec F3 §14) are played through a catalog that holds them."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.catalog import CATALOG
from app.engine.chess import chaos
from app.engine.chess.board import (
    BISHOP,
    BLACK,
    MUTANT_PROMOTIONS,
    STANDARD_PROMOTIONS,
    WHITE,
    atoms_of,
    from_fen,
    kind_of,
    square,
    uid_of,
)
from app.engine.chess.events import (
    FOG,
    ICE,
    LATER_CHESS_CARDS,
    LAVA,
    METAMORPHOSIS,
    MUTATION,
    ROLE_SWAP,
    terrain_scores,
)
from app.engine.chess.movegen import legal_moves
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Temp
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent, Catalog

FULL = Catalog((*CATALOG.all(), *LATER_CHESS_CARDS))
R = ChessRules(FULL)


def at(fen: str, **config: Any) -> ChessState:
    state = R.setup(ChessConfig(white=0, **config), bytes(16))
    pos = from_fen(fen)
    return replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))


def announce(
    state: ChessState, card_id: str, owner: int | None = None, **params: Any
) -> ChessState:
    """Put an announced event in line: it activates at the next boundary (after black moves)."""
    event = ActiveEvent(card_id, params, owner, FULL.get(card_id).duration)
    return replace(
        state, scheduler=replace(state.scheduler, pending=(*state.scheduler.pending, event))
    )


def mv(state: ChessState, text: str) -> ChessState:
    seat = R.seat_to_move(state)
    action = Action("move", seat, square(text[:2]), square(text[2:4]), text[4:])
    return R.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text)
    return state


def kind_at(state: ChessState, name: str) -> str:
    p = state.pos.board[square(name)]
    return kind_of(p) if p else ""


def test_the_six_cards_of_08_10_keep_their_incompatibilities() -> None:
    cards = {c.id: c for c in FULL.for_game("chess")}
    assert set(cards) == {LAVA, ICE, ROLE_SWAP, FOG, MUTATION, METAMORPHOSIS}
    assert cards[LAVA].incompatible_with == {ICE}
    assert cards[ROLE_SWAP].incompatible_with == {METAMORPHOSIS}
    assert [cards[c].duration for c in (LAVA, ICE, ROLE_SWAP, FOG, MUTATION, METAMORPHOSIS)] == [
        4,
        4,
        3,
        1,
        6,
        1,
    ]


# ----------------------------------------------------------------------------------------- Lava
MIDGAME = "r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R w KQ - 0 8"
WHITE_HALF = range(32, 48)  # ranks 4 and 3
BLACK_HALF = range(16, 32)  # ranks 6 and 5


def _near_king(state: ChessState, sq: int) -> bool:
    return any(
        k >= 0 and max(abs(k // 8 - sq // 8), abs(k % 8 - sq % 8)) <= 1 for k in state.pos.kings
    )


@settings(max_examples=60, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_terrain_falls_near_the_fight_two_squares_per_half(seed: bytes) -> None:
    """Spec F3 §4.4: two empty squares on ranks 3-4 and two on ranks 5-6, never next to a king,
    picked among the five most contested of each half."""
    for state in (at(MIDGAME), at("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1")):
        params = CATALOG.get(LAVA).resolve_on(Rng.from_seed(seed, "events"), state)  # type: ignore[misc]
        squares = [square(s) for s in params["squares"]]
        assert len(set(squares)) == 4
        assert sum(sq in WHITE_HALF for sq in squares) == 2
        assert sum(sq in BLACK_HALF for sq in squares) == 2
        assert all(state.pos.board[sq] == 0 and not _near_king(state, sq) for sq in squares)
        for half in (WHITE_HALF, BLACK_HALF):
            scores = terrain_scores(state, half)
            best = sorted(scores.values(), reverse=True)[:5]
            for sq in squares:
                if sq in half:
                    assert scores[sq] + 80 >= best[-1]  # among the top five, give or take the draw


def test_terrain_scores_favour_contested_crowded_squares() -> None:
    state = at("4k3/8/2n5/3p4/4P3/5N2/8/4K3 w - - 0 1")
    scores = terrain_scores(state, range(16, 48))
    assert scores[square("d4")] == 300 + 2 * 60  # both knights attack it; d5 and e4 beside it
    assert scores[square("c4")] == 120 + 60  # black's pawn attacks it; d5 beside it
    assert scores[square("a3")] == 0
    assert square("e4") not in scores and square("d5") not in scores  # occupied


def test_terrain_never_falls_on_live_or_announced_terrain() -> None:
    state = at(MIDGAME)
    state = replace(state, pos=replace(state.pos, ice=frozenset({square("e4"), square("b4")})))
    state = announce(state, FOG)
    taken = announce(state, LAVA, squares=["g4", "a5", "b5", "h6"])
    for n in range(40):
        params = CATALOG.get(ICE).resolve_on(Rng.from_seed(bytes([n]) * 16, "events"), taken)  # type: ignore[misc]
        assert not {"e4", "b4", "g4", "a5", "b5", "h6"} & set(params["squares"])


def test_announced_terrain_shows_in_the_view() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    announced = announce(state, LAVA, squares=["a4", "b5", "c6", "h3"])
    assert R.view(announced, 0)["terrain"]["announced"]["lava"] == ["a4", "b5", "c6", "h3"]


def test_a_piece_left_on_the_lava_burns_at_the_start_of_its_owner_s_second_turn() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8")  # the boundary: the Lava opens
    assert state.pos.lava == {square(s) for s in ("a4", "b5", "c6", "h3")}
    state = play(state, "a1a4")
    assert R.view(state, 0)["marks"]["burning"] == [{"square": "a4", "turns": 1}]
    state = play(state, "d8c8 d1c1")  # white spends its escape turn elsewhere
    assert kind_at(state, "a4") == "r"
    state = play(state, "c8b8")  # white's next turn begins: the rook is gone
    assert kind_at(state, "a4") == ""
    assert state.burned == ((WHITE, "r"),)
    assert {"piece": "r", "burned": True} in R.view(state, 1)["captured"][1]


def test_moving_off_the_lava_in_time_saves_the_piece() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8 a1a4 d8c8 a4a2 c8b8 d1c1 b8c8")
    assert kind_at(state, "a2") == "r" and state.burned == ()


def test_the_lava_skips_a_king_s_square_and_burns_a_piece_that_was_standing_there() -> None:
    state = announce(at("4k3/8/2r5/8/8/8/8/4K3 w - - 0 1"), LAVA, squares=["c6", "e1", "h3", "g4"])
    state = play(state, "e1d1 e8d8")
    assert square("e1") in state.pos.lava  # the king had left e1 before the Lava opened
    keep = announce(at("4k3/8/2r5/8/8/8/8/4K3 w - - 0 1"), LAVA, squares=["c6", "d1", "h3", "g4"])
    keep = play(keep, "e1d1 e8d8")
    assert square("d1") not in keep.pos.lava and len(keep.pos.lava) == 3
    assert [b[1] for b in keep.burning] == [5]  # black's rook: escape turn at ply 3, gone at 5
    keep = play(keep, "d1e1 d8e8")  # black's escape turn goes by
    assert kind_at(keep, "c6") == "r"
    keep = play(keep, "e1d1")  # black's next turn begins
    assert kind_at(keep, "c6") == "" and keep.burned == ((BLACK, "r"),)


def test_the_lava_never_opens_a_check_on_the_king_that_is_not_to_move() -> None:
    state = at("8/8/8/R2N3k/8/8/8/4K3 b - - 0 1")
    knight = uid_of(state.pos.board[square("d5")])
    state = replace(
        state, pos=replace(state.pos, lava=frozenset({square("d5")})), burning=((knight, 1),)
    )
    state = mv(state, "h5g5")
    assert kind_at(state, "d5") == "n"  # burning it would leave black in check on white's turn
    assert state.burning == ((knight, 3),)


def test_when_the_lava_expires_the_pieces_on_it_are_safe() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = replace(
        state,
        scheduler=replace(
            state.scheduler, pending=(replace(state.scheduler.pending[0], remaining=1),)
        ),
    )
    state = play(state, "e1d1 e8d8 a1a4 d8c8")  # one turn of Lava, then it expires
    assert state.pos.lava == frozenset() and state.burning == ()
    state = play(state, "d1c1 c8b8")
    assert kind_at(state, "a4") == "r"


# ------------------------------------------------------------------------------------------ Ice
def test_the_ice_opens_at_the_boundary_and_pieces_slide_on_it() -> None:
    state = announce(at("4k3/8/8/8/8/8/8/R3K3 w - - 0 1"), ICE, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8 a1a4")
    assert kind_at(state, "a5") == "r" and state.history[-1].lands == square("a5")
    assert R.view(state, 0)["terrain"]["ice"] == ["c6", "b5", "a4", "h3"]


def test_a_knock_out_on_the_ice_counts_as_a_capture() -> None:
    state = announce(at("4k3/8/8/n7/8/8/8/R3K3 w - - 0 1"), ICE, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8")
    out = R.apply(state, Action("move", 0, square("a1"), square("a4")))
    ply = out.state.history[-1]
    assert ply.lands == square("a5") and ply.capture == "" and ply.knocked == "n"
    assert ("piece_captured", {"seat": 0, "piece": "n"}) in [(f.name, f.data) for f in out.facts]
    view = R.view(out.state, 1)
    assert view["captured"][0] == [{"piece": "n", "burned": False}]
    assert view["history"][-1]["knocked"] == "n" and view["material"] == [5, 0]
    assert out.state.pos.halfmove == 0


def test_the_ice_locks_a_piece_standing_on_it_until_it_melts() -> None:
    state = announce(at("4k3/8/8/8/R7/8/8/4K3 w - - 0 1"), ICE, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8")  # the Ice forms under the rook
    assert state.pos.locked == {square("a4")}
    assert not any(m.frm == square("a4") for m in R.legal_moves(state, 0))
    view = R.view(state, 0)
    assert view["terrain"]["locked"] == ["a4"]
    assert not any(m["from"] == "a4" for m in view["you"]["moves"])
    state = play(state, "d1e1 d8e8 e1d1 e8d8 d1e1 d8e8 e1d1 e8d8")  # four full moves: it melts
    assert state.pos.ice == frozenset() and state.pos.locked == frozenset()
    assert any(m.frm == square("a4") for m in R.legal_moves(state, 0))


def test_a_locked_piece_still_gives_check_and_can_be_taken() -> None:
    state = announce(at("3k4/8/8/8/R6r/8/8/4K3 w - - 0 1"), ICE, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1e2 d8d7")
    assert state.pos.locked == {square("a4")}
    state = play(state, "e2e3 h4a4")  # black's rook takes it
    assert state.pos.locked == frozenset() and kind_at(state, "a4") == "r"


def test_the_ice_never_forms_under_a_king() -> None:
    state = announce(at("4k3/8/8/8/8/8/R7/4K3 w - - 0 1"), ICE, squares=["d2", "b5", "c6", "h3"])
    state = play(state, "e1d2 e8d7")  # the king stands on d2 when the Ice forms
    assert square("d2") not in state.pos.ice and state.pos.locked == frozenset()
    assert len(state.pos.ice) == 3


def test_the_ice_never_locks_the_side_to_move_out_of_every_move() -> None:
    """Spec F3 §4.3: the chaos never stalemates nor mates on its own. White's king has no square
    and its rook on c4 is its only mobile piece: the Ice there leaves it free."""
    squares = ["c4", "b5", "d6", "e6"]
    stuck = announce(at("k5r1/8/8/8/2R5/7p/7P/7K b - - 0 1"), ICE, squares=squares)
    stuck = mv(stuck, "a8b8")  # the boundary: the Ice forms
    assert square("c4") in stuck.pos.ice and stuck.pos.locked == frozenset()
    assert legal_moves(stuck.pos)
    free = announce(at("k5r1/8/8/8/2R5/7p/7P/N6K b - - 0 1"), ICE, squares=squares)
    free = mv(free, "a8b8")  # the knight can still move, so the rook is held
    assert free.pos.locked == {square("c4")}


def test_locked_pieces_belong_to_the_repetition_key() -> None:
    state = at("4k3/8/8/8/R7/8/8/4K3 w - - 0 1")
    locked = replace(state, pos=replace(state.pos, locked=frozenset({square("a4")})))
    assert position_key(state.pos, state.scheduler) != position_key(locked.pos, state.scheduler)


def test_a_role_swap_changes_black_at_the_boundary_and_white_one_ply_later() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/4K2R w - - 0 1"), ROLE_SWAP, rolls=[0, 0, 0, 0])
    state = play(state, "e1d1 e8d8")
    assert kind_at(state, "a8") == "n" and kind_at(state, "h1") == "r"
    state = play(state, "d1c1")  # the start of black's turn: now white's piece changes
    assert kind_at(state, "h1") == "n"
    assert R.view(state, 0)["marks"]["temporary"] == [
        {"square": "a8", "turns": 3, "back": "r"},
        {"square": "h1", "turns": 3, "back": "r"},
    ]
    state = play(state, "d8e8 c1d1 e8d8 d1c1 d8e8")  # three black turns: black's piece goes back
    assert kind_at(state, "a8") == "r" and kind_at(state, "h1") == "n"
    state = play(state, "c1d1")
    assert kind_at(state, "h1") == "r"


def test_a_role_swap_never_gives_check() -> None:
    state = announce(at("4b2k/7p/8/8/8/8/P7/4K3 w - - 0 1"), ROLE_SWAP, rolls=[0, 1, 0, 0])
    state = play(state, "e1e2 h8g8")
    assert kind_at(state, "e8") == "n"  # a rook or queen on e8 would check the white king


def test_a_temporary_piece_goes_back_and_a_pawn_on_the_last_rank_becomes_a_queen() -> None:
    state = at("4k3/1B6/8/8/8/8/8/1B2K3 w - - 0 1")
    up, home = (uid_of(state.pos.board[square(s)]) for s in ("b7", "b1"))
    state = replace(state, temps=(Temp(up, "p", 0, 0), Temp(home, "p", 0, 0)))
    back = state
    for temp in state.temps:
        back, _ = chaos.revert(back, temp)
    assert kind_at(back, "b7") == "p" and kind_at(back, "b1") == "p"
    on_top = at("1B2k3/8/8/8/8/8/8/4K3 w - - 0 1")
    uid = uid_of(on_top.pos.board[square("b8")])
    crowned, _ = chaos.revert(replace(on_top, temps=(Temp(uid, "p", 0, 0),)), Temp(uid, "p", 0, 0))
    assert kind_at(crowned, "b8") == "q"


# ---------------------------------------------------------------------------------------- Fog
def test_in_the_fog_each_side_loses_only_the_other_side_s_half() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 d7d5")  # the Fog comes
    black = R.view(state, 1)
    assert not any(ch.isupper() for ch in black["board"])  # every white piece is on its half
    white = R.view(state, 0)
    assert not any(ch.islower() for ch in white["board"])
    state = play(state, "e4d5")  # white takes on black's half, from its own
    black = R.view(state, 1)
    assert black["history"][-1] == {"color": "white", "hidden": True}
    assert black["board"][square("d5")] == "P"  # the pawn now stands on black's half, in sight
    assert black["last_move"] is None and black["material"] is None
    assert black["you"]["memory"] is not None and "N" in black["you"]["memory"]


def test_in_the_fog_a_move_is_hidden_when_it_starts_or_ends_in_the_hidden_half() -> None:
    """The Fog lasts one full move, so black is the one who sees white's move in it."""
    fen = "4k3/7p/8/3N4/8/8/8/4K3 b - - 0 1"
    state = mv(announce(at(fen), FOG), "h7h6")  # the Fog comes; white's knight is on black's half
    inside = mv(state, "d5b6")  # a move inside black's half
    black = R.view(inside, 1)
    assert black["history"][-1]["to"] == "b6" and black["board"][square("b6")] == "N"
    assert black["last_move"] == ["d5", "b6"]
    away = mv(state, "d5e3")  # the knight goes back to white's half
    black = R.view(away, 1)
    assert black["history"][-1] == {"color": "white", "hidden": True}
    assert "N" not in black["board"] and black["last_move"] is None


def test_the_fog_leaks_nothing_beyond_my_legal_moves() -> None:
    """Spec F3 §4.7 and §11.3: in the Fog my view does not tell the other side's castling rights,
    the en passant square or the 50-move count its hidden move left, the opening that move
    reached, which of my moves capture, nor whom my own moves check or fork."""
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 e7e5 d2d4")  # the Fog comes, then a hidden double step
    black = R.view(state, 1)
    assert black["castling"] == "kq" and black["ep"] is None and black["halfmove"] is None
    assert black["opening"] is None and black["in_book"] is False
    assert not any(m["capture"] for m in black["you"]["moves"])  # e5xd4 is there, unmarked
    checked = play(announce(R.setup(ChessConfig(white=0), bytes(16)), FOG), "e2e4 f7f6 d1h5")
    mine = R.view(checked, 0)["history"][-1]  # Qh5+ forks the hidden king and h7
    assert mine["to"] == "h5" and mine["check"] is False and mine["fork"] == []
    assert R.view(checked, 0)["castling"] == "KQ"


def test_the_fog_lifts_when_the_match_ends() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 f7f6 d1h5")
    over = R.apply(state, Action("resign", 1)).state
    assert over.fog == (0, 1)  # it never expired, yet the end shows everything
    white = R.view(over, 0)
    assert white["board"][:8] == "rnbqkbnr" and white["history"][-1]["check"] is True
    assert white["opening"] is not None and white["halfmove"] == 1


def test_a_fog_played_from_a_hand_blinds_only_the_opponent() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG, owner=0)
    state = play(state, "e2e4 e7e5")
    assert state.fog == (1,)
    assert any(ch.islower() for ch in R.view(state, 0)["board"])
    assert not any(ch.isupper() for ch in R.view(state, 1)["board"][32:])  # white's half


# ------------------------------------------------------------------------------------ Mutação
def test_mutation_turns_promotions_into_two_of_rook_bishop_and_knight() -> None:
    state = announce(at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1"), MUTATION)
    state = play(state, "e1d1 e8d8")
    assert state.pos.promotions == (MUTANT_PROMOTIONS, MUTANT_PROMOTIONS)
    assert {m["promotion"] for m in R.view(state, 0)["you"]["moves"] if m["from"] == "b7"} == {
        "c",
        "a",
        "q",
    }
    state = mv(state, "b7b8c")
    assert kind_at(state, "b8") == "c"
    mine = announce(at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1"), MUTATION, owner=1)
    mine = play(mine, "e1d1 e8d8")
    assert mine.pos.promotions == (STANDARD_PROMOTIONS, MUTANT_PROMOTIONS)


# -------------------------------------------------------------------------------- Metamorfose
def test_metamorphosis_deals_offers_that_must_be_chosen_before_moving() -> None:
    state = announce(at("4k3/8/8/8/8/8/8/1NB1K3 w - - 0 1"), METAMORPHOSIS, rolls=[0] * 6)
    state = play(state, "e1d1 e8d8")
    offers = R.view(state, 0)["you"]["offers"]
    assert [(o["kind"], o["square"], o["to"], o["extra"]) for o in offers] == [
        ("swap", "b1", "b", ""),
        ("graft", "b1", "n", "b"),
        ("graft", "b1", "n", "r"),
    ]
    assert R.legal_actions(state, 0) == ("metamorph", "resign")
    with pytest.raises(EngineError):
        mv(state, "d1e1")
    state = R.apply(state, Action("metamorph", 0, index=1)).state
    knight = state.pos.board[square("b1")]
    assert atoms_of(knight) & BISHOP and kind_of(knight) == "n"
    state = mv(state, "b1a2")  # the grafted bishop's step
    assert R.legal_actions(state, 1)[0] == "move"  # black had nothing to transform
    state = play(state, "d8e8 a2b4 e8d8")
    assert kind_at(state, "b4") == "n" and not atoms_of(state.pos.board[square("b4")]) & BISHOP


def test_metamorphosis_never_offers_a_form_that_gives_check() -> None:
    state = at("4k3/8/8/8/4N3/8/8/4K3 w - - 0 1")
    offers = chaos.offers_for(state, WHITE)
    assert ("graft", square("e4"), "n", 8) not in [
        (o.kind, o.square, o.to, o.extra) for o in offers
    ]
    assert offers  # the other offers stay


def test_a_metamorphosis_played_from_a_hand_serves_only_its_owner() -> None:
    state = announce(
        at("1n2k3/8/8/8/8/8/8/1NB1K3 w - - 0 1"), METAMORPHOSIS, owner=1, rolls=[0] * 6
    )
    state = play(state, "e1d1 e8d8")
    assert R.view(state, 0)["you"]["offers"] == []
    state = mv(state, "d1e1")
    assert R.view(state, 1)["you"]["offers"]


def test_a_temporary_pawn_that_promotes_keeps_its_promotion() -> None:
    state = at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1")
    uid = uid_of(state.pos.board[square("b7")])
    state = replace(state, temps=(Temp(uid, "r", 0, 50),))
    state = mv(state, "b7b8q")
    assert state.temps == ()
