"""Real server views for the poker table's tests (frontend/src/games/poker/fixtures/views.json).

Every path a personal chaos card takes to the table is played here on the real engine, and the
views one seat receives after each action are written down: the table is tested on exactly what
the server sends. Run from backend/:

    uv run python -m scripts.poker_view_fixtures [--check]

``--check`` fails when the file on disk differs from what the engine produces now (CI keeps the
fixtures honest).

The file maps each scenario's name to ``{"about", "seat", "steps", "views"}``: ``views[i]`` is what
``seat`` receives after ``steps[i]`` (``"start"``, then ``"<seat>:<kind>"``, with the card for a
``play_card``, e.g. ``"1:play_card:poker.spy_card"``, the amount of a raise, ``:gag`` for a bet a
Mordaça goes with, what pays for a card asked of the house and which one is kept), so a test can
pick a view by its step.

The wave 1 scenarios (``WAVE1``) are the cards that came with rules version 9. ``IMPROVED`` holds the
run's cards with a "+", each one played by me (``_mine``) and by another seat (``_bot``).

The states are pinned: a real match is folded to hand 3 (the first chaos hand), then its hole
cards, the next cards of the deck and the chaos hands are set, so no seed has to be searched.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any, cast

from app.engine.catalog import CATALOG
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.house import Duel, HouseTerms
from app.engine.poker.events import (
    BURN,
    GAG,
    INVERTED_HAND,
    SAFETY_NET,
    SPY_CARD,
    STEP_UP,
    SWAP,
    THREE_CARDS,
    WILD_CARD,
    XRAY,
)
from app.engine.poker.hands import new_deck
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import CARD_FIRST_HAND, Action, ActionKind, PokerConfig, PokerState

OUT = Path(__file__).resolve().parents[2] / "frontend/src/games/poker/fixtures/views.json"
R = PokerRules()
RW = PokerRules(CATALOG)
SEED = bytes(16)


class Game:
    """One scenario: a state, the seat whose views are recorded, and the views so far."""

    def __init__(self, state: PokerState, seat: int | None, rules: PokerRules = R) -> None:
        self.state = state
        self.seat = seat
        self.rules = rules
        self.steps: list[str] = ["start"]
        self.views: list[dict[str, Any]] = [rules.view(state, seat)]

    def act(
        self,
        seat: int,
        kind: ActionKind,
        *,
        card: str = "",
        card2: str = "",
        target: int = -1,
        amount: int = 0,
        index: int = 0,
        gag: int = -1,
        pay: str = "debt",
    ) -> Game:
        step = f"{seat}:{kind}"
        if kind == "play_card":  # the card at ``index`` of the seat's chaos hand
            step += f":{self.state.players[seat].chaos_hand[index]}"
        elif kind == "raise":
            step += f":{amount}"
        elif kind == "ask_card":
            step += f":{pay}"
        elif kind in ("take_card", "pick_card"):
            step += f":{index}"
        if gag != -1:
            step += ":gag"
        action = Action(
            kind,
            seat,
            card=card,
            card2=card2,
            target=target,
            amount=amount,
            index=index,
            gag=gag,
            pay=pay,
        )
        self.state = self.rules.apply(self.state, action).state
        self.steps.append(step)
        self.views.append(self.rules.view(self.state, self.seat))
        return self

    def bet(self, moves: str) -> Game:
        """Betting actions as ``seat:kind`` words, e.g. ``"1:call 2:call 0:check"``; a raise names
        the seat's total bet for the street, e.g. ``"2:raise:60"``."""
        for word in moves.split():
            seat, kind, *amount = word.split(":")
            self.act(int(seat), cast(ActionKind, kind), amount=int(amount[0]) if amount else 0)
        return self

    def play(
        self, seat: int, *, card: str = "", card2: str = "", target: int = -1, index: int = 0
    ) -> Game:
        """``seat`` plays the card at ``index`` of its chaos hand with this choice."""
        return self.act(seat, "play_card", card=card, card2=card2, target=target, index=index)

    def gag(self, seat: int, kind: ActionKind, amount: int = 0) -> Game:
        """``seat`` calls, raises or goes all in with the first card of its hand, a Mordaça."""
        return self.act(seat, kind, amount=amount, gag=0)

    def check_down(self) -> Game:
        """Whoever is to act checks until the hand is over and the next one starts."""
        hand = self.state.hand_no
        while self.state.hand_no == hand:
            seat = self.state.to_act
            assert seat is not None, "check_down needs a betting round"
            self.act(seat, "check")
        return self


def match(seats: int, rules: PokerRules = R) -> PokerState:
    """A real match with chaos on, as a room with a 30-hand limit starts it."""
    config = PokerConfig(seats=seats, hand_limit=30, events_mode=EventsMode.RANDOM)
    return rules.setup(config, SEED)


def fold(state: PokerState, rules: PokerRules = R) -> PokerState:
    seat = state.to_act
    assert seat is not None
    return rules.apply(state, Action("fold", seat)).state


def hand_three(
    seat: int,
    holes: Sequence[str],
    deck: str,
    chaos: Mapping[int, str],
    rules: PokerRules = R,
) -> Game:
    """Hand 3 of a real match of ``len(holes)`` seats, reached by folding hands 1 and 2, seen by
    ``seat``. Pinned: each seat's hole cards, the next cards of the deck (a Três cartas' card
    first, then the board) and the chaos hands (the hand's deal replaced: only the seats in
    ``chaos`` hold a card, that one). Three seats: seat 1 has the button and opens, seat 2 posts
    the small blind and seat 0 the big one; after the flop seat 2 acts first, then 0, then 1."""
    state = match(len(holes), rules)
    while state.hand_no < CARD_FIRST_HAND:
        state = fold(state, rules)
    pinned = [tuple(cards.split()) for cards in holes]
    top = tuple(deck.split())
    used = {*top, *(card for cards in pinned for card in cards)}
    players = tuple(
        replace(p, hole=pinned[p.seat], chaos_hand=(chaos[p.seat],) if p.seat in chaos else ())
        for p in state.players
    )
    rest = tuple(card for card in new_deck() if card not in used)
    return Game(replace(state, players=players, deck=top + rest, deck_pos=0), seat, rules)


def deal(
    seats: int,
    me: int | None,
    holes: Sequence[str],
    deck: str,
    stacks: Sequence[int] | None = None,
) -> Game:
    """Hand 1 of a match of ``seats`` with chaos off, seen by ``me`` (None: a spectator). Pinned:
    each seat's hole cards, the next cards of the deck (the board, in order) and, when given, each
    seat's stack before its blind (keep them adding up to 1000 a seat).

    At hand 1 the button is seat 0 heads-up (it posts the small blind and acts first before the
    flop) and seat 2 from three seats on (it acts first with three seats; with four, seat 1 does;
    with six, seat 5)."""
    state = R.setup(PokerConfig(seats=seats, hand_limit=30, events_mode=EventsMode.OFF), SEED)
    pinned = [tuple(cards.split()) for cards in holes]
    top = tuple(deck.split())
    used = {*top, *(card for cards in pinned for card in cards)}
    players = tuple(
        replace(
            p,
            hole=pinned[p.seat],
            chips=p.chips if stacks is None else stacks[p.seat] - p.bet,
        )
        for p in state.players
    )
    rest = tuple(card for card in new_deck() if card not in used)
    return Game(replace(state, players=players, deck=top + rest, deck_pos=0), me)


# Heads-up at hand 1: I (seat 0) have the button, post the small blind and call; seat 1 checks;
# then the hand is checked down to the showdown. Each board leaves my hand on top with that rank.
RANK_HANDS: dict[str, tuple[str, str, str]] = {
    "high_card": ("AS 9D", "KC 8H", "2C 5D 7H JS 3C"),
    "pair": ("AS AD", "KC QH", "2C 5D 7H JS 3C"),
    "two_pair": ("AS JD", "KC QH", "AC JS 5D 7H 2C"),
    "three_of_a_kind": ("7S 7D", "KC QH", "7H 2C 9D JS 4C"),
    "straight": ("8S 9D", "KC KH", "5C 6D 7H JS 2C"),
    "flush": ("AH 4H", "KC KS", "2H 9H JH 5C 7D"),
    "full_house": ("9S 9D", "AC KH", "9H 5C 5D JS 2C"),
    "four_of_a_kind": ("QS QD", "AC KH", "QH QC 5D JS 2C"),
    "straight_flush": ("8H 9H", "AC AS", "5H 6H 7H KD 2C"),
}


def _showdown(rank: str) -> Game:
    mine, theirs, board = RANK_HANDS[rank]
    return deal(2, 0, (mine, theirs), board).bet("0:call 1:check").check_down()


def _five_of_a_kind() -> Game:
    """Heads-up at hand 3 (seat 0, me, on the button): my Coringa on the flop's 5D makes my four
    kings five; checked down."""
    game = hand_three(0, ("KS KD", "AC QH"), "KH KC 5D JS 2C", {0: WILD_CARD})
    game.bet("0:call 1:check 1:check").play(0, card="5D")
    return game.check_down()


def _showdown_lost() -> Game:
    return deal(2, 0, ("KC QH", "AS AD"), "2C 5D 7H JS 3C").bet("0:call 1:check").check_down()


def _fold_to_me() -> Game:
    """Three seats: I (seat 2, the button) raise first in; both blinds fold."""
    return deal(3, 2, ("4C 2D", "7S 3H", "AS KS"), "9C 9D 5H 6S JC").bet("2:raise:60 0:fold 1:fold")


def _split_pot() -> Game:
    """Four seats: seat 1 (me) raises to 45, the button (2) calls, the small blind (3) folds and
    the big blind (0) calls: 145 chips. The board's A K Q J and a ten each make two straights."""
    game = deal(4, 1, ("8S 6D", "TS 3D", "TH 4C", "2H 2D"), "AS KD QC JH 9S")
    return game.bet("1:raise:45 2:call 3:fold 0:call").check_down()


def _all_in_runout() -> Game:
    """Three seats: I (seat 2, the button, 500 chips) go all in, the small blind folds, the big
    blind calls; the board runs out and my aces hold."""
    game = deal(3, 2, ("4C 2D", "KC KH", "AS AD"), "2C 7D 9H JS 3C", (1250, 1250, 500))
    return game.bet("2:all_in 0:fold 1:call")


def _side_pots() -> Game:
    """Three seats all in, with 300, 600 and 2100: the 300 (seat 0) wins the main pot, I (seat 1,
    600) win the side pot, the big stack gets the rest back."""
    game = deal(3, 1, ("AS AD", "KS KD", "QS QD"), "2C 7H 9D JC 3H", (300, 600, 2100))
    return game.bet("2:all_in 0:call 1:call")


def _knockout_doubled() -> Game:
    """Three seats: the button (2) goes all in, I (seat 0, the small blind) call with everything,
    the big blind folds; my aces double me and knock the button out."""
    game = deal(3, 0, ("AS AD", "7S 2H", "KS KD"), "2C 7H 9D JC 3H")
    return game.bet("2:all_in 0:call 1:fold")


def _three_cards_showdown() -> Game:
    """I (seat 1) play Três cartas and check down to the showdown, where my three cards show."""
    return _three_cards(1).check_down()


def _blinds_up() -> Game:
    """Folded from hand 1 until two hands before the blinds rise, then through the rise."""
    state = R.setup(PokerConfig(seats=3, hand_limit=30, events_mode=EventsMode.OFF), SEED)
    while R.view(state, 0)["blinds"]["next_level_in"] > 2:
        state = fold(state)
    game = Game(state, 0)
    level = R.view(state, 0)["blinds"]["level"]
    while R.view(game.state, 0)["blinds"]["level"] == level:
        seat = game.state.to_act
        assert seat is not None
        game.act(seat, "fold")
    return game


SIX_HOLES = ("AS KD", "QS QH", "9C 8C", "JD TD", "7H 7S", "AH 5H")
SIX_BOARD = "QD 9H 4C 2S KH"


def _six_seats(me: int | None) -> Game:
    """Six seats at hand 1 (button 2, blinds 3 and 4): everyone in, a raise before the flop, a bet
    and calls on the flop, then checked down to a showdown of six hands."""
    game = deal(6, me, SIX_HOLES, SIX_BOARD)
    game.bet("5:call 0:call 1:raise:60 2:call 3:call 4:call 5:call 0:call")
    game.bet("3:check 4:raise:40 5:call 0:call 1:call 2:call 3:call")
    return game.check_down()


def _two_seats() -> Game:
    """Heads-up: I (seat 0) raise, seat 1 calls; a bet and a call on the flop; then checked."""
    game = deal(2, 0, ("KS QS", "JC JD"), "KD 8C 3H 9S 2D")
    return game.bet("0:raise:60 1:call 1:check 0:raise:40 1:call").check_down()


def _match_won() -> Game:
    """Heads-up, 1900 against 100: I (seat 0) go all in, seat 1 calls with its last chips."""
    game = deal(2, 0, ("AS AD", "KC KH"), "2C 7D 9H JS 3C", (1900, 100))
    return game.bet("0:all_in 1:call")


def _match_lost() -> Game:
    """Three seats: I (seat 2, 200 chips) go all in, the small blind folds, the big blind calls and
    wins; the match goes on without me."""
    game = deal(3, 2, ("4C 2D", "AS AD", "KC KH"), "2C 7D 9H JS 3C", (1400, 1400, 200))
    return game.bet("2:all_in 0:fold 1:call")


# ------------------------------------------------------------------ a run's fight
def pinned(
    state: PokerState, holes: Sequence[str], deck: str, chips: Sequence[int] = ()
) -> PokerState:
    """The hand that has just begun, with these hole cards, the next cards of the deck and, when
    given, these stacks before the blinds."""
    mine = [tuple(cards.split()) for cards in holes]
    top = tuple(deck.split())
    used = {*top, *(card for cards in mine for card in cards)}
    players = tuple(
        replace(p, hole=hole, chips=n - p.bet)
        for p, hole, n in zip(
            state.players, mine, chips or [p.chips + p.bet for p in state.players], strict=True
        )
    )
    rest = tuple(card for card in new_deck() if card not in used)
    return replace(state, players=players, deck=top + rest, deck_pos=0)


def fight(
    holes: Sequence[str],
    *,
    terms: Mapping[str, Any] | None = None,
    foe_cards: int = 1,
    chips: Sequence[int] = (),
    folded: int = 0,
    **table: Any,
) -> Game:
    """Me (seat 0) with the house's account and a boss's rule (``table``), after ``folded`` hands
    folded by whoever acts first; the next hand is folded there too."""
    owed = HouseTerms(**{"debt": 12_000, "limit": 50_000, "base": 1000, **(terms or {})})
    state = RW.setup(
        PokerConfig(
            seats=len(holes),
            events_mode=EventsMode.RANDOM,
            duel=Duel(0, owed, foe_cards=foe_cards),
            **table,
        ),
        SEED,
    )
    for _ in range(folded):
        state = fold(state, RW)
    return Game(pinned(state, holes, "2C 7D 9H JS 3C", chips), 0, RW)


def offered(game: Game, *cards: str) -> Game:
    """The cards the house lays out from now on, instead of the ones it drew."""
    assert game.state.house is not None
    game.state = replace(game.state, house=replace(game.state.house, offer=cards))
    game.views[-1] = RW.view(game.state, game.seat)
    return game


def _duel() -> Game:
    game = fight(("AS AD", "KC KH"))
    offered(game.act(0, "ask_card"), SPY_CARD, THREE_CARDS).act(0, "take_card", index=1)
    return game.bet("0:raise:200 1:call").check_down()


def _duel_three() -> Game:
    game = fight(("AS AD", "KC KH", "QC QH"), terms={"shown": 3, "swaps": 1}, foe_cards=2)
    while game.state.to_act != 0:
        assert game.state.to_act is not None
        game.act(game.state.to_act, "call")
    return offered(game.act(0, "ask_card"), SPY_CARD, WILD_CARD, XRAY)


def _duel_peek() -> Game:
    game = fight(("AS AD", "KC KH"), peek_every=3, folded=1)
    assert game.state.to_act is not None
    game.act(game.state.to_act, "fold")
    game.state = pinned(game.state, ("AS QD", "KC KH"), "2C 7D 9H JS 3C")
    game.views[-1] = RW.view(game.state, 0)
    return game


def _duel_gift() -> Game:
    game = fight(("AS AD", "KC KH"), foe_cards=2, gift_on_ask=True, seat_chips=(1000, 300))
    return offered(game.act(0, "ask_card"), SPY_CARD, THREE_CARDS)


def _duel_end(holes: Sequence[str]) -> Game:
    return fight(holes, chips=(1000, 1000)).bet("0:all_in 1:call")


FIGHTS: dict[str, tuple[str, Callable[[], Game]]] = {
    "duel": (
        "A run's fight: I (seat 0) ask the house for a card, keep one and win a pot: two steps",
        _duel,
    ),
    "duel_three": ("Two rivals; the house shows three cards and may change them", _duel_three),
    "duel_peek": ("A Cartomante: at hand 3 the foe sees one of my cards", _duel_peek),
    "duel_gift": ("O Barão: the card I ask for brings one to the foe", _duel_gift),
    "duel_won": ("I end with every chip of the table", lambda: _duel_end(("AS AD", "KC KH"))),
    "duel_lost": ("I end with none", lambda: _duel_end(("KS KD", "AC AH"))),
}


# Three seats at hand 3: seat 1 has the button and acts first before the flop, seat 2 posts the
# small blind and acts first after it, seat 0 posts the big blind.


def _spy_multiway(seat: int) -> Game:
    """Seat 1 spies seat 2 with all three in the hand; to the flop."""
    game = hand_three(seat, ("QH QD", "AS KS", "9C 9D"), "JS 8H 2C 5D 3H", {1: SPY_CARD})
    return game.play(1, target=2).bet("1:call 2:call 0:check")


def _spy_heads_up() -> Game:
    """Heads-up at hand 3, seat 0 has the button (the small blind) and acts first before the
    flop; to the flop."""
    game = hand_three(0, ("AH JH", "KC 8C"), "QS 7D 2H 4C 9S", {0: SPY_CARD})
    return game.play(0).bet("0:call 1:check")


def _spy_on_three_cards() -> Game:
    """Seat 1 plays Três cartas, then seat 2 spies it; to the flop."""
    game = hand_three(
        2, ("TC TD", "AH 5H", "KD QD"), "6S JS 8H 2C 5D 3H", {1: THREE_CARDS, 2: SPY_CARD}
    )
    return game.play(1).bet("1:call").play(2, target=1).bet("2:call 0:check")


def _wild_on_the_flop() -> Game:
    """Seat 2 (me) and seat 0 each make a different flop card their wild."""
    game = hand_three(
        2, ("KH 4C", "9S 9H", "AD 7D"), "AC 7S 2D TH 3C", {0: WILD_CARD, 2: WILD_CARD}
    )
    game.bet("1:call 2:call 0:check")
    return game.play(2, card="2D").bet("2:check").play(0, card="7S").bet("0:check 1:check")


def _wild_preflop() -> Game:
    """I (seat 1) hold a Coringa before the flop: it waits for the board (wave 1 spec §11.3, not
    playable); on the flop I play it on the QC, choosing at once."""
    game = hand_three(1, ("8C 8D", "AH QH", "KS JS"), "QC 5H 2S 9D 4D", {1: WILD_CARD})
    game.bet("1:call 2:call 0:check 2:check 0:check")
    return game.play(1, card="QC")


def _three_cards(seat: int) -> Game:
    """Seat 1 plays Três cartas before the flop and gets the deck's next card; to the flop."""
    game = hand_three(seat, ("JC JD", "AS 2S", "KH TH"), "4S QS 7S 3D 8C 9H", {1: THREE_CARDS})
    return game.play(1).bet("1:call 2:call 0:check")


def _inverted_hand() -> Game:
    """Seat 1 turns the table; checked down, its jack-high is the weakest hand and wins."""
    game = hand_three(1, ("AH AD", "7C 2D", "KC QC"), "9S 8D 4H JC 3S", {1: INVERTED_HAND})
    return game.play(1).bet("1:call 2:call 0:check").check_down()


def _showdown_two_wilds() -> Game:
    """Heads-up: on the flop seat 1 makes the 2S its wild, then seat 0 (me) the 7H; checked down
    to the showdown."""
    game = hand_three(0, ("AS KD", "QH QC"), "7H 7C 2S 9D 4C", {0: WILD_CARD, 1: WILD_CARD})
    game.bet("0:call 1:check").play(1, card="2S").bet("1:check").play(0, card="7H")
    return game.check_down()


def _chaos_hands() -> Game:
    """No pinning: everyone folds to the big blind from hand 1 until hand 7 starts."""
    game = Game(match(3), 0)
    while game.state.hand_no < 7:
        seat = game.state.to_act
        assert seat is not None
        game.act(seat, "fold")
    return game


# --------------------------------------------------------------------------- the wave 1 cards
# Three seats at hand 3 (see ``hand_three``): before the flop 1, 2, 0; after it 2, 0, 1.
TO_FLOP = "1:call 2:call 0:check"


def wave(seat: int, holes: Sequence[str], deck: str, chaos: Mapping[int, str]) -> Game:
    return hand_three(seat, holes, deck, chaos, RW)


def _swap(seat: int) -> Game:
    """Seat 1 swaps its deuce with a Troca before the flop (the deck's next card comes in), then
    the hand goes to the flop."""
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "QH 5C 3H 9D 4D 6S", {1: SWAP})
    return game.play(1, card="2D").bet(TO_FLOP)


def _burn(seat: int, burner: int) -> Game:
    """On the flop ``burner`` plays a Queima (the turn's card goes face down), then the flop is
    checked through and the turn comes from the next card."""
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", {burner: BURN})
    game.bet(TO_FLOP)
    order = {2: "", 0: "2:check", 1: "2:check 0:check"}[burner]
    if order:
        game.bet(order)
    game.play(burner).bet(f"{burner}:check")
    rest = {2: "0:check 1:check", 0: "1:check", 1: ""}[burner]
    return game.bet(rest) if rest else game


def _xray(seat: int, owner: int, to_the_turn: bool, burner: int | None = None) -> Game:
    """On the flop ``owner`` plays a Raio-X and sees the turn's card; with ``burner`` (after it on
    the flop) a Queima burns that card; ``to_the_turn`` checks the flop through."""
    chaos = {owner: XRAY, **({burner: BURN} if burner is not None else {})}
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", chaos)
    game.bet(TO_FLOP).play(owner).bet(f"{owner}:check")
    if burner is not None:
        game.play(burner).bet(f"{burner}:check")
    if to_the_turn:
        while game.state.street.value == "flop":
            to_act = game.state.to_act
            assert to_act is not None
            game.act(to_act, "check")
    return game


def _gag(seat: int, round_over: bool) -> Game:
    """Seat 1 opens with a raise to 60 that its Mordaça goes with: the cap holds this round;
    seat 2 calls; with ``round_over`` seat 0 calls too and the flop comes with no cap."""
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", {1: GAG})
    game.gag(1, "raise", 60).bet("2:call")
    return game.bet("0:call") if round_over else game


def _gag_armable() -> Game:
    """My turn (seat 0, the big blind) with a Mordaça and 40 to call: seat 1 raised to 60."""
    game = wave(0, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", {0: GAG})
    return game.bet("1:raise:60 2:fold")


def _gag_mine() -> Game:
    """I (seat 1) open with a raise to 60 and my Mordaça goes with it; both blinds call under the
    cap and the flop comes."""
    game = wave(1, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", {1: GAG})
    return game.gag(1, "raise", 60).bet("2:call 0:call")


def _net(to_the_showdown: bool) -> Game:
    """I (seat 1) play a Rede and open to 60; both blinds call. With ``to_the_showdown`` the hand
    is checked down and my seven-deuce loses: half of my 60 comes back."""
    game = wave(1, ("AS AD", "7C 2D", "KS KD"), "QH 9S 4C 3D 8H", {1: SAFETY_NET})
    game.play(1).bet("1:raise:60 2:call 0:call")
    return game.check_down() if to_the_showdown else game


def _step(seat: int, stepper: int, holes: Sequence[str], showdown: bool) -> Game:
    """Checked to the river, where ``stepper`` plays a Degrau (its pair of threes counts as two
    pair); with ``showdown`` the river is checked down."""
    game = wave(seat, holes, "AH 9C 5D 3S 2C", {stepper: STEP_UP})
    game.bet(TO_FLOP)
    for _ in ("flop", "turn"):
        game.bet("2:check 0:check 1:check")
    before = {2: "", 0: "2:check", 1: "2:check 0:check"}[stepper]
    if before:
        game.bet(before)
    game.play(stepper)
    return game.check_down() if showdown else game


STEP_WINS = ("AS KD", "3H 7D", "JH TC")  # seat 1's stepped threes beat seat 0's real aces
STEP_SINKS = ("9H 5S", "3H 7D", "JH TC")  # seat 0's real two pair beats seat 1's stepped threes

WAVE1: dict[str, tuple[str, Callable[[], Game]]] = {
    "swap_mine": ("I (seat 1) swap my deuce with a Troca before the flop", lambda: _swap(1)),
    "swap_bot": ("Seat 1 swaps a card with a Troca while I (seat 0) watch", lambda: _swap(0)),
    "burn_mine": (
        "On the flop I (seat 1) burn the turn's card with a Queima; the turn comes after it",
        lambda: _burn(1, 1),
    ),
    "burn_then_turn": (
        "On the flop seat 2 burns the turn's card while I (seat 1) watch; the turn comes",
        lambda: _burn(1, 2),
    ),
    "xray_mine": (
        "On the flop I (seat 2) play a Raio-X and see the turn's card, still to come",
        lambda: _xray(2, 2, to_the_turn=False),
    ),
    "xray_other": (
        "On the flop seat 2 plays a Raio-X while I (seat 1) watch, then the turn comes",
        lambda: _xray(1, 2, to_the_turn=True),
    ),
    "xray_then_burn": (
        "I (seat 2) see the turn's card with a Raio-X; seat 0 burns it; the turn is the next one",
        lambda: _xray(2, 2, to_the_turn=True, burner=0),
    ),
    "xray_dealt": (
        "I (seat 2) see the turn's card with a Raio-X on the flop, and the turn deals it",
        lambda: _xray(2, 2, to_the_turn=True),
    ),
    "gag_armable": ("My turn (seat 0) with a Mordaça and 40 to call", _gag_armable),
    "gag_mine": ("I (seat 1) raise to 60 with my Mordaça; both blinds call", _gag_mine),
    "gag_bot": (
        "Seat 1 raises to 60 with its Mordaça; my turn (seat 0) under its cap",
        lambda: _gag(0, round_over=False),
    ),
    "gag_round_over": (
        "Seat 1's Mordaça caps the round at 60 while I (seat 2) call; the flop lifts it",
        lambda: _gag(2, round_over=True),
    ),
    "net_mine": ("I (seat 1) play a Rede and open to 60; both blinds call", lambda: _net(False)),
    "net_lost": (
        "I (seat 1) play a Rede, open to 60 and lose the showdown: 30 comes back",
        lambda: _net(True),
    ),
    "step_mine": (
        "On the river I (seat 1) play a Degrau: my pair of threes counts as two pair",
        lambda: _step(1, 1, STEP_WINS, showdown=False),
    ),
    "step_held_win": (
        "My (seat 1) stepped threes beat seat 0's real aces at the showdown",
        lambda: _step(1, 1, STEP_WINS, showdown=True),
    ),
    "step_sank": (
        "My (seat 1) stepped threes sink under seat 0's real two pair at the showdown",
        lambda: _step(1, 1, STEP_SINKS, showdown=True),
    ),
    "step_bot": (
        "Seat 1 steps its threes with a Degrau and wins while I (seat 2) watch",
        lambda: _step(2, 1, STEP_WINS, showdown=True),
    ),
}


def _improved_on_the_flop(seat: int, card: str) -> Game:
    """On the flop seat 1, last to act, plays an improved card on the board to come; its check
    brings the turn."""
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H 3D", {1: upgraded(card)})
    return game.bet(f"{TO_FLOP} 2:check 0:check").play(1).bet("1:check")


def _improved_swap(seat: int) -> Game:
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "QH 5C 3H 9D 4D 6S", {1: upgraded(SWAP)})
    return game.play(1).bet(TO_FLOP)


def _improved_gag(seat: int) -> Game:
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", {1: upgraded(GAG)})
    return game.gag(1, "raise", 60).bet("2:call 0:call")


def _improved_net(seat: int) -> Game:
    game = wave(seat, ("AS AD", "7C 2D", "KS KD"), "QH 9S 4C 3D 8H", {1: upgraded(SAFETY_NET)})
    return game.play(1).bet("1:raise:60 2:call 0:call").check_down()


def _improved_step(seat: int) -> Game:
    game = wave(seat, STEP_SINKS, "AH 9C 5D 3S 2C", {1: upgraded(STEP_UP)}).bet(TO_FLOP)
    game.bet("2:check 0:check 1:check " * 2 + "2:check 0:check")
    return game.play(1).check_down()


def _improved_spy(seat: int) -> Game:
    game = wave(seat, ("QH QD", "AS KS", "9C 9D"), "JS 8H 2C 5D 3H", {1: upgraded(SPY_CARD)})
    return game.play(1, target=2).bet(TO_FLOP)


def _improved_three(seat: int) -> Game:
    """Seat 1 is shown the deck's next two cards, keeps the second and goes to the flop."""
    game = wave(seat, ("JC JD", "AS 2S", "KH TH"), "4S QS 7S 3D 8C 9H", {1: upgraded(THREE_CARDS)})
    return game.play(1).act(1, "pick_card", index=1).bet(TO_FLOP)


def _improved_wild(seat: int) -> Game:
    """On the flop seat 1 makes the 5H and the 2S its wilds; checked down to the showdown."""
    game = wave(seat, ("8C 8D", "AH QH", "KS JS"), "QC 5H 2S 9D 4D", {1: upgraded(WILD_CARD)})
    game.bet(f"{TO_FLOP} 2:check 0:check")
    return game.play(1, card="5H", card2="2S").check_down()


def _improved_inverted(seat: int) -> Game:
    """Seat 1 turns this hand and the next one, which starts upside down."""
    game = wave(seat, ("AH AD", "7C 2D", "KC QC"), "9S 8D 4H JC 3S", {1: upgraded(INVERTED_HAND)})
    return game.play(1).bet(TO_FLOP).check_down()


def _improved_xray_burned(seat: int) -> Game:
    """On the flop seat 2 sees the next two cards, seat 0 burns the first of them, and the turn is
    the second."""
    chaos = {2: upgraded(XRAY), 0: BURN}
    game = wave(seat, ("8C 8D", "7S 2D", "KS JS"), "AS 9D 4C JH 6S 2H", chaos).bet(TO_FLOP)
    return game.play(2).bet("2:check").play(0).bet("0:check 1:check")


# What seat 1 does with each improved card, and the seat that watches it.
_IMPROVED: dict[str, tuple[str, Callable[[int], Game], int]] = {
    "swap": ("swaps both cards with a Troca+", _improved_swap, 0),
    "burn": (
        "burns the next two cards of the board with a Queima+; the turn is the third",
        lambda seat: _improved_on_the_flop(seat, BURN),
        0,
    ),
    "xray": (
        "sees the next two cards with a Raio-X+; the turn deals the first",
        lambda seat: _improved_on_the_flop(seat, XRAY),
        0,
    ),
    "gag": ("raises to 60 with a Mordaça+, whose cap holds on the flop too", _improved_gag, 0),
    "net": ("plays a Rede+, opens to 60 and loses: 45 comes back", _improved_net, 0),
    "step": ("steps its threes over a real two pair with a Degrau+", _improved_step, 0),
    "spy": ("sees both cards of seat 2 with an Espiã+", _improved_spy, 2),
    "three": ("sees two cards with a Três cartas+ and keeps the second", _improved_three, 0),
    "wild": ("makes two board cards its wilds with a Coringa+", _improved_wild, 0),
    "inverted": ("turns this hand and the next with a Mão invertida+", _improved_inverted, 0),
}

IMPROVED: dict[str, tuple[str, Callable[[], Game]]] = {
    **{
        f"plus_{name}_{who}": (
            f"{'I (seat 1)' if who == 'mine' else 'Seat 1'}: {about}",
            lambda make=make, seat=seat: make(seat),
        )
        for name, (about, make, watcher) in _IMPROVED.items()
        for who, seat in (("mine", 1), ("bot", watcher))
    },
    "plus_xray_burned_mine": (
        "I (seat 2) see two cards with a Raio-X+; seat 0 burns the first; the turn is the second",
        lambda: _improved_xray_burned(2),
    ),
    "plus_xray_burned_bot": (
        "Seat 2's Raio-X+ shows it two cards, seat 0 burns the first, while I (seat 1) watch",
        lambda: _improved_xray_burned(1),
    ),
}

SCENARIOS: dict[str, tuple[str, Callable[[], Game]]] = {
    "spy_multiway": (
        "Three in the hand: I (seat 1) play an Espiã, choose seat 2 and see one of its cards",
        lambda: _spy_multiway(1),
    ),
    "spy_multiway_target": (
        "Three in the hand: seat 1 spies me (seat 2); I see who, not which card",
        lambda: _spy_multiway(2),
    ),
    "spy_multiway_bystander": (
        "Three in the hand: seat 1 spies seat 2 while I (seat 0) watch",
        lambda: _spy_multiway(0),
    ),
    "spy_heads_up": (
        "Heads-up: my Espiã (seat 0) goes straight to the only opponent, no target asked",
        _spy_heads_up,
    ),
    "spy_on_three_cards": (
        "Seat 1 plays Três cartas, then I (seat 2) spy it: one of its three cards",
        _spy_on_three_cards,
    ),
    "wild_on_the_flop": (
        "On the flop I (seat 2) make the 2D my wild, then seat 0 makes the 7S its own",
        _wild_on_the_flop,
    ),
    "wild_preflop": (
        "My (seat 1) Coringa waits for the board before the flop; on the flop I play it on the QC",
        _wild_preflop,
    ),
    "three_cards": (
        "Seat 1 plays Três cartas and holds three cards while I (seat 0) watch",
        lambda: _three_cards(0),
    ),
    "three_cards_mine": (
        "I (seat 1) play Três cartas and hold three hole cards",
        lambda: _three_cards(1),
    ),
    "inverted_hand": (
        "I (seat 1) play the inverted hand and win the showdown with the weakest hand",
        _inverted_hand,
    ),
    "showdown_two_wilds": (
        "Heads-up showdown where each seat is shown with its own wild, both chosen on the flop",
        _showdown_two_wilds,
    ),
    "chaos_hands": (
        "Folded from hand 1 to hand 7: one chaos card each at hand 3, a second at hand 7",
        _chaos_hands,
    ),
    # the engine table's paths (the hand, the ladder, the ends)
    **{
        f"showdown_{rank}": (
            f"Heads-up, checked down: I (seat 0) win the showdown with {rank.replace('_', ' ')}",
            lambda rank=rank: _showdown(rank),
        )
        for rank in RANK_HANDS
    },
    "showdown_five_of_a_kind": (
        "Heads-up at hand 3: my Coringa makes my four kings five of a kind at the showdown",
        _five_of_a_kind,
    ),
    "showdown_lost": ("Heads-up, checked down: I (seat 0) lose the showdown", _showdown_lost),
    "fold_to_me": ("I (seat 2) raise before the flop and both blinds fold", _fold_to_me),
    "split_pot": ("Two straights split a 145-chip pot, the odd chip included", _split_pot),
    "all_in_runout": ("I go all in, get called, and the board runs out", _all_in_runout),
    "side_pots": ("Three all in with different stacks: two pots, two winners", _side_pots),
    "knockout_doubled": ("I call an all in, double my stack and knock it out", _knockout_doubled),
    "three_cards_showdown": (
        "I (seat 1) play Três cartas and show my three cards at the showdown",
        _three_cards_showdown,
    ),
    "blinds_up": ("Hands folded through the rise of the blinds", _blinds_up),
    "six_seats": ("Six seats, everyone betting, to a showdown of six hands", lambda: _six_seats(0)),
    "two_seats": ("Heads-up with a raise, a bet and calls", _two_seats),
    "match_won": ("The hand that ends the match with my win", _match_won),
    "match_lost": ("The hand that knocks me out; the match goes on", _match_lost),
    "spectator": ("The six-seat hand seen with no seat", lambda: _six_seats(None)),
    **WAVE1,
    **IMPROVED,
    **FIGHTS,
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
            sys.exit(f"{OUT} is out of date: run `uv run python -m scripts.poker_view_fixtures`")
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    print(f"wrote {OUT} ({len(SCENARIOS)} scenarios)")


if __name__ == "__main__":
    main()
