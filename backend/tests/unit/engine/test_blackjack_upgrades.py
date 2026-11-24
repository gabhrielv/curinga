"""The four 21 cards' upgrades (wave 1 spec §4.1), played from a hand with a "+" id."""

from dataclasses import replace

import pytest

from app.engine.blackjack.events import BUST_INSURANCE, CURSED_CARD, DRUNK_DEALER, MOVING_TARGET
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent, upgraded

R = BlackjackRules()
FILLER = ("2C",) * 60
# seat 0: TS 9S (19), seat 1: TH 9H (19), dealer: 9D 8C (17): both stand and win
QUIET = ("TS", "TH", "9D", "9S", "9H", "8C")


def chaos_table(*hands: tuple[str, ...]) -> BlackjackState:
    config = BlackjackConfig(
        seats=len(hands), total_rounds=3, events_mode=EventsMode.CHOSEN, initial_hands=hands
    )
    return R.setup(config, bytes(16))


def rig(state: BlackjackState, *cards: str) -> BlackjackState:
    """Deal order: seat0, seat1, dealer, seat0, seat1, dealer, then hits."""
    return replace(state, shoe=tuple(cards) + FILLER, shoe_pos=0, curse_index=None)


def act(state: BlackjackState, kind: str, seat: int, **kw: int) -> BlackjackState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def next_round(state: BlackjackState) -> BlackjackState:
    """Both seats bet 10 on a quiet deal and stand: the next round starts, cards played now act."""
    state = rig(state, *QUIET)
    for seat in range(len(state.seats)):
        state = act(state, "bet", seat, amount=10)
    for seat in range(len(state.seats)):
        state = act(state, "stand", seat)
    return state


def illegal(state: BlackjackState, **kw: int) -> str:
    with pytest.raises(EngineError) as err:
        act(state, "play_card", 0, **kw)
    return err.value.code


def test_moving_target_plus_plays_the_chosen_target() -> None:
    s = act(chaos_table((upgraded(MOVING_TARGET),), ()), "play_card", 0, index=0, choice=25)
    assert s.scheduler.pending[0].params == {"target": 25}
    s = next_round(s)
    assert s.round_no == 2 and R.view(s, 0)["target"] == 25


def test_moving_target_plus_needs_a_choice() -> None:
    s = chaos_table((upgraded(MOVING_TARGET),), ())
    assert illegal(s, index=0) == "ILLEGAL_ACTION"
    assert illegal(s, index=0, choice=21) == "ILLEGAL_ACTION"


def test_the_base_card_takes_no_choice() -> None:
    assert illegal(chaos_table((MOVING_TARGET,), ()), index=0, choice=19) == "ILLEGAL_ACTION"


@pytest.mark.parametrize(("choice", "variant"), [(15, "stand_on_15"), (18, "hit_to_18")])
def test_drunk_dealer_plus_plays_the_chosen_variant(choice: int, variant: str) -> None:
    s = act(chaos_table((upgraded(DRUNK_DEALER),), ()), "play_card", 0, index=0, choice=choice)
    assert s.scheduler.pending[0].params == {"variant": variant, "threshold": choice}
    s = next_round(s)
    assert R.view(s, 0)["dealer_threshold"] == choice


def _cursed_hole_card(*, is_upgraded: bool) -> BlackjackState:
    """Seat 0 played the curse; the dealer's hole card (shoe position 5) is the cursed one."""
    curse = ActiveEvent(CURSED_CARD, {}, 0, 3, secret={"offset": 5}, upgraded=is_upgraded)
    s = rig(chaos_table((), ()), "TS", "TH", "9D", "9S", "7H", "8C")
    return replace(s, scheduler=replace(s.scheduler, active=(curse,)), curse_index=5)


def test_cursed_card_plus_pays_its_owner_when_the_dealer_draws_it() -> None:
    s = act(act(_cursed_hole_card(is_upgraded=True), "bet", 0, amount=10), "bet", 1, amount=10)
    # the bonus says the hole card is cursed: nobody sees it before the dealer turns it over
    for seat in (0, 1, None):
        assert "bonus" not in str(R.view(s, seat)["seats"])
    s = act(act(s, "stand", 0), "stand", 1)
    last = s.last_round
    assert last is not None
    # seat 0: 19 beats 17 (+10) and the curse pays one more bet (+10); seat 1: 17 pushes
    assert [o.bonus for o in last.seats] == [10, 0]
    assert last.deltas == (20, 0)
    assert [o["bonus"] for o in R.view(s, 1)["last_round"]["seats"]] == [10, 0]
    assert s.seats[0].curse_bonus == 0  # a new round owes nothing


def test_the_base_cursed_card_pays_nothing_on_the_dealer() -> None:
    s = act(act(_cursed_hole_card(is_upgraded=False), "bet", 0, amount=10), "bet", 1, amount=10)
    s = act(act(s, "stand", 0), "stand", 1)
    assert s.last_round is not None
    assert [o.bonus for o in s.last_round.seats] == [0, 0]
    assert s.last_round.deltas == (10, 0)


def test_bust_insurance_plus_gives_two_uses() -> None:
    s = act(chaos_table((upgraded(BUST_INSURANCE),), ()), "play_card", 0, index=0)
    s = next_round(s)
    assert [seat.insurance_uses for seat in s.seats] == [2, 0]


def test_card_choices_in_the_view() -> None:
    s = chaos_table((upgraded(MOVING_TARGET), CURSED_CARD, upgraded(DRUNK_DEALER)), ())
    assert R.view(s, 0)["you"]["card_choices"] == [[19, 25], [], [18, 15]]
    assert R.view(s, 1)["you"]["card_choices"] == []


def test_parse_action_reads_the_choice_as_an_integer() -> None:
    assert R.parse_action(0, {"kind": "play_card", "index": 1, "choice": 25}) == Action(
        "play_card", 0, index=1, choice=25
    )
    assert R.parse_action(0, {"kind": "play_card", "index": 1}).choice == 0
    for bad in (True, "25", 2.5):
        with pytest.raises(EngineError) as err:
            R.parse_action(0, {"kind": "play_card", "index": 0, "choice": bad})
        assert err.value.code == "ILLEGAL_ACTION"
