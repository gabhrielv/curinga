"""Random games with every chaos card (the three that wait for later included, through a catalog
that holds them): the golden rule holds after every action, the side to move
always has a move or the match is over, the Fog never shows the other side's pieces on its half,
the Ice never holds a king, and the same seed and log replay the same match (spec F3 §4.3)."""

from __future__ import annotations

from dataclasses import replace

from hypothesis import example, given, settings
from hypothesis import strategies as st

from app.engine.catalog import CATALOG
from app.engine.chess.board import WHITE, kind_of
from app.engine.chess.events import (
    FOG,
    ICE,
    LATER_CHESS_CARDS,
    LAVA,
    METAMORPHOSIS,
    MUTATION,
    ROLE_SWAP,
)
from app.engine.chess.movegen import attacked, legal_moves
from app.engine.chess.rules import HALF, ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase
from app.engine.events.catalog import Catalog
from app.engine.events.modes import EventsMode

RULES = ChessRules(Catalog((*CATALOG.all(), *LATER_CHESS_CARDS)))
HANDS = ((FOG, LAVA, METAMORPHOSIS), (ROLE_SWAP, ICE, MUTATION))
# a match that ends in mate while the Fog is still on (the end shows the whole board)
MATED_IN_THE_FOG = (
    b",x\xcc\xf5\xc6\xc2\xae~\xa3\x00>\x86\xe7\xca\x7f\xf0",
    [
        *(1023, 396, 5000, 6150, 988, 1429, 5614, 0, 244, 0, 0, 1881, 1050, 120, 721, 8850, 5524),
        *(847, 1430, 4582, 0, 7794, 23, 2000, 0, 994, 145, 1430, 210, 430, 900, 2897, 9999, 351),
        *(7073, 703, 543, 195, 0, 254, 7847, 386, 2429, 200, 379, 351, 0, 0, 1429, 0, 2897),
    ],
)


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
@example(seed=MATED_IN_THE_FOG[0], picks=MATED_IN_THE_FOG[1])
def test_the_chaos_never_creates_an_illegal_position(seed: bytes, picks: list[int]) -> None:
    config = ChessConfig(events_mode=EventsMode.RANDOM)
    state = replace(RULES.setup(config, seed), hands=HANDS)
    log: list[Action] = []
    for pick in picks:
        if state.phase is not Phase.PLAYING:
            break
        action = _next(state, pick)
        log.append(action)
        state = RULES.apply(state, action).state
        pos = state.pos
        assert not attacked(pos.board, pos.kings[1 - pos.turn], pos.turn)
        assert state.phase is not Phase.PLAYING or legal_moves(pos)
        assert all(kind_of(pos.board[sq]) != "k" for sq in pos.locked)
        if state.phase is not Phase.PLAYING:
            break  # the end of the match lifts the Fog
        for seat in state.fog:
            board = RULES.view(state, seat)["board"]
            hidden = state.colors[1 - seat]
            assert not any(
                (ch.isupper() if hidden == WHITE else ch.islower())
                for sq, ch in enumerate(board)
                if ch != "." and sq in HALF[hidden]
            )
    assert RULES.apply_all(replace(RULES.setup(config, seed), hands=HANDS), log) == state
