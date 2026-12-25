"""How hard each chess AI plays: one line of numbers a level, and nowhere else.

To make one easier or harder, edit its line and see what came of it, in about a minute:

    uv run python scripts/calibrate_chess.py beginner --against casual

``slips`` and ``slip_cost`` are the ones a person feels most: how often it errs on purpose, and by
how much. They hold in every position. ``elo`` is Stockfish's strength between slips, in normal
chess; the rest is our own search, which plays as soon as there is chaos on the board.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Level:
    elo: int  # Stockfish's: 1,320 is the least it knows
    slips: int  # moves in 100 that are a mistake, made on purpose
    slip_cost: int  # the most a mistake throws away, in centipawns: a pawn is 100, a knight 300
    budget: int  # positions our search may visit for one move: about 9,000 are a second
    card_gain: int  # what a chaos card must give to be played, in centipawns
    card_depth: int  # the moves ahead it reads one
    card_budget: int  # and the positions a whole hand may cost
    sees_ice: bool = True  # the Ice's slide, its knock-outs and the pieces it holds
    plans_ahead: bool = True  # what is announced, and when each card ends


LEVELS = {
    "beginner": Level(
        elo=1320,
        slips=60,
        slip_cost=500,
        budget=600,
        card_gain=260,
        card_depth=1,
        card_budget=4_000,
        sees_ice=False,
        plans_ahead=False,
    ),
    "casual": Level(
        elo=1320,
        slips=20,
        slip_cost=250,
        budget=2_000,
        card_gain=190,
        card_depth=1,
        card_budget=8_000,
        plans_ahead=False,
    ),
    "club": Level(
        elo=1700,
        slips=0,
        slip_cost=0,
        budget=5_000,
        card_gain=130,
        card_depth=2,
        card_budget=14_000,
        plans_ahead=False,
    ),
    "strong": Level(  # about 2 s a move
        elo=2100,
        slips=0,
        slip_cost=0,
        budget=16_000,
        card_gain=80,
        card_depth=2,
        card_budget=18_000,
    ),
}
DEFAULT_LEVEL = "club"
