"""How hard a run is: its numbers, one line for each act and each boss, and nowhere else.

To make something easier or harder, edit its line, then play that fight again and see:
    uv run python scripts/run_odds.py --look gravedigger   # near its target? In minutes
    uv run python scripts/run_odds.py --only gravedigger   # the full measuring, once it is
    uv run python scripts/simulate_run.py

Two things have a file of their own: how well each chess AI plays (app/engine/bots/chess_levels.py)
and what each creditor allows (creditors.py). The measured odds behind these numbers:
docs/superpowers/specs/2026-12-25-f4-run-numbers.md.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from app.engine.events.catalog import Rarity


@dataclass(frozen=True, slots=True, kw_only=True)
class Act:
    card: int  # what the n-th card asked for in a fight costs is n times this
    defeat: int  # what losing a fight adds to the debt; a draw, half
    chess: str  # who plays the chess of an ordinary fight
    chess_elite: str  # and of an elite
    rival: str  # how the 21's rival plays; an elite brings two who play so


ACTS = (
    Act(card=1000, defeat=15_000, chess="beginner", chess_elite="casual", rival="cautious"),
    Act(card=1500, defeat=20_000, chess="casual", chess_elite="club", rival="watchful"),
    Act(card=2000, defeat=25_000, chess="club", chess_elite="strong", rival="sharp"),
)


@dataclass(frozen=True, slots=True, kw_only=True)
class BossLine:
    """A boss of the 21 or the poker brings fewer chips than my 1,000: it holds cards from the
    start, may get more all through the fight and has a rule of its own, and losing to it ends the
    run. A chess one has its card always in hand: a stronger AI on top of that would be out of
    reach for most people."""

    chips: int | None = None  # what it brings to the 21 or the poker
    chess: str | None = None  # who plays its chess: any level of chess_levels.py
    deals: bool = True  # whether it gets more cards during the fight, as I do
    every: int = 0  # how often its rule acts, in rounds, hands or moves
    min_bet: int = 0
    offset: int = 0  # how far the dealer's limit moves


BOSSES: Mapping[str, BossLine] = {
    "iron_dealer": BossLine(chips=500, min_bet=50, every=3),  # the least bet doubles
    "fortune_teller": BossLine(chips=500, every=3),  # sees a card of mine
    "gravedigger": BossLine(chess="casual", deals=False, every=10),  # the Lava comes back
    "landlady": BossLine(chips=800, offset=3),
    "baron": BossLine(chips=300),  # gets a card when I ask for one
    "ice_queen": BossLine(chess="casual", deals=False, every=9),  # the Ice comes back
    "illusionist": BossLine(chips=600, every=2),  # the limit moves
    "magnate": BossLine(chips=600, every=5),  # the blinds go up
    "grandmaster": BossLine(chess="casual", every=10),  # the Fog comes back
}
BOSS_CARDS = 2  # a boss starts with; the others, one less than the act's number, an elite one more

CHIPS = 1000  # mine, and what an ordinary rival brings
HARDER_CHIPS = 25  # % more for each poker bot, each time fights are made harder

# What the house pays and charges, in Fichas unless it says debt
START_FICHAS = 5000
BLESSING_FICHAS, BLESSING_LIMIT = 10_000, 5000
PAYS: Mapping[str, tuple[int, int]] = {"fight": (4000, 6000), "elite": (8000, 10_000)}
SHARE = 15_000  # of a boss
SHELF = {Rarity.COMMON: 8000, Rarity.RARE: 12_000, Rarity.LEGENDARY: 16_000}
STRIP_COST = 5000
SOOTHES = 10_000  # the debt a rest takes off
