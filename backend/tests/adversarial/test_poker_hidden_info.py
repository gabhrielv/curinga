"""Adversarial: no poker view leaks another seat's cards, the wild position before it is dealt,
the spied card to anyone but the spy, or a chaos hand (spec F2 §9)."""

from __future__ import annotations

import json
import random
import re
from collections.abc import Iterator
from typing import Any

from app.engine.core.types import Fact
from app.engine.events.modes import EventsMode
from app.engine.poker.events import DOUBLE_BLINDS, INVERTED_HAND, SPY_CARD, WILD_CARD
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState

R = PokerRules()
SECRET = ("deck", "rng", "secret", "hole_cards")
CARD = re.compile(r'"([2-9TJQKA][SHDC])"')


def _cards(value: Any) -> set[str]:
    """Every card code anywhere in ``value``, whatever key it hides under."""
    return set(CARD.findall(json.dumps(value)))


def _matches(seed: int) -> Iterator[tuple[PokerState, PokerState, tuple[Fact, ...]]]:
    """(before, after, facts) for every action of a chaotic 4-seat match played at random."""
    rng = random.Random(seed)
    config = PokerConfig(
        seats=4,
        hand_limit=40,
        hands_per_level=5,
        events_mode=EventsMode.DRAFT,
        initial_hands=((SPY_CARD, WILD_CARD), (INVERTED_HAND,), (SPY_CARD, DOUBLE_BLINDS), ()),
    )
    state = R.setup(config, seed.to_bytes(16, "big"))
    while state.phase is not Phase.OVER:
        seat = rng.choice([s for s in range(4) if R.legal_actions(state, s)])
        kind = rng.choice(R.legal_actions(state, seat))
        me = state.players[seat]
        amount = rng.randint(R.min_raise_to(state), me.bet + me.chips) if kind == "raise" else 0
        index = R.playable_indices(state, seat)[0] if kind == "play_card" else 0
        transition = R.apply(state, Action(kind, seat, amount=amount, index=index))  # type: ignore[arg-type]
        yield state, transition.state, transition.facts
        state = transition.state


def _check_view(state: PokerState, seat: int | None) -> None:
    view: dict[str, Any] = R.view(state, seat)
    text = json.dumps({k: v for k, v in view.items() if k != "you"})
    for word in SECRET:
        assert word not in text
    for other in view["seats"]:
        assert "hole" not in other and other["chaos_hand"] is None
    wild = state.wild_index
    if wild is None or wild >= len(state.board):
        assert view["wild_index"] is None
    spy = state.spy
    if view["spy"] is not None:
        assert set(view["spy"]) == {"spy", "target"}
    # By value, not by key name: the live table shows no card but the board dealt so far...
    live = {k: v for k, v in view.items() if k not in ("you", "last_hand", "recent_hands")}
    assert _cards(live) <= set(state.board)
    # ...each finished hand shows only its board and the hands that reached the showdown...
    finished = [view["last_hand"], *view["recent_hands"]]
    for last in (h for h in finished if h is not None):
        assert _cards(last) <= set(last["board"]) | {
            c for shown in last["shown"] for c in shown["cards"]
        }
    you = view["you"]
    if seat is None:
        assert you is None
        return
    # ...and my own part holds my cards, plus the one card I spied if I am the spy.
    allowed = set(state.players[seat].hole)
    if spy is not None and spy.spy == seat:
        allowed.add(state.players[spy.target].hole[spy.card])
    assert _cards(you) <= allowed
    assert you["hole"] == list(state.players[seat].hole)
    assert you["chaos_hand"] == list(state.players[seat].chaos_hand)
    if spy is None or spy.spy != seat:
        assert you["spied"] is None


def test_views_never_leak_cards_the_wild_position_the_spied_card_or_chaos_hands() -> None:
    for seed in range(12):
        for before, after, facts in _matches(seed):
            for seat in (0, 1, 2, 3, None):
                _check_view(after, seat)
            if after.last_hand is not before.last_hand and after.last_hand is not None:
                shown = {h.seat for h in after.last_hand.shown}
                showdown = next((f for f in facts if f.name == "showdown"), None)
                if showdown is None:
                    assert shown == set()  # won without a showdown: nobody shows
                else:
                    assert shown == set(showdown.data["seats"])
                    folded = {p.seat for p in before.players if p.folded}
                    assert not shown & folded  # a folded hand is never shown


def test_the_match_result_never_lists_chaos_hands_in_public_data() -> None:
    for seed in range(3):
        *_, (_, last, _) = _matches(seed)
        outcome = R.outcome(last)
        assert outcome is not None and set(outcome.data) == {"draft_awards", "hands"}
        # "hands" is server-internal: MatchService strips it (tests/integration).
