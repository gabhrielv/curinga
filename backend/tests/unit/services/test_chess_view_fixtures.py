"""The chess table's tests run on real server views (frontend/src/games/chess/fixtures/views.json).
When the engine changes what a view says, the fixtures must be written again, or the table would be
tested against views the server no longer sends."""

from __future__ import annotations

import json
import re
from pathlib import Path

import app.engine.chess.rules as rules
from scripts.chess_view_fixtures import OUT, SCENARIOS, build


def test_the_table_fixtures_match_what_the_engine_sends_now() -> None:
    assert OUT.read_text() == build(), "run `uv run python -m scripts.chess_view_fixtures`"


def test_every_ending_and_chaos_effect_has_a_scenario() -> None:
    names = set(SCENARIOS)
    for wanted in (
        "checkmate",
        "stalemate",
        "insufficient_material",
        "resign",
        "time",
        "draw_agreement",
        "takeback",
        "en_passant",
        "castle_short",
        "castle_long",
        "promotion_queen",
        "promotion_knight",
        "ice_slide",
        "ice_knock_out",
        "ice_holds_and_melts",
        "lava_burns",
        "lava_escape",
        "fog_drawn_black_sees",
        "fog_by_my_card",
        "card_by_white",
        "card_by_black",
        "deal",
        "as_black",
    ):
        assert wanted in names


def test_every_way_a_match_ends_has_a_scenario() -> None:
    """Each reason the engine can end a match with reaches the table in some scenario's last view,
    so the table's stamp and its words for it are tested. The reasons are read from the engine's
    source: a new ending fails here until it gets a scenario."""
    source = Path(rules.__file__).read_text()
    reasons = set(re.findall(r'Result\(.*, "(\w+)"\)', source))
    assert len(reasons) >= 10  # the pattern still finds them
    views = json.loads(OUT.read_text())
    ended = {s["views"][-1]["result"]["reason"] for s in views.values() if s["views"][-1]["result"]}
    assert reasons <= ended, f"no scenario ends by {sorted(reasons - ended)}"
