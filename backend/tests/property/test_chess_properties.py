"""Chess matches are deterministic: the same seed and action log replay the same match."""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.events.modes import EventsMode

RULES = ChessRules()


@settings(max_examples=25, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    picks=st.lists(st.integers(min_value=0, max_value=10_000), min_size=10, max_size=80),
)
def test_the_same_seed_and_log_replay_the_same_match(seed: bytes, picks: list[int]) -> None:
    config = ChessConfig(clock_ms=60_000, increment_ms=1_000, events_mode=EventsMode.OFF)
    state = RULES.setup(config, seed)
    log: list[Action] = []
    for pick in picks:
        if state.phase is not Phase.PLAYING:
            break
        seat = RULES.seat_to_move(state)
        moves = sorted(RULES.legal_moves(state, seat))
        move = moves[pick % len(moves)]
        action = Action("move", seat, move.frm, move.to, move.promotion, elapsed_ms=pick % 900)
        log.append(action)
        state = RULES.apply(state, action).state
    assert RULES.apply_all(RULES.setup(config, seed), log) == state
