"""Real server views for the chess table's tests (frontend/src/games/chess/fixtures/), and the deck.

Every kind of move, chaos effect and ending the table must tell is played here on the real engine,
and the views one seat receives after each action are written down: the table's controller is
tested on exactly what the server sends. ``views.json`` holds what the rooms play now (rules
version 10) and ``cards.json`` the ten cards of version 11. ``cards/deck.json`` lists those cards as
the engine has them: the table reads each one's rarity there. Run from backend/:

    uv run python -m scripts.chess_view_fixtures [--check]

``--check`` fails when a file on disk differs from what the engine produces now (CI keeps the
fixtures honest).
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Mapping
from dataclasses import replace
from pathlib import Path
from typing import Any

from app.engine.catalog import CATALOG
from app.engine.chess.board import from_fen, square
from app.engine.chess.cards import CHESS_DECK
from app.engine.chess.events import FOG, ICE, LAVA
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.rules11 import ChessRules11
from app.engine.chess.state import Action, ChessConfig, ChessState, HandRule, Offer
from app.engine.chess.turns import BLOCKS, TABLE_STEPS
from app.engine.events.catalog import ActiveEvent
from app.engine.events.modes import EventsMode

CHESS = Path(__file__).resolve().parents[2] / "frontend/src/games/chess"
OUT, CARDS = CHESS / "fixtures/views.json", CHESS / "fixtures/cards.json"
DECK = CHESS / "cards/deck.json"
R = ChessRules()
R11 = ChessRules11()
SEED = bytes(16)


class Game:
    """One scenario: a state, the seat whose views are recorded, and the views so far."""

    def __init__(self, state: ChessState, seat: int) -> None:
        self.state = state
        self.seat = seat
        self.views: list[dict[str, Any]] = [R.view(state, seat)]

    def act(self, action: Action) -> Game:
        self.state = R.apply(self.state, action).state
        self.views.append(R.view(self.state, self.seat))
        return self

    def mv(self, moves: str) -> Game:
        for text in moves.split():
            seat = R.seat_to_move(self.state)
            self.act(Action("move", seat, square(text[:2]), square(text[2:4]), text[4:]))
        return self

    def announce(self, card_id: str, owner: int | None = None, **params: Any) -> Game:
        """Puts an event in line, as the chaos clock would (the next view shows it announced)."""
        event = ActiveEvent(card_id, params, owner, CATALOG.get(card_id).duration)
        scheduler = replace(self.state.scheduler, pending=(*self.state.scheduler.pending, event))
        self.state = replace(self.state, scheduler=scheduler)
        self.views.append(R.view(self.state, self.seat))
        return self


def start(seat: int = 0, *, fen: str | None = None, **config: Any) -> Game:
    state = R.setup(ChessConfig(white=0, **config), SEED)
    if fen:
        pos = from_fen(fen)
        state = replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))
    return Game(state, seat)


def quiet(game: Game) -> Game:
    """No random announcement in the way (the chaos clock stays out)."""
    game.state = replace(game.state, scheduler=replace(game.state.scheduler, pool=()))
    return game


CASTLES = "r3k2r/pppqbppp/2np1n2/4p3/4P3/2NP1N2/PPPQBPPP/R3K2R w KQkq - 0 1"
TERRAIN = ["a4", "b5", "c6", "h3"]
SHUFFLE = "e1d1 e8d8 d1e1 d8e8 e1d1 e8d8 d1e1 d8e8 e1d1 e8d8"


def _draw() -> Game:
    game = start(draw_offers=True).mv("e2e4")
    return game.act(Action("offer_draw", 1)).act(Action("accept_draw", 0))


SCENARIOS: dict[str, Callable[[], Game]] = {
    "opening": lambda: start().mv("e2e4 e7e5 g1f3 b8c6"),
    "capture": lambda: start().mv("e2e4 d7d5 e4d5 d8d5"),
    "en_passant": lambda: start().mv("e2e4 a7a6 e4e5 d7d5 e5d6"),
    "castle_short": lambda: start(fen=CASTLES).mv("e1g1"),
    "castle_long": lambda: start(fen=CASTLES).mv("e1c1"),
    "promotion_queen": lambda: start(fen="4k3/P7/8/8/8/8/8/4K3 w - - 0 1").mv("a7a8q"),
    "promotion_knight": lambda: start(fen="4k3/P6p/8/8/8/8/8/4K3 w - - 0 1").mv("a7a8n"),
    "check": lambda: start().mv("e2e4 f7f6 d1h5"),
    "checked_as_black": lambda: start(1).mv("e2e4 f7f6 d1h5"),
    "checkmate": lambda: start().mv("e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7"),
    "checkmated_as_black": lambda: start(1).mv("e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7"),
    "stalemate": lambda: start(fen="7k/8/6K1/8/8/8/8/5Q2 w - - 0 1").mv("f1f7"),
    "insufficient_material": lambda: start(fen="4k3/P7/8/8/8/8/8/4K3 w - - 0 1").mv("a7a8n"),
    "resign": lambda: start().mv("e2e4").act(Action("resign", 1)),
    "time": lambda: start(clock_ms=60_000).mv("e2e4").act(Action("flag", 1, elapsed_ms=61_000)),
    "draw_agreement": _draw,
    # the knights go out and back twice: the starting position stands for the third time
    "repetition": lambda: start().mv("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8"),
    "fifty": lambda: start(fen="4k3/8/8/8/8/8/8/R3K3 w - - 99 60").mv("a1a2"),
    # white's flag falls, but a lone king cannot mate: a draw
    "time_vs_material": lambda: start(fen="4k3/8/8/8/8/8/8/R3K3 w - - 0 1", clock_ms=60_000).act(
        Action("flag", 0, elapsed_ms=61_000)
    ),
    "forfeit": lambda: start().mv("e2e4").act(Action("forfeit", 1)),
    "takeback": lambda: start(takeback_seats=(0,)).mv("e2e4 e7e5").act(Action("takeback", 0)),
    "as_black": lambda: start(1).mv("d2d4 g8f6 c2c4"),
    "ice_slide": lambda: (
        quiet(start(fen="4k3/8/8/8/8/8/8/R3K3 w - - 0 1"))
        .announce(ICE, squares=TERRAIN)
        .mv("e1d1 e8d8 a1a4")
    ),
    "ice_knock_out": lambda: (
        quiet(start(fen="4k3/8/8/n7/8/8/8/R3K3 w - - 0 1"))
        .announce(ICE, squares=TERRAIN)
        .mv("e1d1 e8d8 a1a4")
    ),
    "ice_holds_and_melts": lambda: (
        quiet(start(fen="4k3/8/8/8/R7/8/8/4K3 w - - 0 1"))
        .announce(ICE, squares=TERRAIN)
        .mv(SHUFFLE)
    ),
    "lava_burns": lambda: (
        quiet(start(fen="r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"))
        .announce(LAVA, squares=TERRAIN)
        .mv("e1d1 e8d8 a1a4 d8c8 d1c1 c8b8")
    ),
    # black's rook leaves the Lava on the turn white's burns there
    "lava_escape_while_other_burns": lambda: (
        quiet(start(fen="1r2k3/8/8/8/8/8/8/R3K3 w - - 0 1"))
        .announce(LAVA, squares=TERRAIN)
        .mv("e1d1 e8d8 a1a4 b8b5 d1c1 b5b8")
    ),
    "lava_escape": lambda: (
        quiet(start(fen="r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"))
        .announce(LAVA, squares=TERRAIN)
        .mv("e1d1 e8d8 a1a4 d8c8 a4a2 c8b8")
    ),
    "fog_drawn_black_sees": lambda: quiet(start(1)).announce(FOG).mv("e2e4 d7d5 e4d5 g8f6"),
    "fog_drawn_white_sees": lambda: quiet(start(0)).announce(FOG).mv("e2e4 d7d5 e4d5 g8f6"),
    "fog_by_my_card": lambda: quiet(start(0)).announce(FOG, owner=0).mv("e2e4 e7e5 g1f3 b8c6"),
    "card_by_white": lambda: (
        quiet(start(events_mode=EventsMode.RANDOM, hand=HandRule.ICE, hand_seats=(0, 1)))
        .act(Action("play_card", 0, index=0))
        .mv("g1f3 g8f6 b1c3")
    ),
    "card_by_black": lambda: (
        quiet(start(events_mode=EventsMode.RANDOM, hand=HandRule.ICE, hand_seats=(0, 1)))
        .mv("g1f3")
        .act(Action("play_card", 1, index=0))
        .mv("g8f6 b1c3 b8c6")
    ),
    "deal": lambda: _deal(),
    "no_clock": lambda: start(clock_ms=0).mv("e2e4 e7e5"),
}


def _deal() -> Game:
    game = quiet(start(events_mode=EventsMode.RANDOM, hand=HandRule.DEAL, hand_seats=(0, 1)))
    game.state = replace(game.state, scheduler=replace(game.state.scheduler, turn=14))
    game.views[-1] = R.view(game.state, game.seat)
    return game.mv("g1f3 g8f6")


# ------------------------------------------------------------------ the ten cards (version 11)
class CardGame:
    """One scenario of version 11, from a position and the two hands. The table draws nothing by
    itself, unless the scenario is about that."""

    def __init__(self, fen: str, seat: int = 0, *, draws: bool = False, **hands: str) -> None:
        state = R11.setup(ChessConfig(white=0, events_mode=EventsMode.RANDOM), SEED)
        white, black = (
            tuple(f"chess.{name}" for name in hands.get(side, "").split())
            for side in ("white", "black")
        )
        state = replace(
            state,
            pos=from_fen(fen),
            hands=(white, black),
            chaos_steps=TABLE_STEPS if draws else -TABLE_STEPS * 100,
        )
        # as if the turn had just begun here
        self.state = R11._mark_turn(replace(state, seen=(R11._key(state),)))
        self.seat = seat
        self.views: list[dict[str, Any]] = [R11.view(self.state, seat)]

    def act(self, action: Action) -> CardGame:
        self.state = R11.apply(self.state, action).state
        self.views.append(R11.view(self.state, self.seat))
        return self

    def mv(self, moves: str) -> CardGame:
        for text in moves.split():
            seat = R11.seat_to_move(self.state)
            self.act(Action("move", seat, square(text[:2]), square(text[2:4]), text[4:]))
        return self

    def play(self, name: str, squares: str = "") -> CardGame:
        """The side to move plays a card of its hand, on these squares."""
        seat = R11.seat_to_move(self.state)
        index = self.state.hands[seat].index(f"chess.{name}")
        chosen = tuple(square(text) for text in squares.split())
        return self.act(Action("play_card", seat, index=index, squares=chosen))

    def choose(self, index: int) -> CardGame:
        return self.act(Action("choose", R11.seat_to_move(self.state), index=index))


ROOKS = "r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"
LINE = "a4 b5 c6 h3"
MIDDLE = "r4rk1/1b3ppp/p1n2n2/3p4/3P4/P1N2N2/1B3PPP/R4RK1 w - - 0 11"
BACK_RANK = "4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 11"  # Re1 is mate
RUNNER = "4k3/P7/8/8/8/8/7p/4K3 w - - 0 1"


def _saves() -> CardGame:
    return CardGame(BACK_RANK, white="wall").mv("e8e1")


CARD_SCENARIOS: dict[str, Callable[[], CardGame]] = {
    "lava_announced": lambda: CardGame(MIDDLE, white="lava").play("lava", "b5 e4 f5 g5"),
    "lava_live": lambda: CardGame(MIDDLE, white="lava").play("lava", "b5 e4 f5 g5").mv("h2h3 h7h6"),
    # the rook goes onto the live Lava and burns when its side's turn comes
    "lava_burns": lambda: (
        CardGame(ROOKS, white="lava").play("lava", LINE).mv("e1d1 e8d8 a1a4 d8c8")
    ),
    "ice_slides": lambda: CardGame(ROOKS, white="ice").play("ice", LINE).mv("e1d1 e8d8 a1a4"),
    "ice_holds": lambda: (
        CardGame("4k3/8/8/8/R7/8/8/4K3 w - - 0 1", black="ice")
        .mv("e1d1")
        .play("ice", "b5 c6 h3 d4")
        .mv("e8e7 a4d4 e7e8 d1e1")
    ),
    "walls_two_turns": lambda: CardGame(MIDDLE, white="wall").play("wall", "e4 e5").mv("h2h3 h7h6"),
    "walls_fall": lambda: (
        CardGame(MIDDLE, white="wall")
        .play("wall", "e4 e5")
        .mv("h2h3 h7h6 g1h2 g8h8 h2g1 h8g8 g1h1")
    ),
    "walls_save_mate": _saves,
    "walls_after_save": lambda: _saves().play("wall", "f1 d4").mv("h2h3 g8f8"),
    "coronation_announced": lambda: CardGame(
        "4k3/8/8/P7/7p/8/8/4K3 w - - 0 1", white="coronation"
    ).play("coronation"),
    "coronation_live": lambda: (
        CardGame("4k3/8/8/P7/7p/8/8/4K3 w - - 0 1", white="coronation")
        .play("coronation")
        .mv("e1d1 e8d8")
    ),
    "coronation_promotes": lambda: (
        CardGame("4k3/8/8/P7/7p/8/8/4K3 w - - 0 1", white="coronation")
        .play("coronation")
        .mv("e1d1 e8d8 a5a6q h4h3q")
    ),
    "swap_announced": lambda: CardGame(MIDDLE, white="role_swap").play("role_swap", "c3 f8"),
    "swap_live": lambda: (
        CardGame(MIDDLE, white="role_swap").play("role_swap", "c3 f8").mv("h2h3 h7h6")
    ),
    "swap_ends": lambda: (
        CardGame(MIDDLE, white="role_swap")
        .play("role_swap", "c3 f8")
        .mv("h2h3 h7h6 g1h2 g8h8 h2g1 h8g8 g1h2 g8h8")
    ),
    "shield_two": lambda: CardGame(MIDDLE, white="shield").play("shield").mv("f3e5"),
    "shield_one": lambda: CardGame(MIDDLE, white="shield").play("shield").mv("f3e5 h7h6 h2h3"),
    "shield_breaks": lambda: CardGame(MIDDLE, white="shield").play("shield").mv("c3d5 h7h6 d5e7"),
    "haste_second": lambda: CardGame(MIDDLE, white="haste").play("haste").mv("f3e5"),
    "haste_over": lambda: CardGame(MIDDLE, white="haste").play("haste").mv("f3e5 h2h3"),
    "haste_left_out": lambda: (
        CardGame(MIDDLE, white="haste").play("haste").mv("f3e5").act(Action("end_turn", 0))
    ),
    "haste_by_the_other": lambda: (
        CardGame(MIDDLE, black="haste").mv("h2h3").play("haste").mv("f6e4 h7h6")
    ),
    "mutation_waits": lambda: CardGame(RUNNER, white="mutation").play("mutation"),
    "mutation_promotes": lambda: CardGame(RUNNER, white="mutation").play("mutation").mv("a7a8z"),
    "offers": lambda: CardGame(MIDDLE, white="metamorphosis").play("metamorphosis"),
    "changed_piece": lambda: _changed(),
    "new_pieces": lambda: _new_pieces(),
    "fog_on_me": lambda: CardGame(MIDDLE, black="fog").mv("h2h3").play("fog").mv("f6e4 c3e4 d5e4"),
    "fog_mine": lambda: CardGame(MIDDLE, white="fog").play("fog").mv("f3e5 h7h6 h2h3"),
    "bot_plays_shield": lambda: CardGame(MIDDLE, black="shield").mv("h2h3").play("shield"),
    "three_cards": lambda: (
        CardGame(MIDDLE, white="lava shield metamorphosis", black="lava")
        .mv("h2h3")
        .play("lava", "b5 e4 f5 g5")
        .mv("h7h6")
    ),
    "two_plays_one_turn": lambda: (
        CardGame(MIDDLE, black="shield wall").mv("h2h3").play("wall", "e3 e5").play("shield")
    ),
    "drawn_by_the_table": lambda: CardGame(MIDDLE, draws=True).mv("h2h3 h7h6"),
    "new_card": lambda: CardGame(MIDDLE.replace(" 11", " 14"), white="shield", black="wall").mv(
        "h2h3 h7h6"
    ),
}


def _changed() -> CardGame:
    """Of what is offered, a change that wears off."""
    game = CardGame(MIDDLE, white="metamorphosis").play("metamorphosis")
    offers = game.views[-1]["you"]["offers"]
    return game.choose(next(i for i, offer in enumerate(offers) if offer["turns"])).mv("g1h1")


def _new_pieces() -> CardGame:
    """A rook of white's is a Chanceler and a bishop of black's an Arcebispo, for a time; the
    Chanceler is taken, and counts as the rook it was."""
    game = CardGame(MIDDLE, white="metamorphosis", black="metamorphosis")
    for offer, moves in (
        (Offer(square("a1"), "c", 3), "a1b3 h7h6"),
        (Offer(square("b7"), "a", 3), "b7d6 b3c5 d6c5"),
    ):
        if R11.seat_to_move(game.state) == 0 and offer.to == "a":
            game.mv("h2h3")
        game.play("metamorphosis")
        *others, effect = game.state.effects
        game.state = replace(game.state, effects=(*others, replace(effect, offers=(offer,))))
        game.views[-1] = R11.view(game.state, game.seat)
        game.choose(0).mv(moves)
    return game


def _dump(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n"


def _recorded(games: Mapping[str, Callable[[], Game | CardGame]]) -> str:
    made = {name: make() for name, make in games.items()}
    return _dump({name: {"seat": game.seat, "views": game.views} for name, game in made.items()})


def _deck() -> str:
    """The cards in the engine's order: how many squares each asks for, how many turns it lasts
    (null: until something else ends it); and every reason a card may have not to be played."""
    state = CardGame(MIDDLE).state
    cards = [
        {
            "id": card.id,
            "rarity": card.rarity.value,
            "board": card.board,
            "at_once": card.at_once,
            "count": card.need(state, 0, False).count,
            "turns": card.turns or None,
        }
        for card in CHESS_DECK
    ]
    return _dump({"cards": cards, "blocks": BLOCKS})


FILES: dict[Path, Callable[[], str]] = {
    OUT: lambda: _recorded(SCENARIOS),
    CARDS: lambda: _recorded(CARD_SCENARIOS),
    DECK: _deck,
}


def main() -> None:
    for path, build in FILES.items():
        text = build()
        if "--check" not in sys.argv:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            print(f"wrote {path} ({len(text) // 1024} KB)")
        elif not path.exists() or path.read_text() != text:
            sys.exit(f"{path} is out of date: run `uv run python -m scripts.chess_view_fixtures`")


if __name__ == "__main__":
    main()
