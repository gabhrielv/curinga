"""Every poker match with the first wave's cards plays to the end with bots (wave 1 spec §5)."""

from dataclasses import replace

from hypothesis import event, given, settings
from hypothesis import strategies as st

from app.engine.bots.poker import ROTATION, decide
from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.rng import Rng
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import HAND_CAP, Phase, PokerConfig, PokerState

RW = PokerRules(WAVE1_CATALOG)
BASE = tuple(card.id for card in WAVE1_CATALOG.for_game("poker"))
HAND_CARDS = BASE + tuple(upgraded(card) for card in BASE)
MAX_ACTIONS = 20_000
NO_LIMIT_HANDS = 40  # a match with no hand limit is followed this far


def chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)


@settings(max_examples=12, deadline=None)
@given(
    seats=st.integers(2, 6),
    hand_limit=st.sampled_from([0, 30]),
    seed=st.binary(min_size=16, max_size=16),
    data=st.data(),
)
def test_every_wave1_poker_match_plays_to_the_end(
    seats: int, hand_limit: int, seed: bytes, data: st.DataObject
) -> None:
    config = PokerConfig(
        seats=seats, hand_limit=hand_limit, hands_per_level=5, events_mode=EventsMode.RANDOM
    )
    state = RW.setup(config, seed)
    held = [
        tuple(data.draw(st.lists(st.sampled_from(HAND_CARDS), max_size=HAND_CAP)))
        for _ in range(seats)
    ]  # the wave's ids and their upgrades, on top of what the deal brings
    state = replace(
        state, players=tuple(replace(p, chaos_hand=held[p.seat]) for p in state.players)
    )
    total = chips(state)
    step = 0
    while state.phase is not Phase.OVER and not (
        hand_limit == 0 and state.hand_no > NO_LIMIT_HANDS
    ):
        seat = RW.pending_seats(state)[0]
        rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
        view = RW.view(state, seat)
        payload = decide(view, ROTATION[seat % len(ROTATION)], rng)
        assert payload is not None, "a pending bot always answers"
        assert payload["kind"] in view["you"]["legal"], payload
        action = RW.parse_action(seat, payload)
        if action.kind in ("play_card", "pick_card"):
            card = (
                state.players[seat].chaos_hand[action.index]
                if action.kind == "play_card"
                else "pick"
            )
            event(f"bots played {card}")
        state = RW.apply(state, action).state  # never an EngineError
        step += 1
        assert step < MAX_ACTIONS
        assert chips(state) == total
        cards = [*state.board, *(card for p in state.players for card in (*p.hole, *p.pick))]
        assert len(cards) == len(set(cards)), "a card was dealt twice"
    if state.phase is Phase.OVER:
        outcome = RW.outcome(state)
        assert outcome is not None and sum(outcome.scores.values()) == total
