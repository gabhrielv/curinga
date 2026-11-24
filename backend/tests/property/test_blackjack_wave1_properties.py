"""Every 21 match with the first wave's cards plays to the end with bots (wave 1 spec §4)."""

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import BlackjackConfig, EventsMode
from app.engine.bots.blackjack import decide
from app.engine.catalog import WAVE1_CATALOG
from app.engine.events.catalog import upgraded

RW = BlackjackRules(WAVE1_CATALOG)
BASE = tuple(card.id for card in WAVE1_CATALOG.for_game("blackjack"))
# what a run's hand may hold: the cards and their upgrades
HAND_CARDS = BASE + tuple(upgraded(card) for card in BASE if WAVE1_CATALOG.has(upgraded(card)))


@settings(max_examples=60, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    seats=st.integers(min_value=1, max_value=6),
    mode=st.sampled_from([EventsMode.RANDOM, EventsMode.DRAFT]),
    data=st.data(),
)
def test_every_wave1_21_match_plays_to_the_end(
    seed: bytes, seats: int, mode: EventsMode, data: st.DataObject
) -> None:
    hands = tuple(
        tuple(data.draw(st.lists(st.sampled_from(HAND_CARDS), max_size=3))) for _ in range(seats)
    )
    config = BlackjackConfig(seats=seats, total_rounds=10, events_mode=mode, initial_hands=hands)
    state = RW.setup(config, seed)
    steps = 0
    while RW.outcome(state) is None:
        steps += 1
        assert steps < 20_000
        movers = RW.pending_seats(state)
        assert movers, "a match waits on nobody"
        moves = [(seat, decide(RW.view(state, seat))) for seat in movers]
        seat, payload = next(((s, p) for s, p in moves if p is not None), (None, None))
        assert seat is not None and payload is not None, "no bot could move"
        assert payload["kind"] in RW.legal_actions(state, seat)
        state = RW.apply(state, RW.parse_action(seat, payload)).state  # never an EngineError
        assert all(s.chips >= 0 for s in state.seats)
        assert all(len(s.hands) <= 4 for s in state.seats)


def test_the_hand_cards_cover_every_wave_card_and_its_upgrade() -> None:
    assert len(BASE) == 10
    assert len(HAND_CARDS) == 20
