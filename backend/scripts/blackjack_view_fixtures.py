"""Real server views for the 21 table's tests (frontend/src/games/blackjack/fixtures/views.json).

Every path the engine table stages is played here on the real engine, and the views one seat
receives after each action are written down: the table is tested on exactly what the server
sends. Run from backend/:

    uv run python -m scripts.blackjack_view_fixtures [--check]

``--check`` fails when the file on disk differs from what the engine produces now.

The file maps each scenario's name to ``{"about", "seat", "steps", "views"}``: ``views[i]`` is what
``seat`` receives after ``steps[i]`` (``"start"``, then ``"<seat>:<kind>"``, with the amount of a
``bet``, the card and the answers of a ``play_card`` and the index of a ``discard_card``, e.g.
``"2:bet:50"``, ``"2:play_card:blackjack.moving_target:choice=19"`` or ``"2:discard_card:0"``).

The states are pinned: the next cards of the shoe (swapped in from later in the same shoe, so the
shoe keeps its cards), the stacks and the chaos hands are set, so no seed has to be searched. The
bots play their own ``decide()``; my seat plays the moves a scenario names, then ``decide()`` too.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Mapping, Sequence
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
from app.engine.events.catalog import ActiveEvent
from app.engine.events.draft import DraftState
from app.engine.house import Duel, HouseTerms

OUT = Path(__file__).resolve().parents[2] / "frontend/src/games/blackjack/fixtures/views.json"
R = BlackjackRules()
SEED = bytes(16)
ME = 2  # I am seat 2 of 6 unless a scenario says otherwise
PLAY = "play_card"

# The others' hands when they only need to stand: hard 17 to 19, no pair a bot splits.
STAND = ("JS 8H", "QC 9D", "KD 7C", "TH 8S", "JH 9S", "QD 7H")


class Game:
    """One scenario: a state, the seat whose views are recorded, and the views so far."""

    def __init__(self, state: BlackjackState, seat: int) -> None:
        self.state = state
        self.seat = seat
        self.steps: list[str] = ["start"]
        self.views: list[dict[str, Any]] = [R.view(state, seat)]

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
        pay: str = "debt",
    ) -> Game:
        step = f"{seat}:{kind}"
        if kind == "bet":
            step += f":{amount}"
        elif kind == "play_card":
            step += f":{self.state.seats[seat].chaos_hand[index]}"
            step += f":choice={choice}" if choice else ""
            step += f":hand={hand}" if hand != -1 else ""
        elif kind in ("discard_card", "take_card"):
            step += f":{index}"
        elif kind == "ask_card":
            step += f":{pay}"
        action = Action(
            cast(ActionKind, kind),
            seat,
            amount=amount,
            index=index,
            choice=choice,
            hand=hand,
            pay=pay,
        )
        self.state = R.apply(self.state, action).state
        self.steps.append(step)
        self.views.append(R.view(self.state, self.seat))
        return self

    def bot(self, seat: int) -> Game:
        """``seat`` does what its bot decides from its own view."""
        payload = decide(R.view(self.state, seat))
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
        """The betting phase: the others first, in seat order, then me. ``bets[seat]`` pins a
        seat's bet; without it the seat bets what its bot decides."""
        others = [s for s in range(len(self.state.seats)) if s != self.seat]
        for seat in [*others, self.seat]:
            if self.state.phase is not Phase.BETTING or self.state.seats[seat].eliminated:
                continue
            if seat < len(bets):
                self.act(seat, "bet", amount=bets[seat])
            else:
                self.bot(seat)
        return self

    def play(self, moves: str = "", rival: str = "") -> Game:
        """The playing phase to the round's end: my seat makes ``moves`` (space-separated kinds)
        on its turns, then plays its bot; the others play their bots, or make ``rival``'s moves."""
        mine, theirs = moves.split(), rival.split()
        while self.state.phase is Phase.PLAYING:
            turn = self.state.turn
            assert turn is not None
            left = mine if turn[0] == self.seat else theirs
            if left:
                kind, *answers = left.pop(0).split(":")  # e.g. "play_card:index=1:choice=19"
                pairs = (answer.split("=") for answer in answers)
                self.act(turn[0], kind, **{name: int(value) for name, value in pairs})
            else:
                self.bot(turn[0])
        assert not mine and not theirs, f"moves left over: {mine} {theirs}"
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
    eliminated seat), ``dealer`` the upcard and the hole card, ``then`` the draws in order."""
    pairs = [h.split() for h in hands if h]
    up, hole = dealer.split()
    first = [p[0] for p in pairs]
    second = [p[1] for p in pairs]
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
    hands: Sequence[Sequence[str]] = (),
    *,
    mode: EventsMode = EventsMode.RANDOM,
    rounds: int = 10,
    round_no: int = 1,
    draft_turn: int = 0,
) -> Game:
    """Round ``round_no`` of a match of ``seats`` seen by ``me``. Pinned: the next cards of the
    shoe, each seat's chips and chaos hand, the collective cards in play and, with
    ``draft_turn``, the round that reveals the Draft. With ``bets`` the betting phase is played."""
    config = BlackjackConfig(
        seats=seats,
        total_rounds=rounds,
        events_mode=mode,
        initial_hands=tuple(tuple(h) for h in hands) if hands else (),
    )
    state = R.setup(config, SEED)
    stacks = chips or [config.starting_chips] * seats
    state = replace(
        state,
        round_no=round_no,
        seats=tuple(
            replace(
                s,
                chips=stacks[s.seat],
                eliminated=stacks[s.seat] < config.min_bet,
            )
            for s in state.seats
        ),
        active=tuple(events),
    )
    if draft_turn:
        state = replace(state, draft=DraftState(turn=draft_turn))
    game = Game(state, me)
    if shoe:
        game.pin(shoe)
    if bets:
        game.bets(bets)
    return game


def start(
    shoe: str,
    cards: Mapping[int, Sequence[str]] | None = None,
    *,
    seats: int = 6,
    me: int = ME,
    round_no: int = 3,
    rounds: int = 10,
    chips: Sequence[int] | None = None,
) -> Game:
    """A round everyone bet 50 in, with these chaos cards by seat. Round 3 deals no card, nor does
    the one after it."""
    held = cards or {}
    hands = [held.get(seat, ()) for seat in range(seats)]
    game = deal(seats, me, shoe, (), chips, hands=hands, round_no=round_no, rounds=rounds)
    return game.bets([50] * seats)


def cursed(shoe: str, offset: int, moves: str) -> Game:
    """Seat 4 cursed the shoe a round ago; the marked card is ``offset`` cards after the first."""
    game = deal(events=[ActiveEvent(CURSED_CARD, {}, 4, 2, {"offset": 5})], shoe=shoe, round_no=3)
    return game.curse(offset).bets([50] * 6).play(moves)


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


# ------------------------------------------------------------------ the chaos cards
def _new_cards() -> Game:
    """Round 1 settles and round 2 opens with a card for each seat: one already holds two."""
    held = {0: (GALA_ROUND, FACE_UP), ME: (WHITE_FLAG,)}
    return start(table("TS 9C", "TC 7H"), held, round_no=1).play("stand")


def _curse_three_rounds() -> Game:
    """I curse the shoe in round 3; the marked card reaches me in round 4; round 6 is clean."""
    game = start(table("TS 6C", "TC 7H", "3S"), {ME: (CURSED_CARD,)})
    while game.state.turn is not None and game.state.turn[0] != ME:
        game.bot(game.state.turn[0])
    game.act(ME, PLAY)
    game.curse(20)
    game.play("stand")
    game.pin(table("TS 6C", "TC 7H", "3S")).curse(14).bets([50] * 6).play("hit stand")
    for _ in range(2):
        game.pin(table("TS 9C", "TC 7H")).bets([50] * 6).play("stand")
    return game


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


# ------------------------------------------------------------------ a run's fight
def fight(
    *,
    terms: Mapping[str, Any] | None = None,
    rivals: int = 1,
    foe_cards: int = 0,
    round_no: int = 1,
    chips: Sequence[int] = (),
    **table: Any,
) -> Game:
    """Me (seat 0) against ``rivals``, with the house's account and a boss's rule (``table``)."""
    owed = HouseTerms(**{"debt": 12_000, "limit": 50_000, "base": 1000, **(terms or {})})
    config = BlackjackConfig(
        seats=1 + rivals,
        events_mode=EventsMode.RANDOM,
        duel=Duel(0, owed, foe_cards=foe_cards),
        **table,
    )
    state = R.setup(config, SEED)
    if chips:
        pairs = zip(state.seats, chips, strict=True)
        state = replace(state, seats=tuple(replace(s, chips=n) for s, n in pairs))
    return Game(replace(state, round_no=round_no), 0)


def offered(game: Game, *cards: str) -> Game:
    """The cards the house lays out from now on, instead of the ones it drew."""
    assert game.state.house is not None
    game.state = replace(game.state, house=replace(game.state.house, offer=cards))
    game.views[-1] = R.view(game.state, game.seat)
    return game


I_WIN = order(("TS 9D", "9S 8H"), "TC 7H")  # my 19, the rival's 17, the dealer's 17
I_LOSE = order(("TS 7D", "TD 9H"), "TC 8H")  # my 17, the rival's 19, the dealer's 18


def _duel() -> Game:
    game = fight(foe_cards=1).pin(I_WIN).bets([50, 50])
    offered(game.act(0, "ask_card"), GALA_ROUND, WHITE_FLAG)
    return game.act(0, "take_card", index=1).play("stand")


def _duel_three() -> Game:
    game = fight(terms={"shown": 3, "swaps": 1}, rivals=2, foe_cards=2)
    game.pin(order(("TS 6D", "9S 8H", "TD 9H"), "TC 7H")).bets([50, 50, 50])
    offered(game.act(0, "ask_card"), GALA_ROUND, BUST_INSURANCE, JOKER_CARD)
    return offered(game.act(0, "swap_cards"), FREE_SPLIT, MOVING_TARGET, WHITE_FLAG)


def _duel_fichas() -> Game:
    game = fight(terms={"debt": 49_500, "purse": 8000}).pin(I_WIN).bets([50, 50])
    return offered(game.act(0, "ask_card", pay="fichas"), GALA_ROUND, WHITE_FLAG)


def _duel_limit() -> Game:
    game = fight(limit_moves_every=2, seat_chips=(1000, 600))
    for shoe in (I_WIN, I_LOSE):
        game.round(shoe, bets=[50, 50], moves="stand")
    return game


def _duel_doubles() -> Game:
    game = fight(round_no=3, min_bet=50, min_bet_doubles_every=3, seat_chips=(1000, 500))
    return game.round(I_WIN, bets=[50, 50], moves="stand")


def _duel_end(shoe: str) -> Game:
    game = fight(terms={"steps": 4}, round_no=10, chips=(1000, 1000))
    return game.round(shoe, bets=[100, 50], moves="stand")


# ------------------------------------------------------------------ a run's improved cards
def improved(card: str, seat: int, cards: str, dealer: str, then: str = "") -> Game:
    """Two seats, me (0) and a rival, in a round with a "+" card in ``seat``'s hand: it is dealt
    ``cards`` and draws ``then``; the other one stands on what it was dealt."""
    other = "TS 9C" if seat else "9S 8H"  # my 19, or the rival's 17
    hands = [other, cards] if seat else [cards, other]
    return start(order(hands, dealer, then), {seat: (card + "+",)}, seats=2, me=0)


def _plus(card: str, seat: int, cards: str, dealer: str, then: str, moves: str) -> Game:
    game = improved(card, seat, cards, dealer, then)
    return game.play("stand", moves) if seat else game.play(moves)


def _plus_drunk(seat: int, choice: int) -> Game:
    """The dealer drinks for two rounds."""
    card = f"{PLAY}:choice={choice} stand"
    game = _plus(DRUNK_DEALER, seat, "TS 9C", "TC 5H", "2D 3D", card)
    return game.pin(order(["TS 9C", "9S 8H"], "TC 5H", "2D 3D")).bets([50, 50]).play("stand")


def _plus_curse(seat: int) -> Game:
    """The dealer draws the card its owner cursed."""
    game = improved(CURSED_CARD, seat, "TS 9C", "6C TH", "KC")
    if seat:
        game.act(0, "stand")
    game.act(seat, PLAY)
    return game.curse(0).play("" if seat else "stand", "stand")


ACES = ("AS AD", "TC 7H", "3C 4C 6C 5D")
TWICE = f"hit {PLAY} hit use_insurance stand"

IMPROVED: dict[str, tuple[str, Callable[[], Game]]] = {
    "plus_limit_mine": (
        "I play the limit 22, one of the seven of a Limite móvel+, and draw to it",
        lambda: _plus(MOVING_TARGET, 0, "TS 4H", "9C 7H", "8D TD", f"{PLAY}:choice=22 hit"),
    ),
    "plus_limit_rival": (
        "The rival plays the limit 20, with my 19 already standing",
        lambda: _plus(MOVING_TARGET, 1, "TH TD", "9C 8H", "", f"{PLAY}:choice=20"),
    ),
    "plus_drunk_mine": (
        "The dealer I made drink stops on 15 in this round and in the next",
        lambda: _plus_drunk(0, 15),
    ),
    "plus_drunk_rival": (
        "The dealer the rival made drink draws to 18 in this round and in the next",
        lambda: _plus_drunk(1, 18),
    ),
    "plus_curse_mine": (
        "The dealer draws the card I cursed: I win one more bet",
        lambda: _plus_curse(0),
    ),
    "plus_curse_rival": (
        "The dealer draws the card the rival cursed: the rival wins one more bet",
        lambda: _plus_curse(1),
    ),
    "plus_insurance_mine": (
        "My insurance takes back the king, then the nine, and I stand on 15",
        lambda: _plus(BUST_INSURANCE, 0, "TS 5D", "TC 6H", "KS 9D KD", TWICE),
    ),
    "plus_insurance_rival": (
        "The rival's insurance takes back two cards, and it stands on 15",
        lambda: _plus(BUST_INSURANCE, 1, "TS 5D", "TC 6H", "KS 9D KD", TWICE),
    ),
    "plus_gala_mine": (
        "The gala on my 20 pays 150 on a bet of 50",
        lambda: _plus(GALA_ROUND, 0, "TS KC", "9C 8H", "", f"{PLAY} stand"),
    ),
    "plus_gala_rival": (
        "The gala on the rival's 20 pays it 150",
        lambda: _plus(GALA_ROUND, 1, "TS KC", "9C 8H", "", f"{PLAY} stand"),
    ),
    "plus_flag_mine": (
        "I draw to 16 against a ten and only then surrender",
        lambda: _plus(WHITE_FLAG, 0, "TS 2C", "TC 9H", "4H", f"hit {PLAY}"),
    ),
    "plus_flag_rival": (
        "The rival draws to 16 and only then surrenders",
        lambda: _plus(WHITE_FLAG, 1, "TS 2C", "TC 9H", "4H", f"hit {PLAY}"),
    ),
    "plus_split_mine": (
        "I split my aces and draw on both",
        lambda: _plus(FREE_SPLIT, 0, *ACES, f"{PLAY} hit stand hit stand"),
    ),
    "plus_split_rival": (
        "The rival splits its aces and draws on both",
        lambda: _plus(FREE_SPLIT, 1, *ACES, f"{PLAY} hit stand hit stand"),
    ),
    "plus_faceup_mine": (
        "I see the hole card and the shoe's next one, and draw it",
        lambda: _plus(FACE_UP, 0, "TS 3C", "TC 6H", "7D KD", f"{PLAY} hit stand"),
    ),
    "plus_faceup_rival": (
        "The rival sees the hole card and the shoe's next one; I see neither",
        lambda: _plus(FACE_UP, 1, "TS 3C", "TC 6H", "7D KD", f"{PLAY} hit stand"),
    ),
    "plus_five_mine": (
        "Five cards win at once and pay 100 on a bet of 50",
        lambda: _plus(FIVE_CARD_RULE, 0, "2S 3D", "TC KH", "4H 2C 3C", f"{PLAY} hit hit hit"),
    ),
    "plus_five_rival": (
        "The rival's five cards win at once and pay it 100",
        lambda: _plus(FIVE_CARD_RULE, 1, "2S 3D", "TC KH", "4H 2C 3C", f"{PLAY} hit hit hit"),
    ),
    "plus_joker_mine": (
        "My two next cards are jokers: 5 becomes 21",
        lambda: _plus(JOKER_CARD, 0, "2S 3C", "TC 7H", "", f"{PLAY} hit hit"),
    ),
    "plus_joker_rival": (
        "The rival's two next cards are jokers: 5 becomes 21",
        lambda: _plus(JOKER_CARD, 1, "2S 3C", "TC 7H", "", f"{PLAY} hit hit"),
    ),
}

FREE_SPLIT_DRAWS = "3C 4C 5C 6C 7C 9H 9C TS 2S"

SCENARIOS: dict[str, tuple[str, Callable[[], Game]]] = {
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
    # the chaos cards, on my own turn
    "deal_round_2": ("A chaos card for each seat that holds fewer than two", _new_cards),
    "limit_19_table": (
        "I play the limit 19: seat 0's blackjack falls to 11, seat 1's stood 20 busts",
        lambda: start(
            order(("AS KD", "QC TD", "9S 8H", "TH 8S", "JH 9S", "QD 7H"), "TC 7H"),
            {ME: (MOVING_TARGET,)},
        ).play(f"{PLAY}:choice=19 stand"),
    ),
    "limit_25": (
        "I hold 14 against a nine and play the limit 25, then draw to 23; seat 0's blackjack "
        "counts 21",
        lambda: start(
            order(("AS KD", "QC 9D", "TS 4H", "TH 8S", "JH 9S", "QD 7H"), "9C 7H", "9H TD"),
            {ME: (MOVING_TARGET,)},
        ).play(f"{PLAY}:choice=25 hit stand"),
    ),
    "drunk_18": (
        "I stand on 19 after making the dealer draw to 18",
        lambda: start(table("TS 9C", "TC 7H", "8D"), {ME: (DRUNK_DEALER,)}).play(
            f"{PLAY}:choice=18 stand"
        ),
    ),
    "drunk_15": (
        "The dealer stops on 15 against my 16",
        lambda: start(table("TS 6C", "TC 5H", "8D"), {ME: (DRUNK_DEALER,)}).play(
            f"{PLAY}:choice=15 stand"
        ),
    ),
    "drunk_bot": (
        "Seat 0's bot makes the dealer stop on 15",
        lambda: start(
            order(("TS 4H", "QC 9D", "KD 9C", "TH 8S", "JH 9S", "QD 7H"), "TC 5H", "2C 3C 4C"),
            {0: (DRUNK_DEALER,)},
        ).play("stand"),
    ),
    "curse_three_rounds": ("My curse lasts three rounds and finds me", _curse_three_rounds),
    "gala_split_choice": (
        "My eights split into 18 and 11; the gala goes to the 18 that already stood",
        lambda: start(table("8S 8D", "TC 7H", "TS 3C 9C"), {ME: (GALA_ROUND,)}).play(
            f"split stand {PLAY}:hand=0 hit stand"
        ),
    ),
    "gala_win": (
        "The gala on my 20 pays 100 on a bet of 50",
        lambda: start(table("TS KC", "9C 8H"), {ME: (GALA_ROUND,)}).play(f"{PLAY} stand"),
    ),
    "gala_bot": (
        "Seat 1's bot plays the gala on its 19 against a six",
        lambda: start(table("TS 9C", "6C TH", "KC"), {1: (GALA_ROUND,)}).play("stand"),
    ),
    "five_win": (
        "The five on 2 3, and three draws win at once against a 20",
        lambda: start(table("2S 3D", "TC KH", "4H 2C 3C"), {ME: (FIVE_CARD_RULE,)}).play(
            f"{PLAY} hit hit hit"
        ),
    ),
    "joker_hit": (
        "My next card is a joker: 16 becomes 21",
        lambda: start(table("TS 6C", "TC 7H"), {ME: (JOKER_CARD,)}).play(f"{PLAY} hit"),
    ),
    "faceup_mine": (
        "I see the hole card: the dealer has 15, and my 13 stands",
        lambda: start(table("TS 3C", "TC 5H", "KD"), {ME: (FACE_UP,)}).play(f"{PLAY} stand"),
    ),
    "faceup_bot": (
        "Seat 0's bot sees the hole card; I do not",
        lambda: start(
            order(("TS 4H", "QC 9D", "KD 9C", "TH 8S", "JH 9S", "QD 7H"), "TC 5H", "2C 3C 4C"),
            {0: (FACE_UP,)},
        ).play("stand"),
    ),
    "flag_mine_last": (
        "I am the last to act: my flag ends the hand and settles the round",
        lambda: start(table("TS 6C", "TC 9H", me=5), {5: (WHITE_FLAG,)}, me=5).play(PLAY),
    ),
    "flag_bot": (
        "Seat 0's bot surrenders its 16 against a ten",
        lambda: start(
            order(("TS 6H", "QC 9D", "KD 9C", "TH 8S", "JH 9S", "QD 7H"), "TC 7H"),
            {0: (WHITE_FLAG,)},
        ).play("stand"),
    ),
    "free_split_4": (
        "An eight and a ten split, and split again up to four hands",
        lambda: start(table("8S TD", "6C TH", FREE_SPLIT_DRAWS), {ME: (FREE_SPLIT,)}).play(
            f"{PLAY} split split stand stand stand stand"
        ),
    ),
    "insurance_bust": (
        "A king busts my 15; the insurance drops it and I stand",
        lambda: start(table("TS 5D", "TC 7H", "KS 4S"), {ME: (BUST_INSURANCE,)}).play(
            f"hit {PLAY} stand"
        ),
    ),
    "insurance_skipped": (
        "A king busts my 15 and I keep the insurance",
        lambda: start(table("TS 5D", "TC 7H", "KS"), {ME: (BUST_INSURANCE,)}).play(
            "hit accept_bust"
        ),
    ),
    "two_collective": (
        "Seat 1's bot plays the drunk dealer, then I play the limit 25",
        lambda: start(
            order(("JS 8H", "QC 4D", "TS 4H", "TH 8S", "JH 9S", "QD 7H"), "9C 6H", "7C 9H"),
            {1: (DRUNK_DEALER,), ME: (MOVING_TARGET,)},
        ).play(f"{PLAY}:choice=25 hit stand"),
    ),
    "play_two_types": (
        "I see the hole card, then play the gala on my 19",
        lambda: start(table("TS 9C", "6C TH", "KC"), {ME: (FACE_UP, GALA_ROUND)}).play(
            f"{PLAY} {PLAY} stand"
        ),
    ),
    "last_round": (
        "The last round plays cards too, and the match ends under my gala",
        lambda: start(table("TS KC", "9C 8H"), {ME: (GALA_ROUND,)}, round_no=10).play(
            f"{PLAY} stand"
        ),
    ),
    "cursed_to_dealer": (
        "The cursed card is the dealer's hole card: nothing public changes",
        lambda: cursed(table("TS 9D", "TC 7H"), 13, "stand"),
    ),
    "cursed_split": (
        "My first eight is cursed and I split: that hand keeps the curse and pays its toll",
        lambda: cursed(table("8S 8H", "TC 7H", "TD 9S"), 2, "split stand stand"),
    ),
    "free_split_middle": (
        "Hand 2 of 3 splits: four hands, each with its own chips",
        lambda: start(table("8S 8H", "TC 7H", "8D TS TD 8C 9S TH"), {ME: (FREE_SPLIT,)}).play(
            f"{PLAY} split stand split stand stand stand"
        ),
    ),
    "five_ends_round": (
        "My five cards are the round's last action (seat 5): the dealer plays at once",
        lambda: start(table("2S 3D", "TC 9H", "4H 2C 5D", me=5), {5: (FIVE_CARD_RULE,)}, me=5).play(
            f"{PLAY} hit hit hit"
        ),
    ),
    # a run's fight
    "duel": (
        "A run's fight: the rival bets first, I ask the house for a card, keep one and win: a step",
        _duel,
    ),
    "duel_three": ("Two rivals; the house shows three cards and changes them once", _duel_three),
    "duel_fichas": ("At the limit, only my Fichas can pay for a card", _duel_fichas),
    "duel_limit": ("O Ilusionista: round 2 says the limit of round 3", _duel_limit),
    "duel_doubles": ("O Crupiê de Ferro: the minimum bet doubles in round 4", _duel_doubles),
    "duel_won": (
        "The fight's last round: I end with more chips than the rival",
        lambda: _duel_end(I_WIN),
    ),
    "duel_lost": ("The fight's last round: I end with fewer", lambda: _duel_end(I_LOSE)),
    # a run's improved cards
    **IMPROVED,
    # chaos off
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
