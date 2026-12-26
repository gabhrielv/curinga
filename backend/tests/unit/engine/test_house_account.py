"""The house's account in a run's fight: prices, offers and the ruler (F4 spec §3)."""

from collections.abc import Callable, Sequence
from dataclasses import replace

import pytest

from app.engine.core.types import EngineError
from app.engine.events.catalog import Rarity, base_id, is_upgraded
from app.engine.house import (
    Account,
    HouseTerms,
    PriceRule,
    act,
    advance,
    beat,
    complete,
    in_reach,
    legal,
    open_account,
    played,
    price,
    refusal,
    render,
    taken_back,
)

C, R, L = Rarity.COMMON, Rarity.RARE, Rarity.LEGENDARY
DECK = {
    "g.a": C, "g.b": C, "g.c": C, "g.d": C, "g.e": C,
    "g.f": R, "g.g": R, "g.h": R, "g.i": R,
    "g.j": L,
}  # fmt: skip
SEED = bytes(range(16))
Hand = tuple[str, ...]


def anything(card_id: str) -> bool:
    return True


def nothing(card_id: str) -> bool:
    return False


def only(*ids: str) -> Callable[[str], bool]:
    return lambda card_id: base_id(card_id) in ids


def terms(debt: int = 0, limit: int = 50_000, base: int = 1000, **more: object) -> HouseTerms:
    return replace(HouseTerms(debt=debt, limit=limit, base=base), **more)


def account(debt: int = 0, limit: int = 50_000, base: int = 1000, **more: object) -> Account:
    return open_account(terms(debt, limit, base, **more), SEED, DECK)[0]


def ask(a: Account, hand: Hand = (), pay: str = "debt") -> Account:
    return act(a, "ask_card", hand, anything, pay=pay)[0]


def ask_and_take(a: Account, hand: Hand = ()) -> tuple[Account, Hand]:
    a, hand, _ = act(ask(a, hand), "take_card", hand, anything, index=0)
    return a, hand


def prices(a: Account, count: int) -> list[int]:
    out = []
    for _ in range(count):
        out.append(price(a))
        a, _ = ask_and_take(a)
    return out


def paid(facts: Sequence[object]) -> list[int]:
    return [f.data["paid"] for f in facts if f.name == "house_step"]  # type: ignore[attr-defined]


# ------------------------------------------------------------------ prices
def test_the_nth_card_costs_n_times_the_base() -> None:
    assert prices(account(base=1500), 4) == [1500, 3000, 4500, 6000]


def test_rules_apply_as_card_then_add_then_percent() -> None:
    rules = (PriceRule(percent=150), PriceRule(first=1, last=1, add=500))
    assert prices(account(prices=rules), 2) == [2300, 3000]  # 2250 rounds up


def test_a_card_may_be_priced_as_another() -> None:
    rules = (PriceRule(first=2, last=2, as_card=1),)
    assert prices(account(prices=rules), 3) == [1000, 1000, 3000]


def test_a_free_card_still_counts_in_the_numbering() -> None:
    assert prices(account(prices=(PriceRule(first=1, last=1, percent=0),)), 2) == [0, 2000]


@pytest.mark.parametrize(("debt", "cost"), [(25_000, 1000), (25_100, 500)])
def test_over_is_strictly_more_than_its_share(debt: int, cost: int) -> None:
    assert price(account(debt, prices=(PriceRule(percent=50, over=50),))) == cost


@pytest.mark.parametrize(("steps", "cost"), [(4, 1000), (5, 500)])
def test_a_rule_may_wait_for_a_step(steps: int, cost: int) -> None:
    a, _ = advance(account(prices=(PriceRule(percent=50, after_step=5),)), steps)
    assert price(a) == cost


def test_the_seventh_card_is_free_for_a_loyal_customer() -> None:
    a = account(loyal=5)
    assert prices(a, 3) == [1000, 0, 3000]  # the 6th paid, the 7th free, and it starts over
    a, _ = ask_and_take(a)
    a, _ = ask_and_take(a)
    assert a.loyal == 0


# ------------------------------------------------------------------ asking
def test_an_ask_may_reach_the_limit_and_never_pass_it() -> None:
    assert ask(account(49_000)).debt == 50_000
    over = account(49_500)
    assert refusal(over, (), anything) == "limit"
    with pytest.raises(EngineError) as refused:
        ask(over)
    assert refused.value.code == "ILLEGAL_ACTION"


def test_how_many_cards_the_debt_leaves_in_reach() -> None:
    assert in_reach(terms(limit=10_000)) == 4  # 1,000 + 2,000 + 3,000 + 4,000
    assert in_reach(terms(debt=1, limit=10_000)) == 3
    assert in_reach(terms(debt=10_000, limit=10_000)) == 0
    assert in_reach(terms(limit=10_000, asked=2)) == 2  # the 3rd and the 4th
    free = PriceRule(last=2, percent=0)
    assert in_reach(terms(debt=10_000, limit=10_000, prices=(free,))) == 2
    assert in_reach(terms(debt=12_000, limit=10_000, prices=(PriceRule(percent=0),))) == 99


def test_what_is_in_reach_is_what_asking_card_after_card_allows() -> None:
    for more in ({}, {"loyal": 3}, {"prices": (PriceRule(first=3, add=700),)}):
        a, count = account(20_000, 41_000, 1500, **more), 0
        while refusal(a, (), anything) is None:
            a, count = replace(ask(a), offer=()), count + 1
        assert in_reach(a.terms) == count > 0


def test_a_free_card_may_be_asked_at_the_limit_and_above_it() -> None:
    free = (PriceRule(first=1, last=1, percent=0),)
    assert ask(account(50_000, prices=free)).debt == 50_000
    assert ask(account(52_000, prices=free)).debt == 52_000  # the limit fell under the debt


def test_the_offer_is_paid_once_and_taken_once() -> None:
    a = ask(account())
    assert (a.debt, a.asked, len(a.offer)) == (1000, 1, 2)
    kept = a.offer[1]
    after, hand, facts = act(a, "take_card", ("g.z",), anything, index=1)
    assert (hand, after.offer, after.debt) == (("g.z", kept), (), 1000)
    assert all(kept not in str(f.data) for f in facts if f.public)
    with pytest.raises(EngineError):
        act(after, "take_card", hand, anything, index=0)


@pytest.mark.parametrize("index", [None, -1, 2])
def test_only_a_card_on_offer_can_be_taken(index: int | None) -> None:
    with pytest.raises(EngineError):
        act(ask(account()), "take_card", (), anything, index=index)


def test_an_open_offer_refuses_another_ask() -> None:
    a = ask(account())
    assert refusal(a, (), anything) == "offer"
    assert legal(a, (), anything) == ("take_card",)


def test_a_full_hand_refuses() -> None:
    hand = ("g.a", "g.b", "g.c")
    assert refusal(account(), hand, anything) == "full"
    assert refusal(account(hold=4), hand, anything) is None


def test_nothing_playable_refuses_and_charges_nothing() -> None:
    a = account()
    assert refusal(a, (), nothing) == "none"
    assert legal(a, (), nothing) == ()
    with pytest.raises(EngineError):
        act(a, "ask_card", (), nothing)


def test_the_one_playable_card_is_always_on_offer() -> None:
    for seed in range(40):
        a, _ = open_account(terms(), bytes([seed]) * 16, DECK)
        assert "g.j" in act(a, "ask_card", (), only("g.j"))[0].offer


def test_the_house_may_show_three() -> None:
    assert len(set(ask(account(shown=3)).offer)) == 3


def test_a_swap_changes_both_cards_once() -> None:
    a = ask(account(swaps=1))
    assert legal(a, (), anything) == ("take_card", "swap_cards")
    swapped, hand, _ = act(a, "swap_cards", (), anything)
    assert not set(swapped.offer) & set(a.offer)
    assert (swapped.debt, swapped.asked, hand) == (a.debt, a.asked, ())
    assert legal(swapped, (), anything) == ("take_card",)
    with pytest.raises(EngineError):
        act(swapped, "swap_cards", (), anything)


def test_a_swap_needs_another_playable_card() -> None:
    a, _, _ = act(account(swaps=1), "ask_card", (), only("g.j"))
    assert legal(a, (), only("g.j")) == ("take_card",)


def test_an_upgraded_offer_is_judged_as_upgraded() -> None:
    seen: list[str] = []

    def spy(card_id: str) -> bool:
        seen.append(card_id)
        return True

    a, _, _ = act(account(26_000, upgraded_over=50), "ask_card", (), spy)
    assert all(map(is_upgraded, a.offer))
    assert all(map(is_upgraded, seen))
    assert not any(map(is_upgraded, ask(account(25_000, upgraded_over=50)).offer))


def test_the_first_offer_may_have_only_common_cards() -> None:
    a = account(first_common=True, shown=3)
    first = ask(a)
    assert all(DECK[card] is C for card in first.offer)
    rares = 0
    for seed in range(30):
        b, _ = open_account(terms(first_common=True), bytes([seed]) * 16, DECK)
        b, _ = ask_and_take(b)
        rares += any(DECK[card] is not C for card in ask(b).offer)
    assert rares > 5  # the second offer has them all


def test_weights_move_what_is_shown() -> None:
    assert all(DECK[card] is R for card in ask(account(weights=(0, 1, 0))).offer)


def test_a_gift_is_a_common_card_that_does_not_count() -> None:
    a, hand = open_account(terms(gifts=1), SEED, DECK)
    assert len(hand) == 1
    assert DECK[hand[0]] is C
    assert (a.asked, a.debt, price(a)) == (0, 0, 1000)


# ------------------------------------------------------------------ paying with Fichas
def test_paying_with_fichas_leaves_the_debt() -> None:
    a = account(50_000, purse=1500)
    assert refusal(a, (), anything) is None  # the limit does not stop Fichas
    after = ask(a, pay="fichas")
    assert (after.debt, after.purse, after.asked) == (50_000, 500, 1)
    with pytest.raises(EngineError):
        ask(a, pay="debt")
    with pytest.raises(EngineError):
        ask(account(purse=900), pay="fichas")
    with pytest.raises(EngineError):
        ask(account(), pay="fichas")  # no deal, no Fichas in the fight
    with pytest.raises(EngineError):
        ask(account(), pay="beans")


# ------------------------------------------------------------------ the ruler
def test_a_step_pays_the_first_time_only() -> None:
    a, facts = advance(account(20_000), 3)
    assert (a.debt, a.steps, paid(facts)) == (17_000, 3, [1000, 1000, 1000])
    a, facts = advance(a, 2)
    assert (a.debt, a.steps, paid(facts)) == (17_000, 3, [])
    a, _ = advance(a, 5)
    assert (a.debt, a.steps) == (15_000, 5)
    a, _ = advance(a, 40)
    assert (a.debt, a.steps) == (10_000, 10)


def test_step_worth() -> None:
    rich = account(34_000, step_base=(1200,) * 10, step_times=(2,) * 10, step_per_ten=100)
    assert advance(rich, 1)[0].debt == 34_000 - (1200 + 300) * 2
    fresh, _ = played(replace(rich, terms=replace(rich.terms, fresh_times=2)), "g.a")
    assert advance(fresh, 1)[0].debt == 34_000 - (1200 + 300) * 4
    assert advance(beat(fresh), 1)[0].debt == 34_000 - (1200 + 300) * 2


def test_a_step_that_pays_nothing_pays_nothing() -> None:
    a, facts = advance(account(34_000, step_times=(0, *(1,) * 9), step_per_ten=100), 2)
    assert paid(facts) == [0, 1300]
    assert a.steps == 2


def test_debt_stops_at_zero() -> None:
    a, facts = advance(account(1500), 3)
    assert (a.debt, paid(facts)) == (0, [1000, 500, 0])


def test_steps_given_at_the_start_are_paid_then() -> None:
    a = account(20_000, free_steps=1)
    assert (a.debt, a.steps) == (19_000, 1)
    assert advance(a, 1)[0].steps == 2  # the game's first step is the second


def test_complete_pays_the_steps_left_and_says_what_was_over() -> None:
    a, _ = advance(account(7000), 3)
    done, each, over = complete(a)
    assert (a.debt, done.debt, done.steps) == (4000, 0, 10)
    assert (each, over) == ((1000, 1000, 1000, 1000, 0, 0, 0), 3000)


def test_a_card_does_not_double_the_steps_a_win_gives() -> None:
    a, _ = played(account(50_000, fresh_times=2), "g.a")
    assert complete(a)[0].debt == 40_000


def test_a_replay_goes_on_from_its_steps_and_its_numbering() -> None:
    a = account(20_000, steps=4, asked=2)
    assert (a.debt, price(a)) == (20_000, 3000)
    a, facts = advance(a, 1)
    assert (a.steps, [f.data["step"] for f in facts]) == (5, [5])


# ------------------------------------------------------------------ playing and taking back
def test_the_first_card_played_may_come_back() -> None:
    a, back = played(account(returns=1), "g.a")
    assert back
    a, back = played(a, "g.a")
    assert not back


def test_a_takeback_keeps_money_steps_and_offer_and_gives_back_the_return() -> None:
    before = account(20_000, returns=1)
    now, _ = ask_and_take(before)
    now, _ = played(now, "g.a")
    now, _ = advance(now, 2)
    back = taken_back(now, before)
    assert (back.debt, back.asked, back.steps, back.rng) == (now.debt, 1, 2, now.rng)
    assert (back.returns_left, back.fresh) == (1, False)


# ------------------------------------------------------------------ what its owner sees
def test_what_the_owner_sees() -> None:
    a = account(26_000, swaps=1, purse=700)
    seen = render(a, ("g.a",), anything)
    assert seen == {
        "debt": 26_000, "limit": 50_000, "price": 1000, "asked": 0, "steps": 0, "hold": 3,
        "why_not": None, "pay": ["debt"], "purse": 700, "offer": [], "can_swap": False,
        "next_step": 1000, "shown": 2,
        "cards": [
            {"rarity": "common", "percent": 65, "cards": ["g.a", "g.b", "g.c", "g.d", "g.e"]},
            {"rarity": "rare", "percent": 32, "cards": ["g.f", "g.g", "g.h", "g.i"]},
            {"rarity": "legendary", "percent": 3, "cards": ["g.j"]},
        ],
    }  # fmt: skip
    opened = render(ask(a), (), only("g.a", "g.b", "g.c", "g.d", "g.e"))
    assert opened["why_not"] == "offer"
    assert opened["can_swap"] is True
    assert [o["playable"] for o in opened["offer"]] == [
        DECK[o["card_id"]] is C for o in opened["offer"]
    ]
    assert render(a, (), anything, mine=False)["why_not"] == "turn"


def often(a: Account, hand: Hand = ()) -> list[int]:
    return [group["percent"] for group in render(a, hand, anything)["cards"]]


def test_the_odds_shown_are_of_the_next_card_the_house_would_draw() -> None:
    # five common cards of 60, four rare of 30 and one legendary of 10
    assert often(account()) == [70, 28, 2]
    assert often(account(), ("g.j", "g.f+")) == [77, 23, 0]  # what I hold cannot come
    assert often(account(first_common=True)) == [100, 0, 0]
    assert often(ask_and_take(account(first_common=True))[0]) == [70, 28, 2]
    assert often(account(weights=(0, 0, 1))) == [0, 0, 100]
    assert often(account(weights=(0, 0, 1)), ("g.j",)) == [0, 0, 0]


def test_the_next_step_says_what_it_would_take_off_now() -> None:
    def worth(a: Account) -> int:
        seen: int = render(a, (), anything)["next_step"]
        return seen

    assert worth(account(400)) == 400  # never more than there is
    assert worth(account(20_000, step_per_ten=500)) == 2000
    a = account(20_000, fresh_times=2)
    assert worth(a) == 1000
    assert worth(played(a, "g.a")[0]) == 2000
    assert worth(account(20_000, free_steps=10)) == 0  # the ruler is done


def test_terms_are_checked() -> None:
    for bad in (
        {"debt": -1}, {"limit": 0}, {"base": 0}, {"shown": 0}, {"weights": (0, 0, 0)},
        {"step_base": (1000,) * 9}, {"step_times": (1,) * 11}, {"steps": 11}, {"asked": -1},
    ):  # fmt: skip
        with pytest.raises(ValueError):
            replace(terms(), **bad)
