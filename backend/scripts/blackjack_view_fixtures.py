"""Real server views for the 21 table's tests (frontend/src/games/blackjack/fixtures/views.json).

Every path the engine table stages is played here on the real engine, and the views one seat
receives after each action are written down: the table is tested on exactly what the server
sends. Run from backend/:

    uv run python -m scripts.blackjack_view_fixtures [--check]

``--check`` fails when the file on disk differs from what the engine produces now.

The file maps each scenario's name to ``{"about", "seat", "steps", "views"}``: ``views[i]`` is what
``seat`` receives after ``steps[i]`` (``"start"``, then ``"<seat>:<kind>"``, with the amount of a
``bet``, the card of a ``play_card`` and the index of a ``discard_card``, e.g. ``"2:bet:50"``,
``"0:play_card:blackjack.bust_insurance"`` or ``"2:discard_card:0"``).

The states are pinned: the next cards of the shoe (swapped in from later in the same shoe, so the
shoe keeps its cards), the stacks, the chaos hands and the scheduler's events are set, so no seed
has to be searched. The bots play their own ``decide()``; my seat plays the moves a scenario
names, then ``decide()`` too.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any, cast

from app.engine.blackjack.cards import points
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    CURSED_CARD,
    DRUNK_DEALER,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
)
from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import (
    Action,
    ActionKind,
    BlackjackConfig,
    BlackjackState,
    EventsMode,
    Phase,
)
from app.engine.bots.blackjack import decide
from app.engine.catalog import WAVE1_CATALOG
from app.engine.events.catalog import ActiveEvent
from app.engine.events.draft import DraftState

OUT = Path(__file__).resolve().parents[2] / "frontend/src/games/blackjack/fixtures/views.json"
R = BlackjackRules()
# The wave 1 cards are out of the rooms' catalog until the table plan's flip; their scenarios
# play on the wave's.
WAVE = BlackjackRules(WAVE1_CATALOG)
SEED = bytes(16)
ME = 2  # I am seat 2 of 6 unless a scenario says otherwise

# The others' hands when they only need to stand: hard 17 to 19, no pair a bot splits.
STAND = ("JS 8H", "QC 9D", "KD 7C", "TH 8S", "JH 9S", "QD 7H")


class Game:
    """One scenario: a state, the seat whose views are recorded, and the views so far."""

    def __init__(self, state: BlackjackState, seat: int, rules: BlackjackRules = R) -> None:
        self.state = state
        self.seat = seat
        self.rules = rules
        self.steps: list[str] = ["start"]
        self.views: list[dict[str, Any]] = [rules.view(state, seat)]

    # ------------------------------------------------------------- actions
    def act(
        self,
        seat: int,
        kind: str,
        *,
        amount: int = 0,
        index: int = 0,
        choice: int = 0,
        hand: int = -1,
    ) -> Game:
        step = f"{seat}:{kind}"
        if kind == "bet":
            step += f":{amount}"
        elif kind == "play_card":
            step += f":{self.state.seats[seat].chaos_hand[index]}"
            step += f":choice={choice}" if choice else ""
            step += f":hand={hand}" if hand != -1 else ""
        elif kind == "discard_card":
            step += f":{index}"
        action = Action(
            cast(ActionKind, kind), seat, amount=amount, index=index, choice=choice, hand=hand
        )
        self.state = self.rules.apply(self.state, action).state
        self.steps.append(step)
        self.views.append(self.rules.view(self.state, self.seat))
        return self

    def bot(self, seat: int) -> Game:
        """``seat`` does what its bot decides from its own view."""
        payload = decide(self.rules.view(self.state, seat))
        assert payload is not None, f"seat {seat} has nothing to do"
        kind = payload.pop("kind")
        return self.act(seat, kind, **payload)

    # ------------------------------------------------------------- pinning
    def pin(self, cards: str) -> Game:
        """The next cards of the shoe, in order (deal order: each seat's first card, the
        dealer's upcard, each seat's second card, the hole card, then the draws). A card whose
        copies are all dealt already is taken in another suit, or as another card of its value."""
        shoe = list(self.state.shoe)
        pos = self.state.shoe_pos
        for offset, card in enumerate(cards.split()):
            at = pos + offset
            later = shoe[at:]
            if card in later:  # a later copy of the same card
                found = at + later.index(card)
            else:  # every copy is gone: the same rank, else the same value
                same = [i for i, c in enumerate(later) if c[0] == card[0]]
                same = same or [i for i, c in enumerate(later) if points(c) == points(card)]
                found = at + same[0]
            shoe[at], shoe[found] = shoe[found], shoe[at]
        self.state = replace(self.state, shoe=tuple(shoe))
        return self

    def curse(self, offset: int) -> Game:
        """The cursed card sits ``offset`` cards after the next one (0: the next card)."""
        self.state = replace(self.state, curse_index=self.state.shoe_pos + offset)
        return self

    # --------------------------------------------------------------- rounds
    def bets(self, bets: Sequence[int] = ()) -> Game:
        """The betting phase: the others first, in seat order (a bot plays a chaos card first
        when its bot wants to), then me. ``bets[seat]`` pins a seat's bet; without it the seat
        bets what its bot decides."""
        others = [s for s in range(len(self.state.seats)) if s != self.seat]
        for seat in [*others, self.seat]:
            if self.state.phase is not Phase.BETTING or self.state.seats[seat].eliminated:
                continue
            if seat != self.seat:
                while "play_card" in self.rules.legal_actions(self.state, seat):
                    payload = decide(self.rules.view(self.state, seat))
                    if payload is None or payload["kind"] != "play_card":
                        break
                    self.bot(seat)
            if seat < len(bets):
                self.act(seat, "bet", amount=bets[seat])
            else:
                self.bot(seat)
        return self

    def play(self, moves: str = "") -> Game:
        """The playing phase to the round's end: my seat makes ``moves`` (space-separated kinds)
        on its turns, then plays its bot; the others play their bots."""
        mine = moves.split()
        while self.state.phase is Phase.PLAYING:
            turn = self.state.turn
            assert turn is not None
            if turn[0] == self.seat and mine:
                kind, *answers = mine.pop(0).split(":")  # e.g. "play_card:index=1:choice=19"
                pairs = (answer.split("=") for answer in answers)
                self.act(self.seat, kind, **{name: int(value) for name, value in pairs})
            else:
                self.bot(turn[0])
        assert not mine, f"moves left over: {mine}"
        return self

    def round(self, cards: str, bets: Sequence[int] = (), moves: str = "") -> Game:
        return self.pin(cards).bets(bets).play(moves)

    def discard(self, index: int = 0) -> Game:
        for seat in range(len(self.state.seats)):
            if self.state.seats[seat].pending_discard:
                if seat == self.seat:
                    self.act(seat, "discard_card", index=index)
                else:
                    self.bot(seat)
        return self


def order(hands: Sequence[str], dealer: str, then: str = "") -> str:
    """The shoe for one round: ``hands[seat]`` is each live seat's two cards (``""`` for an
    eliminated seat), ``dealer`` the upcard and the hole card, ``then`` the draws in order. A
    hand of one card is a Curinga's: the joker is its first card, dealt without the shoe."""
    pairs = [h.split() for h in hands if h]
    up, hole = dealer.split()
    first = [p[0] for p in pairs if len(p) == 2]
    second = [p[-1] for p in pairs]
    return " ".join([*first, up, *second, hole, *then.split()])


def table(mine: str, dealer: str, then: str = "", seats: int = 6, me: int = ME) -> str:
    """``order`` with my hand at ``me`` and the others standing."""
    others = iter(STAND)
    hands = [mine if s == me else next(others) for s in range(seats)]
    return order(hands, dealer, then)


def deal(
    seats: int = 6,
    me: int = ME,
    shoe: str = "",
    bets: Sequence[int] = (),
    chips: Sequence[int] | None = None,
    events: Sequence[ActiveEvent] = (),
    pending: Sequence[ActiveEvent] = (),
    hands: Sequence[Sequence[str]] = (),
    *,
    mode: EventsMode = EventsMode.RANDOM,
    rounds: int = 10,
    round_no: int = 1,
    draft_turn: int = 0,
    insured: Sequence[int] = (),
    rules: BlackjackRules = R,
) -> Game:
    """Round ``round_no`` of a match of ``seats`` seen by ``me``. Pinned: the next cards of the
    shoe, each seat's chips and chaos hand, the scheduler's active and announced events (and
    no other draws: the pool is emptied) and, with ``draft_turn``, the boundary that reveals the
    Draft. ``insured`` seats hold one bust insurance. With ``bets`` the betting phase is played."""
    config = BlackjackConfig(
        seats=seats,
        total_rounds=rounds,
        events_mode=mode,
        initial_hands=tuple(tuple(h) for h in hands) if hands else (),
    )
    state = rules.setup(config, SEED)
    stacks = chips or [config.starting_chips] * seats
    state = replace(
        state,
        round_no=round_no,
        seats=tuple(
            replace(
                s,
                chips=stacks[s.seat],
                eliminated=stacks[s.seat] < config.min_bet,
                insurance_uses=1 if s.seat in insured else 0,
                insurance_granted=s.seat in insured,
            )
            for s in state.seats
        ),
        scheduler=replace(state.scheduler, pool=(), active=tuple(events), pending=tuple(pending)),
    )
    if draft_turn:
        state = replace(state, draft=DraftState(turn=draft_turn))
    game = Game(state, me, rules)
    if shoe:
        game.pin(shoe)
    if bets:
        game.bets(bets)
    return game


def event(card_id: str, remaining: int, owner: int | None = None, **params: Any) -> ActiveEvent:
    """An event as the scheduler holds it; a cursed card that activates sits 5 cards on."""
    secret = {"offset": 5} if card_id == CURSED_CARD else {}
    return ActiveEvent(card_id, params, owner, remaining, secret)


# ------------------------------------------------------------------ my actions
def _mine(cards: str, dealer: str, then: str, moves: str, bet: int = 50) -> Game:
    """One round where I hold ``cards`` and make ``moves``; the others stand."""
    bets = [50] * 6
    bets[ME] = bet
    return deal(shoe=table(cards, dealer, then), bets=bets).play(moves)


def _streak(wins: int) -> Game:
    game = deal()
    for _ in range(wins):  # T+9 stands on 19 against the dealer's 17
        game.round(table("TS 9D", "TC 7H"), moves="stand")
    return game


# ------------------------------------------------------------------ the dealer
def _all_resolved_at_deal() -> Game:
    naturals = ("AS KH", "AH QD", "AD JC", "AC TH", "AS QS", "AH KD")
    return deal(shoe=order(naturals, "TC 7H"), bets=[50] * 6)


# ------------------------------------------------------------------ the others
def _others() -> Game:
    """Seat 0 hits a 12 to 19, seat 1 doubles an 11 to 20, I stand, seat 3 hits a 16 and busts,
    seat 4 splits its eights (18 and 17), seat 5 stands; the dealer shows a 9."""
    hands = ("TS 2H", "5C 6D", "TH 9D", "TD 6C", "8S 8H", "TC 8D")
    return deal(shoe=order(hands, "9H 8C", "7C 9S TH TD 9C"), bets=[50] * 6).play("stand")


# ------------------------------------------------------------------ events
def _activation(card_id: str, mine: str, dealer: str, then: str = "", **params: Any) -> Game:
    """Round 1 with the event announced, round 2 under it, round 3 after it expired."""
    game = deal(pending=[event(card_id, 1, **params)])
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    game.round(table(mine, dealer, then))
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game


def _cursed_to_me() -> Game:
    game = deal(events=[event(CURSED_CARD, 3)], shoe=table("9S 3D", "TC 7H", "7S"))
    return game.curse(14).bets([50] * 6).play("hit stand")


def _cursed_to_dealer() -> Game:
    game = deal(events=[event(CURSED_CARD, 3)], shoe=table("TS 9D", "TC 7H"))
    return game.curse(13).bets([50] * 6).play("stand")  # the hole card


def _cursed_split() -> Game:
    game = deal(events=[event(CURSED_CARD, 3)], shoe=table("8S 8H", "TC 7H", "TD 9S"))
    return game.curse(2).bets([50] * 6).play("split stand stand")


def _insurance_granted() -> Game:
    game = deal(pending=[event(BUST_INSURANCE, 0)])
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game.round(table("TS 5D", "TC 7H", "9S"), moves="hit use_insurance stand")


def _two_active_one_queued() -> Game:
    active = [event(DRUNK_DEALER, 1, variant="hit_to_18", threshold=18)]
    active.append(event(MOVING_TARGET, 1, owner=1, target=19))
    game = deal(events=active, pending=[event(CURSED_CARD, 3, owner=4)])
    game.round(table("TS 8D", "TC 5H"), moves="stand")
    return game.round(table("TS 8D", "TC 7H"), moves="stand")


# ------------------------------------------------------------------ played cards
def _play_card_me() -> Game:
    game = deal(hands=[(), (), (MOVING_TARGET, DRUNK_DEALER), (), (), ()])
    game.act(ME, "play_card", index=0)
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game.round(table("TS 8D", "TC 7H"))


def _play_gala_me() -> Game:
    """A wave card from my hand in a room (rules_version 8): Rodada de gala, played while bets are
    open, takes the next round."""
    game = deal(hands=[(), (), (GALA_ROUND, MOVING_TARGET), (), (), ()])
    game.act(ME, "play_card", index=0)
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game.round(table("TS 9D", "TC 7H"), moves="stand")


def _play_card_bot() -> Game:
    game = deal(hands=[(BUST_INSURANCE,), (), (), (), (), ()])
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game.round(table("TS 8D", "TC 7H"), moves="stand")


# ------------------------------------------------------------------ the Draft
def _draft_revealed() -> Game:
    game = deal(mode=EventsMode.DRAFT, draft_turn=2)
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game.round(table("TS 9D", "TC 7H"), moves="stand")


def _draft_won_fourth_card() -> Game:
    game = deal(
        mode=EventsMode.DRAFT,
        draft_turn=2,
        rounds=2,
        chips=[1000, 1000, 1500, 1000, 1000, 1000],
        hands=[(), (), (MOVING_TARGET, DRUNK_DEALER, CURSED_CARD), (), (), ()],
    )
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    game.round(table("TS 9D", "TC 7H"), moves="stand")
    return game.discard(0)


# ------------------------------------------------------------------ the match
def _match_won() -> Game:
    game = deal(round_no=10, chips=[1000, 1000, 1100, 1000, 1000, 1000])
    return game.round(table("TS 9D", "TC 7H"), moves="stand")


def _match_lost() -> Game:
    game = deal(round_no=10, chips=[1000, 1300, 1000, 1000, 1000, 1000])
    return game.round(table("TS 6D", "TC 7H"), bets=[50, 50, 100, 50, 50, 50], moves="stand")


def _eliminated_me() -> Game:
    game = deal(chips=[1000, 1000, 20, 1000, 1000, 1000])
    game.round(table("TS 6D", "TC 7H"), bets=[50, 50, 20, 50, 50, 50], moves="stand")
    return game.round(table("", "TC 7H"))


# ------------------------------------------------------------------ seats and bets
def _two_seats() -> Game:
    return deal(seats=2, me=1, shoe=order(("TS 8D", "9S 3H"), "TC 7H", "7D"), bets=[50, 50]).play(
        "hit stand"
    )


def _four_seats() -> Game:
    shoe = table("9S 3H", "TC 7H", "7D", seats=4)
    return deal(seats=4, shoe=shoe, bets=[50] * 4).play("hit stand")


def _events_off() -> Game:
    game = deal(mode=EventsMode.OFF, hands=[(), (), (MOVING_TARGET, BUST_INSURANCE), (), (), ()])
    return game.round(table("TS 9D", "TC 7H"), moves="stand")


# ------------------------------------------------------------------ the wave 1 cards
def _wave(
    events: Sequence[ActiveEvent], mine: str, dealer: str, then: str, moves: str, **kw: Any
) -> Game:
    """One round under the wave's ``events`` where I hold ``mine`` and make ``moves``."""
    me = kw.pop("me", ME)
    shoe = table(mine, dealer, then, me=me)
    game = deal(events=events, shoe=shoe, bets=[50] * 6, me=me, rules=WAVE, **kw)
    return game.play(moves)


def _wave_activation(card_id: str, mine: str, dealer: str, then: str = "", **params: Any) -> Game:
    """``_activation`` on the wave's catalog."""
    game = deal(pending=[event(card_id, 1, **params)], rules=WAVE)
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    game.round(table(mine, dealer, then))
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game


def _flag_bot() -> Game:
    """Seat 0's bot surrenders a hard 16 against a ten; I stand on 19."""
    hands = ("TD 6C", "QC 9D", "TS 9D", "KD 7C", "TH 8S", "JH 9S")
    game = deal(events=[event(WHITE_FLAG, 3)], shoe=order(hands, "TC 7H"), rules=WAVE)
    return game.bets([50] * 6).play("stand")


def _joker_activation() -> Game:
    """The drawn Curinga announced in round 1, every seat's first card a joker in round 2."""
    game = deal(pending=[event(JOKER_CARD, 1)], rules=WAVE)
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    game.round(order(("8S", "9C", "9D", "7C", "8H", "9S"), "TC 7H"), moves="stand")
    game.round(table("TS 8D", "TC 7H"), moves="stand")
    return game


def _joker_bot() -> Game:
    """The drawn Curinga: every seat's first card is a joker; the bots play theirs."""
    seconds = ("5S", "9C", "7S", "6D", "8C", "4H")
    game = deal(events=[event(JOKER_CARD, 1)], shoe=order(seconds, "TC 7H"), rules=WAVE)
    return game.bets([50] * 6).play("stand")


SCENARIOS: dict[str, tuple[str, Any]] = {
    # my actions
    "hit_stand_win": (
        "I (seat 2) hit a 12 to 19 and stand; the dealer stands on 17",
        lambda: _mine("9S 3D", "TC 7H", "7S", "hit stand"),
    ),
    "double_win": (
        "I double an 11 and draw a 9: 20 beats 17",
        lambda: _mine("5S 6D", "TC 7H", "9S", "double"),
    ),
    "split_both_win": (
        "I split my eights: 18 and 18 beat the dealer's 17",
        lambda: _mine("8S 8H", "TC 7H", "TD TS", "split stand stand"),
    ),
    "split_one_each": (
        "I split my eights: 18 wins, 15 loses to 17",
        lambda: _mine("8S 8H", "TC 7H", "TD 7S", "split stand stand"),
    ),
    "bust": ("I hit a 15 and bust with 24", lambda: _mine("TS 5D", "TC 7H", "9S", "hit")),
    "push": ("My 17 against the dealer's 17", lambda: _mine("TS 7D", "TC 7H", "", "stand")),
    "lose": ("My 16 against the dealer's 17", lambda: _mine("TS 6D", "TC 7H", "", "stand")),
    "blackjack": (
        "I am dealt a blackjack; the dealer shows a ten",
        lambda: _mine("AS KD", "TC 7H", "", ""),
    ),
    "twenty_one_in_three": (
        "I hit a 14 to 21 in three cards",
        lambda: _mine("9S 5D", "TC 7H", "7S", "hit"),
    ),
    # the dealer
    "dealer_bust": (
        "The dealer shows a 6 and busts with 26",
        lambda: _mine("TS 8D", "6C TH", "TD", "stand"),
    ),
    "peek_no_natural": (
        "The dealer shows an ace, peeks, has no natural and stands on soft 18",
        lambda: _mine("TS 9D", "AC 7H", "", "stand"),
    ),
    "dealer_natural": (
        "The dealer's ace and king: the round settles at the deal",
        lambda: deal(shoe=table("TS 9D", "AC KH"), bets=[50] * 6),
    ),
    "all_resolved_at_deal": (
        "Every seat is dealt a blackjack and the dealer has none: the round ends in the last bet",
        _all_resolved_at_deal,
    ),
    # streaks
    "streak_3": ("My third win in a row", lambda: _streak(3)),
    "streak_5": ("My fifth win in a row", lambda: _streak(5)),
    # the others
    "others_hit_double_bust_split": (
        "In one round the others hit, double, bust and split while I stand",
        _others,
    ),
    # insurance
    "insurance_on_bust": (
        "I hold a bust insurance, bust with 24, use it and stand on 15",
        lambda: deal(insured=[ME], shoe=table("TS 5D", "TC 7H", "9S"), bets=[50] * 6).play(
            "hit use_insurance stand"
        ),
    ),
    "insurance_voluntary": (
        "I hit a 12 to 14, give the 2 back with the insurance, hit a 7 and stand on 19",
        lambda: deal(insured=[ME], shoe=table("9S 3D", "TC 7H", "2S 7D"), bets=[50] * 6).play(
            "hit use_insurance hit stand"
        ),
    ),
    # events
    "moving_19": (
        "Limite móvel 19: announced in round 1, my 19 is a blackjack in round 2, gone in round 3",
        lambda: _activation(MOVING_TARGET, "TS 9D", "TC 4H", target=19),
    ),
    "moving_25": (
        "Limite móvel 25: announced in round 1, played in round 2, gone in round 3",
        lambda: _activation(MOVING_TARGET, "TS 9D", "TC 7H", target=25),
    ),
    "drunk_18": (
        "Dealer bêbado (hits to 18): announced in round 1, the dealer draws on 17 in round 2",
        lambda: _activation(
            DRUNK_DEALER, "TS 9D", "TC 7H", "2D", variant="hit_to_18", threshold=18
        ),
    ),
    "drunk_15": (
        "Dealer bêbado (stands on 15): announced in round 1, the dealer stands on 15 in round 2",
        lambda: _activation(DRUNK_DEALER, "TS 9D", "TC 5H", variant="stand_on_15", threshold=15),
    ),
    "cursed_to_me": (
        "I draw the cursed card when I hit: 19 wins and the curse takes my bet back",
        _cursed_to_me,
    ),
    "cursed_to_dealer": (
        "The cursed card is the dealer's hole card: nothing public changes",
        _cursed_to_dealer,
    ),
    "cursed_split": (
        "My first eight is cursed and I split: that hand keeps the curse and pays its toll",
        _cursed_split,
    ),
    "insurance_granted": (
        "Seguro de estouro activates for every seat; in round 2 I bust and use mine",
        _insurance_granted,
    ),
    # two at once
    "two_active_one_queued": (
        "Dealer bêbado 18 and seat 1's Limite móvel 19 active, seat 4's cursed card queued",
        _two_active_one_queued,
    ),
    # played cards
    "play_card_me": ("I play Limite móvel from my hand while bets are open", _play_card_me),
    "play_gala_me": ("I play Rodada de gala from my hand while bets are open", _play_gala_me),
    "play_card_bot": (
        "Seat 0's bot plays its Seguro de estouro while bets are open",
        _play_card_bot,
    ),
    # the Draft
    "draft_revealed": ("The Draft's card is revealed at the start of round 2", _draft_revealed),
    "draft_won_fourth_card": (
        "I win the match and the Draft's card as my 4th: I discard an old one",
        _draft_won_fourth_card,
    ),
    # the match
    "match_won": ("The last round ends the match with my win", _match_won),
    "match_lost": ("The last round ends the match with seat 1's win", _match_lost),
    "eliminated_me": (
        "I bet my last 20 chips and lose: I am out, and the others play on",
        _eliminated_me,
    ),
    # seats and bets
    "two_seats": ("Me (seat 1) and one bot: I hit a 12 to 19 and stand", _two_seats),
    "four_seats": ("Four seats: I hit a 12 to 19 and stand", _four_seats),
    "bet_over_500": (
        "I bet 800 and win with 19",
        lambda: _mine("TS 9D", "TC 7H", "", "stand", bet=800),
    ),
    # the wave 1 cards
    "gala_activation": (
        "Rodada de gala announced, active for a round, then gone",
        lambda: _wave_activation(GALA_ROUND, "TS QD", "TC 8H"),
    ),
    "gala_win": (
        "Under Rodada de gala my 20 beats the dealer's 18: paid 2 to 1",
        lambda: _wave([event(GALA_ROUND, 1)], "TS QD", "TC 8H", "", "stand"),
    ),
    "gala_blackjack": (
        "Under Rodada de gala my natural pays 3 to 1",
        lambda: _wave([event(GALA_ROUND, 1)], "AS KH", "TC 8H", "", ""),
    ),
    "flag_activation": (
        "Bandeira branca announced, active for a round, then gone",
        lambda: _wave_activation(WHITE_FLAG, "TS 9D", "TC 7H"),
    ),
    "flag_me": (
        "Under Bandeira branca I surrender a 16 against a ten: half the bet back",
        lambda: _wave([event(WHITE_FLAG, 3)], "TS 6D", "TC 7H", "", "surrender"),
    ),
    "flag_bot": ("Under Bandeira branca seat 0's bot surrenders a 16", _flag_bot),
    "flag_ends_round": (
        "My surrender is the round's last action (seat 5): the dealer plays at once",
        lambda: _wave([event(WHITE_FLAG, 3)], "TS 6D", "TC 7H", "", "surrender", me=5),
    ),
    "flag_and_five": (
        "Bandeira branca and Regra dos cinco at once: they share the third arc",
        lambda: _wave(
            [event(WHITE_FLAG, 3), event(FIVE_CARD_RULE, 2)], "TS 9D", "TC 7H", "", "stand"
        ),
    ),
    "free_activation": (
        "Divisão livre announced, active for a round, then gone",
        lambda: _wave_activation(FREE_SPLIT, "TS 9D", "TC 7H"),
    ),
    "free_split_differ": (
        "Under Divisão livre I split a K and a 7 (19 and 17)",
        lambda: _wave([event(FREE_SPLIT, 2)], "KS 7D", "TC 6H", "9S TD", "split stand stand"),
    ),
    "free_split_four": (
        "Under Divisão livre I split eights three times: four hands",
        lambda: _wave(
            [event(FREE_SPLIT, 2)],
            "8S 8H",
            "TC 7H",
            "8D TS 8C 9H TD TH",
            "split split split stand stand stand stand",
        ),
    ),
    "free_split_middle": (
        "Under Divisão livre hand 2 of 3 splits: four hands, each with its own chips",
        lambda: _wave(
            [event(FREE_SPLIT, 2)],
            "8S 8H",
            "TC 7H",
            "8D TS TD 8C 9S TH",
            "split split stand split stand stand stand",
        ),
    ),
    "face_up_all": (
        "The drawn Carta virada: everyone sees the hole card",
        lambda: _wave([event(FACE_UP, 1)], "TS 8D", "TC 7H", "", "stand"),
    ),
    "face_up_mine": (
        "My Carta virada: only I see the hole card",
        lambda: _wave([event(FACE_UP, 1, owner=ME)], "TS 8D", "TC 7H", "", "stand"),
    ),
    "face_up_other": (
        "Seat 0's Carta virada: I do not see the hole card",
        lambda: _wave([event(FACE_UP, 1, owner=0)], "TS 8D", "TC 7H", "", "stand"),
    ),
    "five_activation": (
        "Regra dos cinco announced, active for a round, then gone",
        lambda: _wave_activation(FIVE_CARD_RULE, "TS 9D", "TC 7H"),
    ),
    "five_cards": (
        "Under Regra dos cinco I hit 2-3 to five cards (16): it stands and wins",
        lambda: _wave([event(FIVE_CARD_RULE, 2)], "2S 3D", "TC 9H", "4H 2C 5D", "hit hit hit"),
    ),
    "five_cards_ends_round": (
        "My five cards are the round's last action (seat 5): the dealer plays at once",
        lambda: _wave(
            [event(FIVE_CARD_RULE, 2)], "2S 3D", "TC 9H", "4H 2C 5D", "hit hit hit", me=5
        ),
    ),
    "joker_activation": (
        "The Curinga announced, then every seat's first card is a joker for a round",
        _joker_activation,
    ),
    "joker_dealt": (
        "My Curinga: a joker and a 5 (16), then a 9: the joker counts 7 and I stand on 21",
        lambda: _wave([event(JOKER_CARD, 1, owner=ME)], "5H", "TC 7H", "9S", "hit"),
    ),
    "joker_bot": ("The drawn Curinga: the bots play their jokers", _joker_bot),
    "joker_natural": (
        "My Curinga and a king: a blackjack",
        lambda: _wave([event(JOKER_CARD, 1, owner=ME)], "KH", "TC 7H", "", ""),
    ),
    # events off
    "events_off": ("Chaos off: my chaos cards stay in hand and none is playable", _events_off),
}


def build() -> str:
    data: dict[str, Any] = {}
    for name, (about, make) in SCENARIOS.items():
        game = make()
        data[name] = {"about": about, "seat": game.seat, "steps": game.steps, "views": game.views}
    return json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n"


def main() -> None:
    text = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit(
                f"{OUT} is out of date: run `uv run python -m scripts.blackjack_view_fixtures`"
            )
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    print(f"wrote {OUT} ({len(SCENARIOS)} scenarios)")


if __name__ == "__main__":
    main()
