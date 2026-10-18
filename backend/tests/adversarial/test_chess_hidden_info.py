"""Adversarial: the Fog (spec F3 §4.7, §11.3). A seat in the Fog learns nothing about the other
side's hidden move but what its own legal moves tell: two different moves inside the hidden half
leave the same view, apart from my moves and whether I am in check."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.catalog import CATALOG
from app.engine.chess.board import WHITE
from app.engine.chess.events import FOG
from app.engine.chess.movegen import CAPTURE, KNOCK, Move, uci
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import HALF, ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState
from app.engine.events.catalog import ActiveEvent

R = ChessRules()


def _play(state: ChessState, move: Move) -> ChessState:
    seat = R.seat_to_move(state)
    return R.apply(state, Action("move", seat, move.frm, move.to, move.promotion)).state


def _random_plies(state: ChessState, picks: list[int]) -> ChessState | None:
    """Random moves, by the book while the game is in it (so the Fog often comes in an opening
    with a name to give away); None when the game ends on the way (the book knows Fool's mate)."""
    for pick in picks:
        moves = sorted(R.legal_moves(state, R.seat_to_move(state)))
        if not moves or state.result is not None:
            return None
        known = [m for m in moves if uci(m) in book_moves(state.pos)]
        options = known or moves
        state = _play(state, options[pick % len(options)])
    return state if state.result is None else None


def _as_seen(view: dict[str, Any]) -> dict[str, Any]:
    """My view without what my legal moves may tell."""
    you = {k: v for k, v in view["you"].items() if k not in ("moves", "legal")}
    return {**{k: v for k, v in view.items() if k != "check"}, "you": you}


@settings(max_examples=60, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    opening=st.lists(st.integers(min_value=0, max_value=10_000), min_size=0, max_size=30),
    picks=st.tuples(st.integers(min_value=0, max_value=10_000), st.integers(min_value=1))
    | st.just((0, 1)),
)
def test_two_hidden_moves_look_the_same_from_the_fog(
    seed: bytes, opening: list[int], picks: tuple[int, int]
) -> None:
    state = R.setup(ChessConfig(white=0), seed)
    played = _random_plies(state, opening[: len(opening) // 2 * 2])  # white to move again
    if played is None:
        return
    fog = ActiveEvent(FOG, {}, None, CATALOG.get(FOG).duration)
    played = replace(played, scheduler=replace(played.scheduler, pending=(fog,)))
    fogged = _random_plies(played, [opening[-1] if opening else 0, 1])  # the Fog comes
    if fogged is None:
        return
    assert fogged.fog == (0, 1) and fogged.pos.turn == WHITE
    quiet = [
        m
        for m in sorted(R.legal_moves(fogged, 0))
        if not m.flags & (CAPTURE | KNOCK) and m.frm in HALF[WHITE] and m.lands in HALF[WHITE]
    ]
    if len(quiet) < 2:
        return
    first = quiet[picks[0] % len(quiet)]
    second = quiet[(picks[0] + picks[1] % (len(quiet) - 1) + 1) % len(quiet)]
    one, other = _play(fogged, first), _play(fogged, second)
    if one.result is not None or other.result is not None:
        return
    assert _as_seen(R.view(one, 1)) == _as_seen(R.view(other, 1))
