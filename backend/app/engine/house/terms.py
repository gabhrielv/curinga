"""The terms of a run's fight: plain numbers, computed by the run from its deals and creditor.

The house never knows which deal moved a number, and no game knows a term by its deal's name.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.engine.core.types import SeatId
from app.engine.events.hand import HAND_LIMIT

STEPS = 10  # the ruler: a win completes it


@dataclass(frozen=True, slots=True)
class PriceRule:
    """One change to what cards cost, for the cards of the fight numbered ``first`` to ``last``."""

    first: int = 1
    last: int | None = None
    as_card: int | None = None  # priced as this card of the fight instead
    add: int = 0
    percent: int = 100  # 0 = free
    over: int = 0  # only while the debt is above this % of the limit
    after_step: int = 0  # only once this many steps are done


@dataclass(frozen=True, slots=True)
class HouseTerms:
    debt: int
    limit: int
    base: int  # the n-th card costs n times this
    prices: tuple[PriceRule, ...] = ()
    shown: int = 2  # cards on offer, one of which is kept
    swaps: int = 0  # offers that may be changed for another in this fight
    hold: int = 3  # unplayed cards in hand
    weights: tuple[int, int, int] = (60, 30, 10)  # of each common, rare and legendary card
    first_common: bool = False  # the fight's first offer has only common cards
    upgraded_over: int | None = None  # above this % of the limit, cards come upgraded
    gifts: int = 0  # common cards already in hand
    returns: int = 0  # the first cards played that go back to the hand
    step_base: tuple[int, ...] = (1000,) * STEPS
    step_times: tuple[int, ...] = (1,) * STEPS  # 0 = this step pays nothing
    step_per_ten: int = 0  # more per step for each 10,000 owed
    fresh_times: int = 1  # what a step is worth in the beat a card was played
    free_steps: int = 0  # steps given, and paid, at the start
    asked: int = 0  # cards already asked for: a boss played again goes on counting
    steps: int = 0  # steps already paid, likewise
    loyal: int | None = None  # cards asked in the run since the last free one (None: no such deal)
    purse: int | None = None  # Fichas that may pay for cards (None: only the debt pays)

    def __post_init__(self) -> None:
        if self.debt < 0 or self.limit <= 0 or self.base <= 0:
            raise ValueError("the debt starts at zero or more, the limit and the base above it")
        if self.shown < 1 or self.asked < 0 or not 0 <= self.steps <= STEPS:
            raise ValueError("the house shows a card at least, and counts from zero")
        if min(self.weights) < 0 or sum(self.weights) <= 0:
            raise ValueError("the weights must leave some card to draw")
        if len(self.step_base) != STEPS or len(self.step_times) != STEPS:
            raise ValueError(f"the ruler has {STEPS} steps")


@dataclass(frozen=True, slots=True)
class Duel:
    """A run's fight as a game sees it: whose account it is, and what the others hold."""

    seat: SeatId
    terms: HouseTerms
    foe_cards: int = 0  # cards each other seat starts with, drawn by rarity
    foe_upgraded: int = 0  # how many of those are upgraded
    foe_deals: bool = False  # a boss gets more, at the rooms' rhythm, as I always do

    def __post_init__(self) -> None:
        if not 0 <= self.foe_upgraded <= self.foe_cards <= HAND_LIMIT:
            raise ValueError(f"an opponent holds at most {HAND_LIMIT} cards")

    def deals_to(self, seat: SeatId) -> bool:
        """Who gets a card when the game deals them."""
        return seat == self.seat or self.foe_deals

    def most(self, seat: SeatId) -> int:
        """The unplayed cards this seat may hold: a full hand is dealt none."""
        return self.terms.hold if seat == self.seat else HAND_LIMIT
