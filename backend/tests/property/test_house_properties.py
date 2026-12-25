"""Whatever is asked, taken, swapped, played and scored, the house's account stays honest."""

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.events.catalog import Rarity, base_id
from app.engine.house import (
    HouseTerms,
    PriceRule,
    act,
    advance,
    beat,
    complete,
    legal,
    open_account,
    played,
    render,
)

RARITIES = [Rarity.COMMON] * 5 + [Rarity.RARE] * 4 + [Rarity.LEGENDARY]
DECK = {f"g.{i}": rarity for i, rarity in enumerate(RARITIES)}
IDS = sorted(DECK)

rules = st.builds(
    PriceRule,
    first=st.integers(1, 4),
    last=st.none() | st.integers(4, 9),
    as_card=st.none() | st.integers(1, 3),
    add=st.sampled_from([0, 500, 1000]),
    percent=st.sampled_from([0, 50, 100, 150]),
    over=st.sampled_from([0, 50, 80]),
    after_step=st.sampled_from([0, 5]),
)
house_terms = st.builds(
    HouseTerms,
    debt=st.integers(0, 500).map(lambda n: n * 100),
    limit=st.just(50_000),
    base=st.sampled_from([1000, 1500, 2000]),
    prices=st.lists(rules, max_size=4).map(tuple),
    shown=st.integers(2, 3),
    swaps=st.integers(0, 1),
    hold=st.integers(2, 4),
    first_common=st.booleans(),
    upgraded_over=st.sampled_from([None, 50, 80]),
    gifts=st.integers(0, 1),
    returns=st.integers(0, 1),
    step_per_ten=st.sampled_from([0, 100]),
    fresh_times=st.integers(1, 2),
    free_steps=st.integers(0, 1),
    loyal=st.none() | st.integers(0, 6),
)


@settings(max_examples=500, deadline=None)
@given(terms=house_terms, seed=st.binary(min_size=16, max_size=16), data=st.data())
def test_any_sequence_keeps_the_account_honest(
    terms: HouseTerms, seed: bytes, data: st.DataObject
) -> None:
    a, hand = open_account(terms, seed, DECK)
    again, _ = open_account(terms, seed, DECK)
    assert a == again
    reached = 0
    for _ in range(data.draw(st.integers(1, 25))):
        good = data.draw(st.sets(st.sampled_from(IDS)))

        def playable(card: str, good: set[str] = good) -> bool:
            return base_id(card) in good

        kinds = legal(a, hand, playable)
        kind = data.draw(st.sampled_from([*kinds, "step", "beat", "play"]))
        before = a
        if kind == "step":
            reached += data.draw(st.integers(0, 3))
            a, _ = advance(a, reached)
            assert a.debt <= before.debt
            assert a.steps >= before.steps
        elif kind == "beat":
            a = beat(a)
        elif kind == "play":
            if hand and not a.offer:
                a, back = played(a, hand[0])
                hand = hand if back else hand[1:]
        else:
            index = data.draw(st.integers(0, len(a.offer) - 1)) if kind == "take_card" else None
            a, hand, _ = act(a, kind, hand, playable, index=index)
            held = hand if index is None else hand[:-1]
            same, _, _ = act(before, kind, held, playable, index=index)
            assert same == a  # the same decision from the same account shows the same cards
            if kind != "take_card":
                shown = [base_id(card) for card in a.offer]
                assert len(set(shown)) == len(shown)
                # a change shows what is left when the first offer's common cards run out
                fewest = terms.shown if kind == "ask_card" else 1
                assert fewest <= len(shown) <= terms.shown
                assert not set(shown) & {base_id(card) for card in hand}
                assert any(playable(card) for card in a.offer)
        assert 0 <= a.debt <= terms.limit
        assert len(hand) <= max(terms.hold, terms.gifts)
        assert 0 <= a.steps <= 10
        render(a, hand, playable)
    done, each, over = complete(a)
    assert done.steps == 10
    assert a.debt - done.debt == sum(each)
    assert over >= 0
    assert over == 0 or done.debt == 0
