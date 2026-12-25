from collections import Counter
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.blackjack.cards import JOKER, hand_total, new_shoe
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.bots.blackjack import STYLES, decide
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Transition
from app.engine.house import Duel, HouseTerms

RULES = BlackjackRules()
# Never in any view: shoe order, curse position, hidden event values, RNG state.
SECRET_KEYS = frozenset(
    {
        "shoe",
        "shoe_pos",
        "curse_index",
        "secret",
        "seed",
        "key",
        "deck_rng",
        "events_rng",
        "draft_rng",
        "secret_rng",
    }
)


def _keys(obj: Any) -> set[str]:
    """Every dict key at any depth of a view."""
    if isinstance(obj, dict):
        return set(obj) | {key for value in obj.values() for key in _keys(value)}
    if isinstance(obj, list):
        return {key for value in obj for key in _keys(value)}
    return set()


def check_views(state: BlackjackState) -> None:
    """Views never leak hidden information (spec 7.1.6); no view ever lists a chaos hand."""
    for seat in range(len(state.seats)):
        view = RULES.view(state, seat)
        assert not _keys(view) & SECRET_KEYS
        # The draft's reveal turn stays hidden: only whether there is a draft and the stake.
        assert view["draft"] == {"enabled": state.draft.turn > 0, "stake": state.draft.stake}
        assert all(s["chaos_hand"] is None for s in view["seats"])
        assert view["you"]["chaos_hand"] == list(state.seats[seat].chaos_hand)
        _check_hole(state, view, seat)
    public = RULES.view(state, None)
    assert public["you"] is None and not _keys(public) & SECRET_KEYS
    _check_hole(state, public, None)


def _check_hole(state: BlackjackState, view: dict[str, Any], seat: int | None) -> None:
    """Before the dealer turns it, the hole card shows only to the seat that played a Carta
    virada this round."""
    if state.dealer_revealed:
        return
    sees = seat is not None and state.seats[seat].sees_hole
    shown = state.dealer if sees else state.dealer[:1]
    assert view["dealer"]["cards"] == list(shown)
    assert view["dealer"]["hidden"] == len(state.dealer) - len(shown)


def check_transition(before: BlackjackState, transition: Transition[BlackjackState]) -> None:
    after = transition.state
    # Chips move only at settlement, and exactly by the reported delta (cursed losses included).
    settled = {
        f.data["seat"]: f.data["delta"] for f in transition.facts if f.name == "round_settled"
    }
    for b, a in zip(before.seats, after.seats, strict=True):
        assert a.chips - b.chips == settled.get(a.seat, 0)
        assert a.chips >= 0
    if settled:
        assert after.last_round is not None
        assert {seat: after.last_round.deltas[seat] for seat in settled} == settled
    # No decision is ever offered on a hand already over the target (unless insurance is pending).
    if after.phase is Phase.PLAYING and after.turn is not None:
        seat, index = after.turn
        hand = after.seats[seat].hands[index]
        target = RULES.target(after)
        assert hand_total(hand.cards, target)[0] <= target or hand.bust_pending
    # A chaos card goes only with chaos on, on its owner's own turn.
    for s in after.seats:
        if "play_card" in RULES.legal_actions(after, s.seat):
            assert after.config.events_mode is not EventsMode.OFF
            assert after.phase is Phase.PLAYING and after.turn is not None
            assert after.turn[0] == s.seat
    # The shoe is always a full multi-deck shoe; the table never holds more copies than exist. The
    # Curinga's joker comes from no shoe: at most one per hand that holds it.
    full = Counter(new_shoe(after.config.decks))
    assert Counter(after.shoe) == full
    cards = [*after.dealer, *(c for s in after.seats for h in s.hands for c in h.cards)]
    assert not Counter(c for c in cards if c != JOKER) - full
    assert JOKER not in after.dealer
    assert all(h.cards.count(JOKER) <= 1 for s in after.seats for h in s.hands)


def drive(
    seed: bytes, choices: list[int], config: BlackjackConfig
) -> tuple[BlackjackState, list[Action]]:
    """Play a whole match choosing among legal actions with the given choice stream."""
    state = RULES.setup(config, seed)
    check_views(state)
    log: list[Action] = []
    it = iter(choices)
    for _ in range(3000):
        if state.phase is Phase.OVER:
            break
        movers = [s.seat for s in state.seats if RULES.legal_actions(state, s.seat)]
        assert movers, f"stuck in {state.phase}"
        seat = movers[next(it, 0) % len(movers)]
        kinds = RULES.legal_actions(state, seat)
        kind = kinds[next(it, 0) % len(kinds)]
        if kind == "bet":
            lim_hi = state.seats[seat].chips  # no ceiling but the stack (rules_version 7)
            amount = config.min_bet + (next(it, 0) % (lim_hi - config.min_bet + 1))
            action = Action("bet", seat, amount=amount)
        elif kind == "play_card":
            idx = RULES.playable_indices(state, seat)
            index = idx[next(it, 0) % len(idx)]
            asked = RULES.view(state, seat)["you"]["needs"][index]
            answers = {name: offered[next(it, 0) % len(offered)] for name, offered in asked.items()}
            action = Action("play_card", seat, index=index, **answers)
        elif kind == "discard_card":
            action = Action("discard_card", seat, index=next(it, 0) % 3)
        else:
            action = Action(kind, seat)
        transition = RULES.apply(state, action)
        check_transition(state, transition)
        state = transition.state
        check_views(state)
        log.append(action)
    return state, log


@settings(max_examples=60, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    choices=st.lists(st.integers(0, 1000), max_size=400),
    mode=st.sampled_from(list(EventsMode)),
)
def test_random_matches_finish_and_replay(
    seed: bytes, choices: list[int], mode: EventsMode
) -> None:
    cfg = BlackjackConfig(
        seats=3,
        total_rounds=10,
        events_mode=mode,
        initial_hands=(
            ("blackjack.bust_insurance",),
            (),
            ("blackjack.moving_target", "blackjack.cursed_card"),
        ),
    )
    final, log = drive(seed, choices, cfg)
    assert final.phase is Phase.OVER
    assert all(s.chips >= 0 for s in final.seats)
    assert all(len(s.chaos_hand) <= 3 for s in final.seats)
    # determinism
    again = RULES.setup(cfg, seed)
    for a in log:
        again = RULES.apply(again, a).state
    assert again == final
    out = RULES.outcome(final)
    assert out is not None and out.winners


def test_view_hides_hole_card_and_rng() -> None:
    cfg = BlackjackConfig(seats=2)
    s = RULES.setup(cfg, bytes(16))
    s = RULES.apply(s, Action("bet", 0, amount=10)).state
    s = RULES.apply(s, Action("bet", 1, amount=10)).state
    if s.phase is Phase.PLAYING:
        v = RULES.view(s, 0)
        assert v["dealer"]["hidden"] == 1
        assert len(v["dealer"]["cards"]) == 1
        assert s.dealer[1] not in str(v["dealer"]) or s.dealer[1] == s.dealer[0]
        assert "shoe" not in v and "curse_index" not in v


def test_not_your_turn() -> None:
    s = RULES.setup(BlackjackConfig(seats=2), bytes(16))
    with pytest.raises(EngineError) as e:
        RULES.apply(s, Action("hit", 0))
    assert e.value.code == "NOT_YOUR_TURN"


def test_hand_total_targets() -> None:
    assert hand_total(["AS", "KD"], 21) == (21, True)
    assert hand_total(["AS", "AD"], 25) == (22, True)
    assert hand_total(["AS", "AD"], 21) == (12, True)
    assert hand_total(["9S", "8D", "5C"], 21) == (22, False)


# ------------------------------------------------------------------ a run's fight
@pytest.mark.parametrize("block", range(6))
def test_every_duel_ends_with_the_chips_settled_round_by_round(block: int) -> None:
    """300 fights with every rule a run can set, played by the bots, the player asking the house
    whenever it may."""
    for n in range(block * 50, block * 50 + 50):
        rng = Rng.from_seed(n.to_bytes(16, "big"), "test")
        rivals = 1 + rng.randbelow(2)
        cards = rng.randbelow(4)
        duel = Duel(
            seat=0,
            terms=HouseTerms(
                debt=rng.randbelow(50) * 1000,
                limit=50_000,
                base=1000,
                swaps=rng.randbelow(2),
                gifts=rng.randbelow(2),
                returns=rng.randbelow(2),
                fresh_times=1 + rng.randbelow(2),
                upgraded_over=(None, 50)[rng.randbelow(2)],
                purse=(None, 6000)[rng.randbelow(2)],
            ),
            foe_cards=cards,
            foe_upgraded=rng.randbelow(cards + 1),
            foe_deals=bool(rng.randbelow(2)),
        )
        config = BlackjackConfig(
            seats=1 + rivals,
            events_mode=EventsMode.RANDOM,
            duel=duel,
            seat_chips=(1000, *(800 + 200 * rng.randbelow(3) for _ in range(rivals))),
            min_bet=(10, 50)[rng.randbelow(2)],
            min_bet_doubles_every=(0, 3)[rng.randbelow(2)],
            dealer_offset=3 + rng.randbelow(2),
            limit_moves_every=(0, 2)[rng.randbelow(2)],
        )
        style = STYLES[rng.randbelow(len(STYLES))]
        state = RULES.setup(config, n.to_bytes(16, "big"))
        for _ in range(1000):
            if state.phase is Phase.OVER:
                break
            seat = RULES.pending_seats(state)[0]
            view = RULES.view(state, seat)
            legal = view["you"]["legal"]
            assert legal
            assert RULES.pending_seats(state) == (seat,) or state.phase is Phase.BETTING
            if "swap_cards" in legal and rng.randbelow(2):
                payload: dict[str, Any] | None = {"kind": "swap_cards"}
            elif "take_card" in legal:
                payload = {"kind": "take_card", "index": rng.randbelow(2)}
            elif "ask_card" in legal and rng.randbelow(3) == 0:
                payload = {"kind": "ask_card", "pay": view["you"]["house"]["pay"][-1]}
            else:
                payload = decide(view, style if seat else None)
            assert payload is not None
            assert payload["kind"] in legal
            step = RULES.apply(state, RULES.parse_action(seat, payload))
            check_transition(state, step)
            check_views(step.state)
            state = step.state
        assert state.phase is Phase.OVER
        assert state.round_no <= 10
        assert state.house is not None
        assert 0 <= state.house.debt <= 50_000
        assert state.house.steps == min(10, state.house.counted)
