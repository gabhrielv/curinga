"""Whole 21 matches under the own-turn rules (wave 1 spec §11.2 and §11.4)."""

import json
from dataclasses import replace

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.blackjack.events import COLLECTIVE
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.bots.blackjack import decide
from app.engine.catalog import OWN_TURN_CATALOG
from app.engine.core.types import SeatId
from app.engine.events.catalog import upgraded

R = BlackjackRules(OWN_TURN_CATALOG, own_turn=True)
BASE = tuple(card.id for card in OWN_TURN_CATALOG.for_game("blackjack"))
HAND_CARDS = BASE + tuple(upgraded(card) for card in BASE)

seeds = st.binary(min_size=16, max_size=16)
chaos_hands = st.lists(st.sampled_from(HAND_CARDS), max_size=3).map(tuple)


def start(seed: bytes, hands: list[tuple[str, ...]], mode: EventsMode) -> BlackjackState:
    config = BlackjackConfig(seats=len(hands), events_mode=mode, initial_hands=tuple(hands))
    return R.setup(config, seed)


def bot_move(state: BlackjackState) -> Action:
    movers = R.pending_seats(state)
    assert movers, "a match waits on nobody"
    payload = decide(R.view(state, movers[0]))
    assert payload is not None, "no bot could move"
    return R.parse_action(movers[0], payload)


@settings(max_examples=60, deadline=None)
@given(
    seed=seeds,
    hands=st.lists(chaos_hands, min_size=1, max_size=6),
    mode=st.sampled_from([EventsMode.RANDOM, EventsMode.DRAFT, EventsMode.OFF]),
)
def test_every_own_turn_match_plays_to_the_end(
    seed: bytes, hands: list[tuple[str, ...]], mode: EventsMode
) -> None:
    state = start(seed, hands, mode)
    actions: list[Action] = []
    while R.outcome(state) is None:
        assert len(actions) < 20_000
        action = bot_move(state)
        assert action.kind in R.legal_actions(state, action.seat)
        if action.kind == "play_card":
            assert state.phase is Phase.PLAYING and state.turn is not None
            assert state.turn[0] == action.seat
        state = R.apply(state, action).state  # never an EngineError
        actions.append(action)
        assert all(s.chips >= 0 and len(s.hands) <= 4 for s in state.seats)
        for s in state.seats:
            played = [p.card_id for p in state.plays if p.seat == s.seat]
            assert len(played) == len(set(played))
        if mode is EventsMode.OFF:
            assert not state.plays
    assert R.apply_all(start(seed, hands, mode), actions) == state


@settings(max_examples=150, deadline=None)
@given(
    seed=seeds,
    hands=st.lists(chaos_hands, min_size=2, max_size=4),
    pick=st.randoms(use_true_random=False),
)
def test_any_legal_play_is_accepted_and_hides_what_it_must(
    seed: bytes, hands: list[tuple[str, ...]], pick: object
) -> None:
    """Random legal moves, with every answer a card offers, for three rounds."""
    choose = pick.choice  # type: ignore[attr-defined]
    state = start(seed, hands, EventsMode.RANDOM)
    while state.phase is not Phase.OVER and state.round_no <= 3:
        seat = choose(R.pending_seats(state))
        kind = choose(R.legal_actions(state, seat))
        action = Action(kind, seat, amount=min(100, state.seats[seat].chips))
        if kind == "play_card":
            index = choose(R.playable_indices(state, seat))
            asked = R.view(state, seat)["you"]["needs"][index]
            answers = {name: choose(offered) for name, offered in asked.items()}
            action = replace(action, index=index, **answers)
        elif kind == "discard_card":
            action = replace(action, index=0)
        state = R.apply(state, action).state
        for viewer in (*range(len(hands)), None):
            check_hidden(state, viewer)


def check_hidden(state: BlackjackState, viewer: SeatId | None) -> None:
    view = R.view(state, viewer)
    text = json.dumps(view)
    for hidden in ("offset", "curse_index", "next_seen", "shoe_pos", "secret"):
        assert hidden not in text
    assert all(seat["chaos_hand"] is None for seat in view["seats"])
    if state.dealer and not state.dealer_revealed:
        sees = viewer is not None and state.seats[viewer].sees_hole
        assert view["dealer"]["hidden"] == (0 if sees else len(state.dealer) - 1)
    shown = view["you"]["next_card"] if view["you"] else None
    if shown is not None:
        assert viewer is not None and state.seats[viewer].next_seen == state.shoe_pos
        assert shown == state.shoe[state.shoe_pos]


@settings(max_examples=80, deadline=None)
@given(seed=seeds, card=st.sampled_from([c for c in HAND_CARDS if c.rstrip("+") not in COLLECTIVE]))
def test_an_individual_card_changes_no_rule_for_another_seat(seed: bytes, card: str) -> None:
    """Right after the play, every other seat's hands count and pay as they did, by the same
    limit and the same dealer."""
    state = start(seed, [(card,), (), ()], EventsMode.RANDOM)
    for seat in range(3):
        state = R.apply(state, Action("bet", seat, amount=50)).state
    if state.phase is not Phase.PLAYING or not R.playable_indices(state, 0):
        return
    asked = R.view(state, 0)["you"]["needs"][0]
    after = R.apply(state, Action("play_card", 0, **{k: v[0] for k, v in asked.items()})).state
    if after.round_no != state.round_no:
        return
    assert after.seats[1:] == state.seats[1:]
    assert (R.target(after), R.dealer_threshold(after)) == (21, 17)
    assert R.view(after, 1)["dealer"] == R.view(state, 1)["dealer"]
