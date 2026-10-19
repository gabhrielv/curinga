"""Real server views for the chess table's tests (frontend/src/games/chess/fixtures/views.json).

Every kind of move, chaos effect and ending the table must tell is played here on the real engine,
and the views one seat receives after each action are written down: the table's controller is
tested on exactly what the server sends. Run from backend/:

    uv run python -m scripts.chess_view_fixtures [--check]

``--check`` fails when the file on disk differs from what the engine produces now (CI keeps the
fixtures honest).
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

from app.engine.catalog import CATALOG
from app.engine.chess.board import from_fen, square
from app.engine.chess.events import FOG, ICE, LAVA
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, HandRule
from app.engine.events.catalog import ActiveEvent
from app.engine.events.modes import EventsMode

OUT = Path(__file__).resolve().parents[2] / "frontend/src/games/chess/fixtures/views.json"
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


def build() -> str:
    data: dict[str, Any] = {}
    for name, make in SCENARIOS.items():
        game = make()
        data[name] = {"seat": game.seat, "views": game.views}
    return json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n"


def main() -> None:
    text = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit(f"{OUT} is out of date: run `uv run python -m scripts.chess_view_fixtures`")
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    print(f"wrote {OUT} ({len(SCENARIOS)} scenarios)")


if __name__ == "__main__":
    main()
