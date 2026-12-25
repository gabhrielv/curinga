"""Real server views for the chess table's tests (frontend/src/games/chess/fixtures/), and the deck.

Every kind of move, chaos effect and ending the table must tell is played here on the real engine,
and the views one seat receives after each action are written down: the table's controller is
tested on exactly what the server sends. ``views.json`` holds plain chess, ``cards.json`` the ten
chaos cards, ``duels.json`` a run's fights, and ``cards/deck.json`` lists those cards as the engine
has them: the table reads each one's rarity there. Run from backend/:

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

from app.engine.chess.board import from_fen, square, square_name
from app.engine.chess.cards import CHESS_DECK
from app.engine.chess.movegen import CAPTURE, legal_moves, uci
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, BossCard, ChessConfig, ChessState, Offer
from app.engine.chess.turns import BLOCKS, TABLE_STEPS
from app.engine.events.modes import EventsMode
from app.engine.house import Duel, HouseTerms

CHESS = Path(__file__).resolve().parents[2] / "frontend/src/games/chess"
OUT, CARDS = CHESS / "fixtures/views.json", CHESS / "fixtures/cards.json"
DUELS = CHESS / "fixtures/duels.json"
DECK = CHESS / "cards/deck.json"
R = ChessRules()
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


def start(seat: int = 0, *, fen: str | None = None, **config: Any) -> Game:
    state = R.setup(ChessConfig(white=0, **config), SEED)
    if fen:
        pos = from_fen(fen)
        state = replace(state, pos=pos)
        state = replace(state, seen=(R._key(state),))
    return Game(state, seat)


CASTLES = "r3k2r/pppqbppp/2np1n2/4p3/4P3/2NP1N2/PPPQBPPP/R3K2R w KQkq - 0 1"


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
    "no_clock": lambda: start(clock_ms=0).mv("e2e4 e7e5"),
}


# ------------------------------------------------------------------ the ten cards
class CardGame:
    """One scenario of the cards, from a position and the two hands. The table draws nothing by
    itself, unless the scenario is about that."""

    def __init__(
        self,
        fen: str,
        seat: int = 0,
        *,
        draws: bool = False,
        config: Mapping[str, Any] | None = None,
        **hands: str,
    ) -> None:
        state = R.setup(ChessConfig(white=0, events_mode=EventsMode.RANDOM, **(config or {})), SEED)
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
        self.state = R._mark_turn(replace(state, seen=(R._key(state),)))
        self.seat = seat
        self.views: list[dict[str, Any]] = [R.view(self.state, seat)]

    def act(self, action: Action) -> CardGame:
        self.state = R.apply(self.state, action).state
        self.views.append(R.view(self.state, self.seat))
        return self

    def mv(self, moves: str) -> CardGame:
        for text in moves.split():
            seat = R.seat_to_move(self.state)
            self.act(Action("move", seat, square(text[:2]), square(text[2:4]), text[4:]))
        return self

    def play(self, name: str, squares: str = "") -> CardGame:
        """The side to move plays a card of its hand, on these squares."""
        seat = R.seat_to_move(self.state)
        index = self.state.hands[seat].index(f"chess.{name}")
        chosen = tuple(square(text) for text in squares.split())
        return self.act(Action("play_card", seat, index=index, squares=chosen))

    def choose(self, index: int) -> CardGame:
        return self.act(Action("choose", R.seat_to_move(self.state), index=index))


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
    # white's rook goes onto the Lava and off it with a Pressa, as black's burns there
    "lava_crossed": lambda: (
        CardGame(ROOKS, white="lava haste")
        .play("lava", LINE)
        .mv("e1e2 e8d8 a1h1 a8a4")
        .play("haste")
        .mv("h1h3 h3g3")
    ),
    "ice_slides": lambda: CardGame(ROOKS, white="ice").play("ice", LINE).mv("e1d1 e8d8 a1a4"),
    "ice_holds": lambda: (
        CardGame("4k3/8/8/8/R7/8/8/4K3 w - - 0 1", black="ice")
        .mv("e1d1")
        .play("ice", "b5 c6 h3 d4")
        .mv("e8e7 a4d4 e7e8 d1e1")
    ),
    "ice_knocks_out": lambda: (
        CardGame(ROOKS.replace("/8/8/8/8/8/8/", "/8/8/n7/8/8/8/"), white="ice")
        .play("ice", LINE)
        .mv("e1d1 e8d8 a1a4")
    ),
    "ice_melts": lambda: (
        CardGame("4k3/8/8/8/R7/8/8/4K3 w - - 0 1", black="ice")
        .mv("e1d1")
        .play("ice", "b5 c6 h3 d4")
        .mv("e8e7 a4d4 e7e8 d1e1 e8e7 e1d1 e7e8 d1e1 e8e7 e1d1")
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
    # my knight stands in the half the Fog hides, and takes a pawn there
    "fog_entered": lambda: CardGame(MIDDLE, black="fog").mv("f3e5").play("fog").mv("h7h6 e5f7"),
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
    # improved, as a run deals them
    "plus_hand": lambda: CardGame(MIDDLE, white="lava+ shield+ haste+"),
    "plus_lava": lambda: (
        CardGame(MIDDLE, white="lava+").play("lava+", "b5 e4 f5 g5 c4 h4").mv("h2h3 h7h6")
    ),
    "plus_ice_theirs": lambda: (
        CardGame(MIDDLE, black="ice+").mv("h2h3").play("ice+", "b5 e4 f5 g5 c4 h4").mv("h7h6 g1h2")
    ),
    "plus_wall": lambda: (
        CardGame(MIDDLE, white="wall+").play("wall+", "e4 e5 c4").mv("h2h3 h7h6 g1h2 g8h8")
    ),
    "plus_coronation": lambda: (
        CardGame("4k3/8/8/7p/P7/8/8/4K3 w - - 0 1", white="coronation+")
        .play("coronation+")
        .mv("e1d1 e8f8 a4a5q h5h4q")
    ),
    "plus_swap": lambda: (
        CardGame(MIDDLE, white="role_swap+")
        .play("role_swap+", "c3 f8")
        .mv("h2h3 h7h6 g1h2 g8h8 h2g1")
    ),
    "plus_shield": lambda: (
        CardGame(MIDDLE, white="shield+").play("shield+").mv("f3e5 h7h6 h2h3 g8h8 g1h2 h8g8")
    ),
    "plus_shield_theirs": lambda: (
        CardGame(MIDDLE, black="shield+").mv("h2h3").play("shield+").mv("f6e4")
    ),
    "plus_haste": lambda: CardGame(MIDDLE, white="haste+").play("haste+").mv("f3e5 e5c6"),
    "plus_mutation": lambda: (
        CardGame("4k3/8/P7/8/8/8/7p/4K3 w - - 0 1", white="mutation+").play("mutation+").mv("a6a7z")
    ),
    "plus_metamorphosis": lambda: (
        CardGame(MIDDLE, white="metamorphosis+").play("metamorphosis+").choose(0)
    ),
    "plus_fog_theirs": lambda: (
        CardGame(MIDDLE, black="fog+").mv("h2h3").play("fog+").mv("f6e4 c3e4 d5e4 g1h2 e4f3 g2f3")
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
        if R.seat_to_move(game.state) == 0 and offer.to == "a":
            game.mv("h2h3")
        game.play("metamorphosis")
        *others, effect = game.state.effects
        game.state = replace(game.state, effects=(*others, replace(effect, offers=(offer,))))
        game.views[-1] = R.view(game.state, game.seat)
        game.choose(0).mv(moves)
    return game


# ------------------------------------------------------------------ a run's fight
HANGING = "5rk1/1b3ppp/p1n2n2/3r4/3P4/P1N2N2/1B3PPP/R4RK1 w - - 0 5"  # Nxd5 takes a rook
MATE_IN_ONE = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 21"


class Fight(CardGame):
    """Me (seat 0, white) with the house's account and a boss's rule (``table``)."""

    def __init__(
        self, fen: str, terms: Mapping[str, Any] | None = None, hand: str = "", **table: Any
    ) -> None:
        owed = HouseTerms(**{"debt": 12_000, "limit": 50_000, "base": 1000, **(terms or {})})
        config = {"clock_ms": 0, "takeback_seats": (0,), "duel": Duel(0, owed), **table}
        super().__init__(fen, config=config, white=hand, black="shield")

    def ask(self, *cards: str) -> Fight:
        """A card asked for, and these on offer instead of the ones the house drew."""
        self.act(Action("ask_card", 0))
        assert self.state.house is not None
        offer = tuple(f"chess.{name}" for name in cards)
        self.state = replace(self.state, house=replace(self.state.house, offer=offer))
        self.views[-1] = R.view(self.state, 0)
        return self


def _boss(card: str, every: int, squares: str | None = None) -> dict[str, Any]:
    return {"boss_card": BossCard(f"chess.{card}", every, *([squares] if squares else []))}


DUEL_SCENARIOS: dict[str, Callable[[], CardGame]] = {
    # I keep the second card on offer, and take a rook: a step
    "duel": lambda: (
        Fight(HANGING, hand="wall")
        .ask("lava", "haste")
        .act(Action("take_card", 0, index=1))
        .mv("c3d5 f6d5")
    ),
    "duel_three": lambda: Fight(MIDDLE, {"shown": 3, "swaps": 1}).ask("lava", "haste", "mutation"),
    "duel_lava": lambda: Fight(MIDDLE.replace(" 11", " 4"), **_boss("lava", 6, "king")).mv(
        "h2h3 h7h6 g1h1 g8h8 h1g1"
    ),
    "duel_takeback": lambda: Fight(MIDDLE).mv("h2h3 h7h6"),
    "duel_grandmaster": lambda: Fight(MIDDLE, **_boss("fog", 10), takeback_seats=()).mv(
        "h2h3 h7h6"
    ),
    "duel_won": lambda: Fight(MATE_IN_ONE).mv("a1a8"),
    "duel_lost": lambda: Fight("r5k1/5ppp/8/8/8/8/1P3PPP/6K1 w - - 0 21").mv("b2b3 a8a1"),
}


def _dump(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n"


def _recorded(games: Mapping[str, Game | CardGame]) -> str:
    return _dump({name: {"seat": game.seat, "views": game.views} for name, game in games.items()})


def with_every_card(games: dict[str, CardGame]) -> dict[str, CardGame]:
    """These matches, and one more for each card none of them plays: a new card is on the table's
    tests before anyone writes a scenario for it (wave 1 spec §12.8)."""
    played = {play.card_id for game in games.values() for play in game.state.plays}
    new = [card.id.removeprefix("chess.") for card in CHESS_DECK if card.id not in played]
    return games | {f"first_{name}": _first(name) for name in new}


def _first(name: str) -> CardGame:
    """The card played on what it suggests, and then two quiet moves of each side."""
    game = CardGame(MIDDLE, white=name)
    need = R.turns.needs(game.state, 0)[0]
    game.play(name, " ".join(square_name(sq) for sq in need.suggest))
    if R.turns.offers(game.state):
        game.choose(0)
    for _ in range(4):
        moves = legal_moves(game.state.pos)
        quiet = [move for move in moves if not move.flags & CAPTURE and not move.promotion]
        game.mv(uci((quiet or moves)[0]))
    return game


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
    OUT: lambda: _recorded({name: make() for name, make in SCENARIOS.items()}),
    CARDS: lambda: _recorded(with_every_card({n: make() for n, make in CARD_SCENARIOS.items()})),
    DUELS: lambda: _recorded({name: make() for name, make in DUEL_SCENARIOS.items()}),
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
