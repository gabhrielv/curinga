"""Chess matches with the first wave's cards, the beginner AI on both sides: the golden rule holds
after every action (wave 1 spec §6.2; spec F3 §4.3)."""

from __future__ import annotations

from dataclasses import replace

from hypothesis import event, given, settings
from hypothesis import strategies as st

from app.engine.bots.chess import decide
from app.engine.catalog import WAVE1_CATALOG
from app.engine.chess.events import wave1_chess_cards
from app.engine.chess.movegen import attacked
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import ChessConfig, HandRule, Phase
from app.engine.core.rng import Rng
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode

RW = ChessRules(WAVE1_CATALOG)
BASE = tuple(card.id for card in wave1_chess_cards())
HAND_CARDS = BASE + tuple(upgraded(card) for card in BASE)
MAX_PLIES = 80
CARD_CHANCE = 30  # percent: a seat with a playable card plays one


@settings(max_examples=10, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16), data=st.data())
def test_every_wave1_chess_match_keeps_the_golden_rule(seed: bytes, data: st.DataObject) -> None:
    config = ChessConfig(
        white=0, events_mode=EventsMode.RANDOM, hand=HandRule.DEAL, hand_seats=(0, 1)
    )
    state = RW.setup(config, seed)
    hands = tuple(
        tuple(data.draw(st.lists(st.sampled_from(HAND_CARDS), min_size=1, max_size=3)))
        for _ in range(2)
    )
    state = replace(state, hands=(hands[0], hands[1]))
    rng = Rng.from_seed(seed, "test")
    for step in range(MAX_PLIES):
        if state.phase is not Phase.PLAYING:
            break
        seat = RW.seat_to_move(state)
        playable = RW.playable_indices(state, seat)
        if playable and rng.randbelow(100) < CARD_CHANCE:
            payload: dict[str, object] | None = {"kind": "play_card", "index": playable[0]}
            event(f"played {state.hands[seat][playable[0]]}")
        else:
            payload = decide(RW.view(state, seat), "beginner", Rng.from_seed(seed, f"ai:{step}"))
        assert payload is not None, "the side to move always has something to do"
        state = RW.apply(state, RW.parse_action(seat, payload)).state  # never an EngineError
        pos = state.pos
        # the side not to move is never in check, and the side to move can move or it is over
        assert not attacked(pos.board, pos.kings[1 - pos.turn], pos.turn, pos.walls)
        assert (
            state.phase is not Phase.PLAYING
            or RW.legal_moves(state, RW.seat_to_move(state))
            or (state.offers[RW.seat_to_move(state)])
        )
        for card in state.scheduler.active:
            event(f"active {card.card_id}{'+' if card.upgraded else ''}")
