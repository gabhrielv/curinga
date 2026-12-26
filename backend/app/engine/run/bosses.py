"""The nine bosses, three an act: each is one game with one rule of its own (F4 spec §7). A new one
is one more entry here, for what it does (``options`` are keywords of its game's config), and one
more line of difficulty.py, for how much."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from app.engine.blackjack.rules import BASE_TARGET
from app.engine.chess.state import BossCard
from app.engine.run.difficulty import BOSSES as LINES
from app.engine.run.difficulty import CHIPS


@dataclass(frozen=True, slots=True)
class Boss:
    id: str
    act: int
    game: str
    options: Mapping[str, Any] = field(default_factory=dict)
    style: str | None = None  # how a poker one plays
    chess: str | None = None  # who plays a chess one

    @property
    def numbers(self) -> dict[str, int]:
        """What the words of its rule are told with, so that they never say an old number."""
        line = LINES[self.id]
        told = {"every": line.every, "stands": line.offset and BASE_TARGET - line.offset}
        return {name: number for name, number in told.items() if number}


def _chips(name: str) -> dict[str, Any]:
    return {"seat_chips": (CHIPS, LINES[name].chips)}


def _card(name: str, card: str, *aim: Any) -> dict[str, Any]:
    return {"boss_card": BossCard(card, LINES[name].every, *aim)}


def _every(name: str, option: str) -> dict[str, Any]:
    return {option: LINES[name].every}


def _boss(
    id: str, act: int, game: str, *options: Mapping[str, Any], style: str | None = None
) -> Boss:
    """What a boss does, with its numbers from difficulty.py."""
    given: dict[str, Any] = {} if game == "chess" else _chips(id)
    for option in options:
        given |= option
    return Boss(id, act, game, given, style, LINES[id].chess)


_ALL = (
    _boss(
        "iron_dealer",
        1,
        "blackjack",
        {"min_bet": LINES["iron_dealer"].min_bet},
        _every("iron_dealer", "min_bet_doubles_every"),
    ),
    _boss("fortune_teller", 1, "poker", _every("fortune_teller", "peek_every"), style="fisher"),
    _boss("gravedigger", 1, "chess", _card("gravedigger", "chess.lava", "king")),
    _boss("landlady", 2, "blackjack", {"dealer_offset": LINES["landlady"].offset}),
    _boss("baron", 2, "poker", {"gift_on_ask": True}, style="rock"),
    _boss("ice_queen", 2, "chess", _card("ice_queen", "chess.ice", "best")),
    _boss("illusionist", 3, "blackjack", _every("illusionist", "limit_moves_every")),
    _boss("magnate", 3, "poker", _every("magnate", "hands_per_level"), style="maniac"),
    _boss("grandmaster", 3, "chess", _card("grandmaster", "chess.fog"), {"takeback_seats": ()}),
)
BOSSES: Mapping[str, Boss] = {boss.id: boss for boss in _ALL}
