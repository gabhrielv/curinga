"""The nine bosses, three an act: each is one game with one rule of its own (F4 spec §7). A new one
is one more entry: ``options`` are keywords of its game's config."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from app.engine.chess.state import BossCard


@dataclass(frozen=True, slots=True)
class Boss:
    id: str
    act: int
    game: str
    options: Mapping[str, Any] = field(default_factory=dict)
    style: str | None = None  # how a poker one plays
    level: int | None = None  # how well, as in the ordinary fights of this act; None: of its own


def _with(chips: int) -> Mapping[str, Any]:
    """A boss of the 21 or the poker brings fewer chips than my 1,000: it holds cards from the
    start, gets more all through the fight and has a rule of its own, and losing to it ends the
    run (the numbers: docs/superpowers/specs/2026-12-25-f4-run-numbers.md)."""
    return {"seat_chips": (1000, chips)}


# What makes a chess boss is the card always in its hand, besides the ones it starts with and gets:
# a stronger AI on top of that would be out of reach for most people.
_CHESS_LEVEL = 2  # casual

_ALL = (
    Boss("iron_dealer", 1, "blackjack", {"min_bet": 50, "min_bet_doubles_every": 3, **_with(500)}),
    Boss("fortune_teller", 1, "poker", {"peek_every": 3, **_with(500)}, style="fisher"),
    Boss(
        "gravedigger",
        1,
        "chess",
        {"boss_card": BossCard("chess.lava", 6, "king")},
        level=_CHESS_LEVEL,
    ),
    Boss("landlady", 2, "blackjack", {"dealer_offset": 3, **_with(800)}),
    Boss("baron", 2, "poker", {"gift_on_ask": True, **_with(300)}, style="rock"),
    Boss(
        "ice_queen", 2, "chess", {"boss_card": BossCard("chess.ice", 8, "best")}, level=_CHESS_LEVEL
    ),
    Boss("illusionist", 3, "blackjack", {"limit_moves_every": 2, **_with(600)}),
    Boss("magnate", 3, "poker", {"hands_per_level": 5, **_with(600)}, style="maniac"),
    Boss(
        "grandmaster",
        3,
        "chess",
        {"boss_card": BossCard("chess.fog", 10), "takeback_seats": ()},
        level=_CHESS_LEVEL,
    ),
)
BOSSES: Mapping[str, Boss] = {boss.id: boss for boss in _ALL}
