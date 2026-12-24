"""Whole random matches with the ten chess cards (wave 1 spec §12.6): the golden rule and the
books hold at every step, whatever is played."""

from __future__ import annotations

from dataclasses import replace

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.bots.chess import LEVELS, decide
from app.engine.bots.chess_cards import CARD_BUDGET
from app.engine.chess.board import uid_of
from app.engine.chess.cards.base import square_of
from app.engine.chess.movegen import exposed, in_check, keep_shields, legal_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import FOREVER, ChessState, Phase
from app.engine.core.rng import Rng
from tests.unit.engine.chess_helpers import chaos_match, random_step

R = ChessRules()
STEPS = 200


def books(state: ChessState) -> None:
    """What must hold in every position the players face."""
    pos = state.pos
    live = R.turns.live(state)
    assert not exposed(pos)
    assert all(king >= 0 and king not in pos.walls for king in pos.kings)
    assert not any(pos.board[sq] for sq in pos.walls)
    ids = [uid_of(p) for p in pos.board if p]
    assert len(ids) == len(set(ids))
    assert len({(e.card_id, e.owner, e.at) for e in state.effects}) == len(state.effects)
    # the board shows what the live cards say, and nothing is left behind by one that is over
    covered = {sq for e in live for sq in e.squares if R.turns.card(e.card_id).terrain}
    assert pos.lava | pos.ice == covered
    assert bool(pos.shielded) == any(e.uids and not e.data for e in live)
    assert (pos.promo_rows == (0, 7)) == ("chess.coronation" not in {e.card_id for e in live})
    assert len(state.veils) <= 2
    for effect in live:
        assert effect.until > state.turns
        for uid in effect.uids:
            assert square_of(pos, uid) >= 0 or len(effect.uids) > 1
    assert keep_shields(pos) == pos  # a shielded piece never gives check, so it never mates
    if state.phase is Phase.PLAYING:
        assert legal_moves(pos) or R.saving(state)


@settings(max_examples=60, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_random_matches_keep_the_golden_rule_and_the_books(seed: bytes) -> None:
    rng = Rng.from_seed(seed, "test")
    state = R.setup(chaos_match(R).config, seed)
    books(state)
    for _ in range(STEPS):
        if state.phase is not Phase.PLAYING:
            break
        before, checked = state, in_check(state.pos)
        step = random_step(R, state, rng)
        state = step.state
        books(state)
        names = {fact.name for fact in step.facts}
        if in_check(state.pos) and not checked and "piece_moved" not in names:
            # only a move, or what its end uncovers, gives check: never a card played or chosen
            assert "card_played" not in names and state.pos.turn != before.pos.turn


@settings(max_examples=25, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_what_a_seat_reads_is_right_and_never_tells_the_other_hand(seed: bytes) -> None:
    rng = Rng.from_seed(seed, "test")
    state = R.setup(chaos_match(R).config, seed)
    ids = [card.id for card in R.turns.deck]
    for _ in range(80):
        if state.phase is not Phase.PLAYING:
            break
        seat = R.seat_to_move(state)
        for card in R.turns.deck:
            need = card.need(state, seat, False)
            assert not need.possible or need.allows(need.suggest)
        for me in (0, 1):
            theirs = tuple(ids[rng.randbelow(len(ids))] for _ in state.hands[1 - me])
            hands = (state.hands[0], theirs) if me == 0 else (theirs, state.hands[1])
            assert R.view(state, me) == R.view(replace(state, hands=hands), me)
        state = random_step(R, state, rng).state


@settings(max_examples=6, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_the_ai_answers_every_position_with_something_the_server_takes(seed: bytes) -> None:
    """Whatever the cards made of the board, whatever the Fog hides, at every level."""
    rng, hands = Rng.from_seed(seed, "test"), [card.id for card in R.turns.deck]
    state = R.setup(chaos_match(R).config, seed)
    with pytest.MonkeyPatch.context() as patch:
        for level in LEVELS:  # what it may stand in matters here, not how far it sees
            patch.setitem(LEVELS, level, replace(LEVELS[level], budget=150))
            patch.setitem(CARD_BUDGET, level, 600)
        patch.setattr("app.engine.bots.chess.CARRY_BUDGET", 300)
        for i in range(90):
            if state.phase is not Phase.PLAYING:
                break
            seat = R.seat_to_move(state)
            if i % 6 == 0 and not R.turns.offers(state):
                drawn = [hands[rng.randbelow(len(hands))] for _ in range(6)]
                state = replace(state, hands=(tuple(drawn[:3]), tuple(drawn[3:])))
            level = ("beginner", "club", "strong")[rng.randbelow(3)]
            payload = decide(R.view(state, seat), level, rng)
            assert payload is not None
            R.apply(state, R.parse_action(seat, payload))
            state = random_step(R, state, rng).state


@settings(max_examples=15, deadline=None)
@given(seed=st.binary(min_size=16, max_size=16))
def test_the_same_seed_and_actions_give_the_same_match(seed: bytes) -> None:
    def play() -> ChessState:
        rng = Rng.from_seed(seed, "test")
        state = R.setup(chaos_match(R).config, seed)
        for _ in range(60):
            if state.phase is Phase.PLAYING:
                state = random_step(R, state, rng).state
        return state

    assert play() == play()


def test_every_card_is_met_in_the_random_matches() -> None:
    """The properties above are worth something only if the matches play every card."""
    played: set[tuple[str, bool]] = set()
    for n in range(40):
        seed = bytes([n]) * 16
        rng = Rng.from_seed(seed, "test")
        state = R.setup(chaos_match(R).config, seed)
        for _ in range(STEPS):
            if state.phase is not Phase.PLAYING:
                break
            state = random_step(R, state, rng).state
        played |= {(play.card_id, play.seat is None) for play in state.plays}
        assert all(e.until == FOREVER or e.until > state.turns - 2 for e in state.effects)
    assert {card_id for card_id, _ in played} == {card.id for card in R.turns.deck}
    assert {card_id for card_id, table in played if table} == {
        card.id for card in R.turns.deck if card.board
    }
