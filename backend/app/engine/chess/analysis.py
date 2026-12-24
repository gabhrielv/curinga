"""The end-of-match review (spec F3 §6.5), pure: given the two best lines of every position of a
finished match (from Stockfish or our own search), the chance of winning after each move on one
common scale, the marks ?? ? ! from the mover's side, and up to four key moments. It never says
which move was better: lines go in, only chances, marks and moments come out."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

BLUNDER, MISTAKE, ONLY_MOVE = 30.0, 15.0, 15.0  # points of winning chance (spec F3 §6.5)
CHAOS_SWING, SWING = 10.0, 15.0  # the least a chaos event or a plain move moves to count
MISSED_MATE = 3  # a mate in this many or fewer that was not played is a key moment
MOMENTS = 4


@dataclass(frozen=True, slots=True)
class Line:
    """One line from the side to move: its first move (UCI) and its score, in centipawns or as
    a mate in ``mate`` moves (negative: the side to move gets mated)."""

    move: str
    cp: int | None = None
    mate: int | None = None


@dataclass(frozen=True, slots=True)
class PlyRecord:
    """One move of the match as the review needs it."""

    color: int  # 0 white, 1 black
    move: str  # UCI, as Stockfish writes it (the square played, not where an Ice slide ends)
    piece: str
    lands: str  # square name where the piece ended
    chaos: str | None = None  # "burn" or "slip" when the ground acted on this move


@dataclass(frozen=True, slots=True)
class PositionEval:
    """The best lines of one position (from its side to move), or how the match ended there."""

    turn: int  # the side to move, 0 white or 1 black: a Pressa gives one side two moves running
    lines: tuple[Line, ...] = ()
    ended: Literal["mate", "draw"] | None = None


def chance(line: Line) -> float:
    """Winning chance in points (0 to 100) for the side to move: the common scale of spec F3 §6.5.
    A mate is 100 or 0."""
    if line.mate is not None:
        return 100.0 if line.mate > 0 else 0.0
    cp = line.cp or 0
    return 50 + 50 * (2 / (1 + math.exp(-0.00368 * cp)) - 1)


def _side_to_move(position: PositionEval) -> float:
    if position.ended == "mate":
        return 0.0  # the side to move is mated
    if position.ended == "draw" or not position.lines:
        return 50.0
    return chance(position.lines[0])


def review(plies: Sequence[PlyRecord], positions: Sequence[PositionEval]) -> dict[str, Any]:
    """``positions`` holds one entry per position: the start and the position after each move.
    The result goes to ``matches.analysis`` and to the players as is."""
    if len(positions) != len(plies) + 1:
        raise ValueError("one position per move, plus the start")
    white = [_chance_of(0, p) for p in positions]
    marks: list[str | None] = []
    moments: list[dict[str, Any]] = []
    for i, ply in enumerate(plies):
        before, after = positions[i], positions[i + 1]
        mine_before, mine_after = _chance_of(ply.color, before), _chance_of(ply.color, after)
        drop = mine_before - mine_after
        marks.append(_mark(ply, before, drop))
        base = {
            "ply": i + 1,
            "color": "white" if ply.color == 0 else "black",
            "piece": ply.piece,
            "square": ply.lands,
            "before": round(mine_before, 1),
            "after": round(mine_after, 1),
        }
        best = before.lines[0] if before.lines else None
        if best and best.mate and 0 < best.mate <= MISSED_MATE and mine_after < 100.0:
            moments.append({**base, "kind": "missed_mate", "mate": best.mate, "size": 100.0})
        elif ply.chaos and abs(drop) >= CHAOS_SWING:
            moments.append({**base, "kind": "chaos", "event": ply.chaos, "size": abs(drop)})
        elif abs(drop) >= SWING:
            moments.append({**base, "kind": "swing", "size": abs(drop)})
    return {
        "chances": [round(c, 1) for c in white],
        "marks": marks,
        "moments": _key_moments(moments),
    }


def _chance_of(color: int, position: PositionEval) -> float:
    """One side's chance in a position, whoever is to move there."""
    mine = _side_to_move(position)
    return mine if position.turn == color else 100.0 - mine


def _mark(ply: PlyRecord, before: PositionEval, drop: float) -> str | None:
    if drop >= BLUNDER:
        return "??"
    if drop >= MISTAKE:
        return "?"
    lines = before.lines
    if (
        len(lines) >= 2
        and lines[0].move == ply.move
        and chance(lines[0]) - chance(lines[1]) >= ONLY_MOVE
    ):
        return "!"
    return None


_PRIORITY = {"missed_mate": 0, "chaos": 1, "swing": 2}


def _key_moments(found: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Missed mates first, then the chaos that mattered, then the biggest swings; at most four,
    told in the order they happened."""
    ranked = sorted(found, key=lambda m: (_PRIORITY[m["kind"]], -m["size"], m["ply"]))[:MOMENTS]
    return [
        {k: v for k, v in m.items() if k != "size"} for m in sorted(ranked, key=lambda m: m["ply"])
    ]
