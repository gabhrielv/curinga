"""The bots play their chaos cards by their reading of the hand, never by a draw (wave 1 spec §11.3):
over whole matches with the first wave's cards and every bot style, each decision with a playable
card plays exactly the first card of the hand its reading wants, and none when it wants none."""

from dataclasses import replace

from hypothesis import event, given, settings
from hypothesis import strategies as st

from app.engine.bots.poker import ROTATION, decide, read_hand, wants_card
from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.rng import Rng
from app.engine.events.catalog import base_id, upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import HAND_CAP, Phase, PokerConfig

RW = PokerRules(WAVE1_CATALOG)
BASE = tuple(card.id for card in WAVE1_CATALOG.for_game("poker"))
HAND_CARDS = BASE + tuple(upgraded(card) for card in BASE)
MAX_ACTIONS = 20_000


@settings(max_examples=10, deadline=None)
@given(
    seats=st.integers(2, 6),
    seed=st.binary(min_size=16, max_size=16),
    data=st.data(),
)
def test_bots_play_cards_by_their_reading(seats: int, seed: bytes, data: st.DataObject) -> None:
    config = PokerConfig(
        seats=seats, hand_limit=12, hands_per_level=5, events_mode=EventsMode.RANDOM
    )
    state = RW.setup(config, seed)
    held = [
        tuple(data.draw(st.lists(st.sampled_from(HAND_CARDS), min_size=1, max_size=HAND_CAP)))
        for _ in range(seats)
    ]  # every seat starts with some of the wave's cards, on top of what the deal brings
    state = replace(
        state, players=tuple(replace(p, chaos_hand=held[p.seat]) for p in state.players)
    )
    step = 0
    while state.phase is not Phase.OVER:
        seat = RW.pending_seats(state)[0]
        style = ROTATION[seat % len(ROTATION)]
        label = f"bots:{step}:{seat}"
        view = RW.view(state, seat)
        you = view["you"]
        payload = decide(view, style, Rng.from_seed(seed, label))
        assert payload is not None
        mine_now = any(
            p["owner"] == seat and p["at"] == len(view["history"]) for p in view["events"]["active"]
        )
        if "play_card" in you["legal"] and "pick_card" not in you["legal"] and not mine_now:
            # the same stream the bot read with: its equity's deals come first
            reading = read_hand(view, style, Rng.from_seed(seed, label))
            wanted = [
                i
                for i in sorted(you["playable_cards"])
                if wants_card(you["chaos_hand"][i], reading)
            ]
            if wanted:
                assert payload["kind"] == "play_card" and payload["index"] == wanted[0], payload
                event(f"bots played {base_id(you['chaos_hand'][wanted[0]])}")
            else:
                assert payload["kind"] != "play_card", payload
                event("bots kept their cards")
        elif mine_now:
            assert payload["kind"] != "play_card", "one card per turn"
        state = RW.apply(state, RW.parse_action(seat, payload)).state
        step += 1
        assert step < MAX_ACTIONS
