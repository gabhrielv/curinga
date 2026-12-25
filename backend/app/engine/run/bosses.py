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
    style: str | None = None  # how a poker one plays; at 21 and chess the act says it


_ALL = (
    Boss("iron_dealer", 1, "blackjack", {"min_bet": 50, "min_bet_doubles_every": 3}),
    Boss("fortune_teller", 1, "poker", {"peek_every": 3}, style="fisher"),
    Boss("gravedigger", 1, "chess", {"boss_card": BossCard("chess.lava", 6, "king")}),
    Boss("landlady", 2, "blackjack", {"dealer_offset": 3}),
    Boss("baron", 2, "poker", {"gift_on_ask": True}, style="rock"),
    Boss("ice_queen", 2, "chess", {"boss_card": BossCard("chess.ice", 8, "best")}),
    Boss("illusionist", 3, "blackjack", {"limit_moves_every": 2, "seat_chips": (1000, 800)}),
    Boss("magnate", 3, "poker", {"seat_chips": (1000, 2000), "hands_per_level": 5}, style="maniac"),
    Boss(
        "grandmaster",
        3,
        "chess",
        {"boss_card": BossCard("chess.fog", 10), "takeback_seats": ()},
    ),
)
BOSSES: Mapping[str, Boss] = {boss.id: boss for boss in _ALL}
