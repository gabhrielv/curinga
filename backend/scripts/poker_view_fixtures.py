"""Real server views for the poker table's tests (frontend/src/games/poker/fixtures/views.json).

Every path a personal chaos card takes to the table is played here on the real engine, and the
views one seat receives after each action are written down: the table is tested on exactly what
the server sends. Run from backend/:

    uv run python -m scripts.poker_view_fixtures [--check]

``--check`` fails when the file on disk differs from what the engine produces now (CI keeps the
fixtures honest).

The file maps each scenario's name to ``{"about", "seat", "steps", "views"}``: ``views[i]`` is what
``seat`` receives after ``steps[i]`` (``"start"``, then ``"<seat>:<kind>"``, with the card for a
``play_card`` or a ``choose_wild``, e.g. ``"1:play_card:poker.spy_card"`` or
``"2:choose_wild:5H"``), so a test can pick a view by its step.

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

from app.engine.events.modes import EventsMode
from app.engine.poker.events import INVERTED_HAND, SPY_CARD, THREE_CARDS, WILD_CARD
from app.engine.poker.hands import new_deck
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import CARD_FIRST_HAND, Action, ActionKind, PokerConfig, PokerState

OUT = Path(__file__).resolve().parents[2] / "frontend/src/games/poker/fixtures/views.json"
R = PokerRules()
SEED = bytes(16)


class Game:
    """One scenario: a state, the seat whose views are recorded, and the views so far."""

    def __init__(self, state: PokerState, seat: int) -> None:
        self.state = state
        self.seat = seat
        self.steps: list[str] = ["start"]
        self.views: list[dict[str, Any]] = [R.view(state, seat)]

    def act(self, seat: int, kind: ActionKind, *, card: str = "", target: int = -1) -> Game:
        step = f"{seat}:{kind}"
        if kind == "play_card":  # always the first card of the seat's chaos hand
            step += f":{self.state.players[seat].chaos_hand[0]}"
        elif kind == "choose_wild":
            step += f":{card}"
        action = Action(kind, seat, card=card, target=target)
        self.state = R.apply(self.state, action).state
        self.steps.append(step)
        self.views.append(R.view(self.state, self.seat))
        return self

    def bet(self, moves: str) -> Game:
        """Betting actions as ``seat:kind`` words, e.g. ``"1:call 2:call 0:check"``."""
        for word in moves.split():
            seat, kind = word.split(":")
            self.act(int(seat), cast(ActionKind, kind))
        return self

    def play(self, seat: int, *, card: str = "", target: int = -1) -> Game:
        """``seat`` plays the first card of its chaos hand with this choice."""
        return self.act(seat, "play_card", card=card, target=target)

    def choose(self, seat: int, card: str) -> Game:
        return self.act(seat, "choose_wild", card=card)

    def check_down(self) -> Game:
        """Whoever is to act checks until the hand is over and the next one starts."""
        hand = self.state.hand_no
        while self.state.hand_no == hand:
            seat = self.state.to_act
            assert seat is not None, "check_down needs a betting round"
            self.act(seat, "check")
        return self


def match(seats: int) -> PokerState:
    """A real match with chaos on, as a room with a 30-hand limit starts it."""
    config = PokerConfig(seats=seats, hand_limit=30, events_mode=EventsMode.RANDOM)
    return R.setup(config, SEED)


def fold(state: PokerState) -> PokerState:
    seat = state.to_act
    assert seat is not None
    return R.apply(state, Action("fold", seat)).state


def hand_three(seat: int, holes: Sequence[str], deck: str, chaos: Mapping[int, str]) -> Game:
    """Hand 3 of a real match of ``len(holes)`` seats, reached by folding hands 1 and 2, seen by
    ``seat``. Pinned: each seat's hole cards, the next cards of the deck (a Três cartas' card
    first, then the board) and the chaos hands (the hand's deal replaced: only the seats in
    ``chaos`` hold a card, that one)."""
    state = match(len(holes))
    while state.hand_no < CARD_FIRST_HAND:
        state = fold(state)
    pinned = [tuple(cards.split()) for cards in holes]
    top = tuple(deck.split())
    used = {*top, *(card for cards in pinned for card in cards)}
    players = tuple(
        replace(p, hole=pinned[p.seat], chaos_hand=(chaos[p.seat],) if p.seat in chaos else ())
        for p in state.players
    )
    rest = tuple(card for card in new_deck() if card not in used)
    return Game(replace(state, players=players, deck=top + rest, deck_pos=0), seat)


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


def _wild_preflop(seat: int) -> Game:
    """Seats 1 and 2 play a Coringa before the flop; at the flop seat 2 chooses first (the first
    owner from the button's left), then seat 1, and the betting goes on."""
    game = hand_three(
        seat, ("8C 8D", "AH QH", "KS JS"), "QC 5H 2S 9D 4D", {1: WILD_CARD, 2: WILD_CARD}
    )
    game.play(1).bet("1:call").play(2).bet("2:call 0:check")
    return game.choose(2, "5H").choose(1, "QC")


def _three_cards(seat: int) -> Game:
    """Seat 1 plays Três cartas before the flop and gets the deck's next card; to the flop."""
    game = hand_three(seat, ("JC JD", "AS 2S", "KH TH"), "4S QS 7S 3D 8C 9H", {1: THREE_CARDS})
    return game.play(1).bet("1:call 2:call 0:check")


def _inverted_hand() -> Game:
    """Seat 1 turns the table; checked down, its jack-high is the weakest hand and wins."""
    game = hand_three(1, ("AH AD", "7C 2D", "KC QC"), "9S 8D 4H JC 3S", {1: INVERTED_HAND})
    return game.play(1).bet("1:call 2:call 0:check").check_down()


def _showdown_two_wilds() -> Game:
    """Heads-up: seat 0 (me) plays a Coringa before the flop and chooses the 7H; seat 1 makes the
    2S its wild on the flop; checked down to the showdown."""
    game = hand_three(0, ("AS KD", "QH QC"), "7H 7C 2S 9D 4C", {0: WILD_CARD, 1: WILD_CARD})
    game.play(0).bet("0:call 1:check").choose(0, "7H").play(1, card="2S")
    return game.check_down()


def _chaos_hands() -> Game:
    """No pinning: everyone folds to the big blind from hand 1 until hand 7 starts."""
    game = Game(match(3), 0)
    while game.state.hand_no < 7:
        seat = game.state.to_act
        assert seat is not None
        game.act(seat, "fold")
    return game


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
    "wild_preflop_mine": (
        "Seats 1 (me) and 2 play a Coringa before the flop: seat 2 chooses first, then I do",
        lambda: _wild_preflop(1),
    ),
    "wild_preflop_bot": (
        "Seats 1 and 2 play a Coringa before the flop and choose at the flop while I (seat 0) wait",
        lambda: _wild_preflop(0),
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
        "Heads-up showdown where each seat is shown with its own wild (mine chosen at the flop)",
        _showdown_two_wilds,
    ),
    "chaos_hands": (
        "Folded from hand 1 to hand 7: one chaos card each at hand 3, a second at hand 7",
        _chaos_hands,
    ),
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
