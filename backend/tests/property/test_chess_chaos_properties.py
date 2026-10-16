"""Random games with every chaos card: the golden rule holds after every action, the Fog never
shows the other side's pieces, and the same seed and log replay the same match (spec F3 §4.3)."""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import WHITE
from app.engine.chess.events import FOG, ICE, LAVA, METAMORPHOSIS, MUTATION, ROLE_SWAP
from app.engine.chess.movegen import attacked
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase
from app.engine.events.modes import EventsMode

RULES = ChessRules()
HANDS = ((FOG, LAVA, METAMORPHOSIS), (ROLE_SWAP, ICE, MUTATION))


def _next(state: ChessState, pick: int) -> Action:
    seat = RULES.seat_to_move(state)
    if state.offers[seat]:
        return Action("metamorph", seat, index=pick % len(state.offers[seat]))
    playable = RULES.playable_indices(state, seat)
    if playable and pick % 7 == 0:
        return Action("play_card", seat, index=playable[pick % len(playable)])
    moves = sorted(RULES.legal_moves(state, seat))
    move = moves[pick % len(moves)]
    return Action("move", seat, move.frm, move.to, move.promotion)


@settings(max_examples=30, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    picks=st.lists(st.integers(min_value=0, max_value=10_000), min_size=40, max_size=160),
)
def test_the_chaos_never_creates_an_illegal_position(seed: bytes, picks: list[int]) -> None:
    config = ChessConfig(events_mode=EventsMode.RANDOM, initial_hands=HANDS)
    state = RULES.setup(config, seed)
    log: list[Action] = []
    for pick in picks:
        if state.phase is not Phase.PLAYING:
            break
        action = _next(state, pick)
        log.append(action)
        state = RULES.apply(state, action).state
        pos = state.pos
        assert not attacked(pos.board, pos.kings[1 - pos.turn], pos.turn)
        for seat in state.fog:
            board = RULES.view(state, seat)["board"]
            hidden_white = state.colors[1 - seat] == WHITE
            assert not any(
                ch.isupper() if hidden_white else ch.islower() for ch in board if ch != "."
            )
    assert RULES.apply_all(RULES.setup(config, seed), log) == state
