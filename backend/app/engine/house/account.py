"""The account of one fight: what I owe, the cards on offer and the ruler (F4 spec §3).

It knows no game. The game says which cards could be played right now (``Playable``) and how many
steps of its own it has counted (``advance``); the account answers with the debt and the hand.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from app.engine.core.rng import Rng, RngState
from app.engine.core.types import EngineError, Fact
from app.engine.events.catalog import Rarity, base_id, is_upgraded, upgraded
from app.engine.house.terms import STEPS, HouseTerms

Playable = Callable[[str], bool]  # could this card be played right now?
Hand = tuple[str, ...]

HOUSE_ACTIONS = ("ask_card", "take_card", "swap_cards")
LOYALTY = 6  # cards asked before a free one
TEN_THOUSAND = 10_000
COUNTED = 99  # a count of cards stops here, should they ever all be free
_RARITIES = (Rarity.COMMON, Rarity.RARE, Rarity.LEGENDARY)


@dataclass(frozen=True, slots=True)
class Account:
    terms: HouseTerms
    deck: tuple[tuple[str, Rarity], ...]  # the game's cards
    debt: int
    asked: int
    steps: int
    head: int  # steps the fight began with: the game counts its own from there
    counted: int  # the game's own count so far
    swaps_left: int
    returns_left: int
    loyal: int | None
    purse: int | None
    rng: RngState
    offer: Hand = ()
    fresh: bool = False  # a card was played in this beat (round, hand or move)


def open_account(
    terms: HouseTerms, seed: bytes, deck: Mapping[str, Rarity]
) -> tuple[Account, Hand]:
    """The account at the start of a fight, and the cards already in hand."""
    rng = Rng.from_seed(seed, "house")
    commons = [(card, 1) for card, rarity in deck.items() if rarity is Rarity.COMMON]
    gifts = draw(rng, commons, terms.gifts)
    head = min(STEPS, terms.steps + terms.free_steps)
    account = Account(
        terms=terms,
        deck=tuple(deck.items()),
        debt=terms.debt,
        asked=terms.asked,
        steps=terms.steps,
        head=head,
        counted=0,
        swaps_left=terms.swaps,
        returns_left=terms.returns,
        loyal=terms.loyal,
        purse=terms.purse,
        rng=rng.snapshot(),
    )
    return _pay_steps(account, head)[0], gifts


# ------------------------------------------------------------------ prices
def price(a: Account) -> int:
    """What the next card costs: re-numbered, then added to, then multiplied, to the nearest 100."""
    nth = a.asked + 1
    if a.loyal is not None and a.loyal >= LOYALTY:
        return 0
    number, add, times, over = nth, 0, 1, 1
    for rule in a.terms.prices:
        if not (rule.first <= nth and (rule.last is None or nth <= rule.last)):
            continue
        if a.steps < rule.after_step or (rule.over and not _owes_over(a, rule.over)):
            continue
        if rule.as_card is not None:
            number = rule.as_card
        add += rule.add
        times, over = times * rule.percent, over * 100
    hundreds = 100 * over
    return (2 * (number * a.terms.base + add) * times + hundreds) // (2 * hundreds) * 100


def _owes_over(a: Account, percent: int) -> bool:
    return a.debt * 100 > a.terms.limit * percent


def _ways_to_pay(a: Account) -> tuple[str, ...]:
    cost = price(a)
    ways = ["debt"] if cost == 0 or a.debt + cost <= a.terms.limit else []
    if a.purse is not None and cost <= a.purse:
        ways.append("fichas")
    return tuple(ways)


def _charged(a: Account, pay: str) -> Account:
    """One more card asked for, and paid for."""
    cost, by_debt, loyal = price(a), pay == "debt", a.loyal
    if loyal is not None:
        loyal = 0 if loyal >= LOYALTY else loyal + 1
    return replace(
        a,
        debt=a.debt + cost if by_debt else a.debt,
        purse=a.purse if by_debt or a.purse is None else a.purse - cost,
        asked=a.asked + 1,
        loyal=loyal,
    )


def in_reach(terms: HouseTerms) -> int:
    """How many cards the debt still allows in a fight that begins like this, if nothing takes any
    of it off."""
    a, _ = open_account(terms, bytes(16), {})
    count = 0
    while count < COUNTED and "debt" in _ways_to_pay(a):
        a, count = _charged(a, "debt"), count + 1
    return count


# ------------------------------------------------------------------ asking
def _pool(a: Account, hand: Sequence[str], *, first: bool, better: bool) -> list[tuple[str, int]]:
    """The cards the house may show, each with its weight: none that is held, as any version."""
    held = {base_id(card) for card in hand}
    weight = dict(zip(_RARITIES, a.terms.weights, strict=True))
    return [
        (upgraded(card) if better else card, weight[rarity])
        for card, rarity in a.deck
        if card not in held
        and weight[rarity] > 0
        and (rarity is Rarity.COMMON or not (first and a.terms.first_common))
    ]


def _next_pool(a: Account, hand: Sequence[str]) -> list[tuple[str, int]]:
    over = a.terms.upgraded_over
    better = over is not None and _owes_over(a, over)
    return _pool(a, hand, first=a.asked == 0, better=better)


def _swap_pool(a: Account, hand: Sequence[str]) -> list[tuple[str, int]]:
    better = is_upgraded(a.offer[0])
    return _pool(a, (*hand, *a.offer), first=a.asked == 1, better=better)


def draw(rng: Rng, pool: Sequence[tuple[str, int]], count: int) -> Hand:
    """``count`` different cards of the pool, by weight."""
    left = list(pool)
    drawn: list[str] = []
    while left and len(drawn) < count:
        drawn.append(left.pop(rng.weighted_index([weight for _, weight in left]))[0])
    return tuple(drawn)


def _show(rng: Rng, pool: Sequence[tuple[str, int]], count: int, playable: Playable) -> Hand:
    """``count`` cards by rarity. If none could be played now, the last gives its place to one
    that could: asking is a decision, never a blank."""
    shown = list(draw(rng, pool, count))
    if not any(playable(card) for card in shown):
        shown[-1:] = draw(rng, [entry for entry in pool if playable(entry[0])], 1)
    return tuple(rng.shuffled(shown))


def refusal(a: Account, hand: Sequence[str], playable: Playable) -> str | None:
    """Why no card can be asked for now: an open "offer", a "full" hand, the "limit", or "none"
    of the cards could be played."""
    if a.offer:
        return "offer"
    if len(hand) >= a.terms.hold:
        return "full"
    if not _ways_to_pay(a):
        return "limit"
    if not any(playable(card) for card, _ in _next_pool(a, hand)):
        return "none"
    return None


def _can_swap(a: Account, hand: Sequence[str], playable: Playable) -> bool:
    if not a.offer or not a.swaps_left:
        return False
    return any(playable(card) for card, _ in _swap_pool(a, hand))


def legal(a: Account, hand: Sequence[str], playable: Playable) -> tuple[str, ...]:
    """The house's actions open to its owner, who is deciding something in the game."""
    if a.offer:
        return ("take_card", "swap_cards") if _can_swap(a, hand, playable) else ("take_card",)
    return ("ask_card",) if refusal(a, hand, playable) is None else ()


def act(
    a: Account,
    kind: str,
    hand: Hand,
    playable: Playable,
    index: int | None = None,
    pay: str = "debt",
) -> tuple[Account, Hand, tuple[Fact, ...]]:
    if kind == "ask_card":
        return _ask(a, hand, playable, pay)
    if kind == "swap_cards":
        return _swap(a, hand, playable)
    if kind == "take_card":
        return _take(a, hand, index)
    raise EngineError("ILLEGAL_ACTION", f"the house does not know {kind}")


def _ask(
    a: Account, hand: Hand, playable: Playable, pay: str
) -> tuple[Account, Hand, tuple[Fact, ...]]:
    why = refusal(a, hand, playable)
    if why is not None:
        raise EngineError("ILLEGAL_ACTION", f"no card can be asked for: {why}")
    if pay not in _ways_to_pay(a):
        raise EngineError("ILLEGAL_ACTION", "this cannot pay for the card")
    rng = Rng.from_state(a.rng)
    cost = price(a)
    offer = _show(rng, _next_pool(a, hand), a.terms.shown, playable)
    a = replace(_charged(a, pay), offer=offer, rng=rng.snapshot())
    data = {"nth": a.asked, "price": cost, "pay": pay, "debt": a.debt}
    return a, hand, (Fact("card_asked", data),)


def _swap(a: Account, hand: Hand, playable: Playable) -> tuple[Account, Hand, tuple[Fact, ...]]:
    if not _can_swap(a, hand, playable):
        raise EngineError("ILLEGAL_ACTION", "these cards cannot be changed")
    rng = Rng.from_state(a.rng)
    offer = _show(rng, _swap_pool(a, hand), a.terms.shown, playable)
    a = replace(a, offer=offer, swaps_left=a.swaps_left - 1, rng=rng.snapshot())
    return a, hand, (Fact("offer_changed"),)


def _take(a: Account, hand: Hand, index: int | None) -> tuple[Account, Hand, tuple[Fact, ...]]:
    if index is None or not 0 <= index < len(a.offer):
        raise EngineError("ILLEGAL_ACTION", "no such card on offer")
    # which card it was stays with its owner until it is played
    return replace(a, offer=()), (*hand, a.offer[index]), (Fact("card_taken"),)


# ------------------------------------------------------------------ the ruler
def _worth(a: Account, step: int, *, fresh: bool) -> int:
    terms = a.terms
    each = terms.step_base[step - 1] + terms.step_per_ten * (a.debt // TEN_THOUSAND)
    return each * terms.step_times[step - 1] * (terms.fresh_times if fresh else 1)


def _pay_steps(a: Account, upto: int) -> tuple[Account, tuple[Fact, ...]]:
    facts = []
    for step in range(a.steps + 1, min(upto, STEPS) + 1):
        paid = min(a.debt, _worth(a, step, fresh=a.fresh))
        a = replace(a, debt=a.debt - paid, steps=step)
        facts.append(Fact("house_step", {"step": step, "paid": paid, "debt": a.debt}))
    return a, tuple(facts)


def advance(a: Account, reached: int) -> tuple[Account, tuple[Fact, ...]]:
    """The game has counted ``reached`` steps of its own. Each pays the first time only."""
    a = replace(a, counted=max(a.counted, reached))
    return _pay_steps(a, a.head + a.counted)


def complete(a: Account) -> tuple[Account, tuple[int, ...], int]:
    """A win gives the steps that were left: what each one paid, and what was over zero. A card
    played in the last beat does not double them: they were not earned in it."""
    each, over = [], 0
    for step in range(a.steps + 1, STEPS + 1):
        worth = _worth(a, step, fresh=False)
        paid = min(a.debt, worth)
        over += worth - paid
        each.append(paid)
        a = replace(a, debt=a.debt - paid, steps=step)
    return a, tuple(each), over


# ------------------------------------------------------------------ what the game tells it
def beat(a: Account) -> Account:
    """A new round, hand or move begins."""
    return replace(a, fresh=False)


def played(a: Account, card_id: str) -> tuple[Account, bool]:
    """Its owner played a card. True when it goes back to the hand."""
    back = a.returns_left > 0
    return replace(a, fresh=True, returns_left=a.returns_left - back), back


def taken_back(now: Account, then: Account) -> Account:
    """A move was taken back: money, steps and cards asked for stay as they are now."""
    return replace(now, fresh=then.fresh, returns_left=then.returns_left)


def _next_step(a: Account) -> int:
    """What the next step of the ruler would take off the debt now."""
    if a.steps == STEPS:
        return 0
    return min(a.debt, _worth(a, a.steps + 1, fresh=a.fresh))


def _cards_by_rarity(a: Account, hand: Sequence[str]) -> list[dict[str, Any]]:
    """Every card of the game, and how often the next one drawn is of each rarity."""
    rarity_of = dict(a.deck)
    weights = dict.fromkeys(_RARITIES, 0)
    for card, weight in _next_pool(a, hand):
        weights[rarity_of[base_id(card)]] += weight
    total = sum(weights.values()) or 1
    return [
        {
            "rarity": rarity.value,
            "percent": round(100 * weights[rarity] / total),
            "cards": [card for card, its in a.deck if its is rarity],
        }
        for rarity in _RARITIES
    ]


def render(
    a: Account, hand: Sequence[str], playable: Playable, *, mine: bool = True
) -> dict[str, Any]:
    """What its owner sees, and nobody else. ``mine``: the game waits for the owner's decision."""
    why = refusal(a, hand, playable) if mine or a.offer else "turn"
    return {
        "debt": a.debt,
        "limit": a.terms.limit,
        "price": price(a),
        "asked": a.asked,
        "steps": a.steps,
        "hold": a.terms.hold,
        "why_not": why,
        "pay": list(_ways_to_pay(a)),
        "purse": a.purse,
        "offer": [{"card_id": card, "playable": playable(card)} for card in a.offer],
        "can_swap": _can_swap(a, hand, playable),
        "next_step": _next_step(a),
        "shown": a.terms.shown,
        "cards": _cards_by_rarity(a, hand),
    }
