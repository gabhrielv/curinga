"""Real server views of the 21's own-turn chaos cards (wave 1 spec §11.2), for the table's tests:
frontend/src/games/blackjack/fixtures/own-turn.json, in the shape and with the tools of
``blackjack_view_fixtures``. Run from backend/:

    uv run python -m scripts.blackjack_own_turn_fixtures [--check]

The two files become one when the rooms move to rules version 10.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Mapping, Sequence
from typing import Any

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
from app.engine.catalog import OWN_TURN_CATALOG
from scripts.blackjack_view_fixtures import ME, Game, deal, order, table
from scripts.blackjack_view_fixtures import OUT as OLD

OUT = OLD.with_name("own-turn.json")
OWN = BlackjackRules(OWN_TURN_CATALOG, own_turn=True)
PLAY = "play_card"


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
    game = deal(
        seats, me, shoe, (), chips, hands=hands, round_no=round_no, rounds=rounds, rules=OWN
    )
    return game.bets([50] * seats)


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


FREE_SPLIT_DRAWS = "3C 4C 5C 6C 7C 9H 9C TS 2S"

SCENARIOS: dict[str, tuple[str, Callable[[], Game]]] = {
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
            sys.exit(f"{OUT} is out of date: run `uv run python -m {__spec__.name}`")
        return
    OUT.write_text(text)
    print(f"wrote {OUT} ({len(SCENARIOS)} scenarios)")


if __name__ == "__main__":
    main()
