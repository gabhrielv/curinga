"""Adversarial: the Fog (spec F3 §4.7, §11.3). A seat in the Fog learns nothing about the other
side's hidden move but what its own legal moves tell: two different moves inside the hidden half
leave the same view, apart from my moves and whether I am in check."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.movegen import CAPTURE, KNOCK, in_check, legal_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.sight import HALF
from app.engine.chess.state import Action, Effect, Phase
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves, random_step, squares

R = ChessRules()


def _tells(view: dict[str, Any]) -> dict[str, Any]:
    """The view without what my legal moves may tell: the moves and the check."""
    you = {k: v for k, v in view["you"].items() if k not in ("moves", "legal")}
    return {**{k: v for k, v in view.items() if k != "check"}, "you": you}


@settings(max_examples=80, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), white=st.booleans())
def test_the_fog_card_hides_the_move_it_is_played_in(seed: bytes, white: bool) -> None:
    """Two different moves inside the hidden half leave the other seat the same view: the same
    pieces, the same squares offered to each of its cards, the same suggestions."""
    rng = Rng.from_seed(seed, "test")
    state = R.setup(chaos_match(R).config, seed)
    owner = 0 if white else 1
    for _ in range(rng.randbelow(50)):
        if state.phase is not Phase.PLAYING:
            return
        state = random_step(R, state, rng).state
    while state.phase is Phase.PLAYING and (
        R.seat_to_move(state) != owner or state.pos.second or R.turns.offers(state)
    ):
        state = random_step(R, state, rng).state
    if state.phase is not Phase.PLAYING or R.saving(state) or state.veils:
        return
    if any(state.turns + 1 in (e.at, e.until) for e in state.effects):
        return  # what an older card does as it starts or ends, or that it waits, all see
    if any(state.pos.board[sq] for sq in state.pos.lava):
        return  # and so whether a piece burns, or is spared because it covers its king
    color = state.colors[owner]
    ids = [card.id for card in R.turns.deck]
    drawn = [ids[(rng.randbelow(len(ids)) + i) % len(ids)] for i in range(3)]
    hands = (("chess.fog",), tuple(drawn)) if owner == 0 else (tuple(drawn), ("chess.fog",))
    state = replace(state, hands=hands, plays=(), chaos_steps=0)
    if R.turns.blocked(state, owner, 0) is not None:
        return
    state = R.apply(state, Action("play_card", owner, index=0)).state
    hidden = [
        m
        for m in legal_moves(state.pos)
        if not m.flags & (CAPTURE | KNOCK) and m.frm in HALF[color] and m.lands in HALF[color]
    ]
    if len(hidden) < 2:
        return
    first = hidden.pop(rng.randbelow(len(hidden)))
    second = hidden[rng.randbelow(len(hidden))]
    sides = [
        R.apply(state, Action("move", owner, m.frm, m.to, m.promotion)).state
        for m in (first, second)
    ]
    if any(s.phase is not Phase.PLAYING or not s.veils or in_check(s.pos) for s in sides):
        return
    one, other = (_tells(R.view(s, 1 - owner)) for s in sides)
    assert one == other


def test_in_the_fog_a_card_takes_only_the_squares_it_shows() -> None:
    """The Lava may go anywhere, but in the Fog only on my first three ranks: a square refused
    elsewhere would tell where the hidden king is."""
    fen = "4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1"
    state = chaos_match(R, fen, white=["chess.fog"], black=["chess.lava"])
    state = R.apply(state, Action("play_card", 0, index=0)).state
    state = play_moves(R, state, "a2a3")
    (need,) = R.view(state, 1)["you"]["needs"]
    assert {name[1] for name in need["options"]} == {"6", "8"}  # the seventh is full of pawns
    for refused in ("a1", "d3", "a5"):  # hidden, hidden, and right beside the hidden half
        names = ["a6", "b6", "c6", refused]
        with pytest.raises(EngineError) as error:
            play_card(R, state, "chess.lava", " ".join(names))
        assert error.value.code == "CARD_NOT_PLAYABLE"
    play_card(R, state, "chess.lava", "a6 b6 c6 d6")


def test_a_swap_in_the_fog_names_only_pieces_in_sight() -> None:
    fen = "r3k3/p6p/8/2N5/8/1N6/P6P/2B1K3 w - - 0 1"
    state = chaos_match(R, fen, white=["chess.fog"], black=["chess.role_swap"])
    state = R.apply(state, Action("play_card", 0, index=0)).state
    state = play_moves(R, state, "a2a3")
    (need,) = R.view(state, 1)["you"]["needs"]
    assert set(need["options"]) == {"a8", "c5"}  # not b3 nor c1
    with pytest.raises(EngineError):
        play_card(R, state, "chess.role_swap", "a8 b3")


def test_a_swap_played_behind_the_fog_does_not_name_the_hidden_piece() -> None:
    fen = "r3k3/p6p/8/8/8/1N6/P6P/4K3 w - - 0 1"
    state = chaos_match(R, fen, white=["chess.fog", "chess.role_swap"])
    state = play_card(R, play_card(R, state, "chess.fog"), "chess.role_swap", "a8 b3")
    seen = R.view(state, 1)
    assert [entry["squares"] for entry in seen["plays"]] == [[], ["a8"]]
    (swap,) = [entry for entry in seen["cards"] if entry["id"] == "chess.role_swap"]
    assert [piece["square"] for piece in swap["pieces"]] == ["a8"] and swap["squares"] == []
    mine = R.view(state, 0)
    assert mine["plays"][1]["squares"] == ["a8", "b3"]


def test_what_burns_behind_the_fog_shows_when_it_lifts() -> None:
    fen = "4k3/p6p/8/8/8/1N6/P6P/4K3 w - - 0 1"
    state = chaos_match(R, fen, white=["chess.fog+"])
    lava = Effect("chess.lava", 1, 0, 20, squares=squares("d4"))
    pos = replace(state.pos, lava=frozenset(lava.squares))
    state = replace(state, pos=pos, effects=(lava,))
    state = play_moves(R, play_card(R, state, "chess.fog+"), "b3d4 a7a6")
    assert state.burned and state.veils  # white's own turn began, and the Fog lasts
    assert R.view(state, 1)["captured"] == [[], []]
    assert R.view(state, 0)["captured"] == [[], [{"piece": "n", "burned": True}]]
    state = play_moves(R, state, "a2a3 a6a5")
    assert state.veils == () and R.view(state, 1)["captured"][1]
