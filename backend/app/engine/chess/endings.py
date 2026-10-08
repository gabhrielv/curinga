"""Material that cannot mate (spec F3 §3.2): automatic draws and the time-out exception."""

from __future__ import annotations

from app.engine.chess.board import color_of, extra_of, is_light, kind_of


def _others(board: tuple[int, ...]) -> list[tuple[int, int]]:
    return [(sq, p) for sq, p in enumerate(board) if p and kind_of(p) != "k"]


def _plain_minor(p: int) -> bool:
    return kind_of(p) in "nb" and not extra_of(p)


def insufficient(board: tuple[int, ...]) -> bool:
    """Neither side can ever mate: kings alone, kings and a single bishop or knight, or kings
    and bishops all on squares of one colour. Chancellor and Archbishop always can."""
    others = _others(board)
    if not others:
        return True
    if len(others) == 1 and _plain_minor(others[0][1]):
        return True
    bishops = all(kind_of(p) == "b" and not extra_of(p) for _, p in others)
    return bishops and len({is_light(sq) for sq, _ in others}) == 1


def can_mate(board: tuple[int, ...], color: int) -> bool:
    """Whether ``color`` has mating material, by the same criterion: more than the king and a
    single plain bishop or knight. A flag against a side that cannot mate is a draw."""
    mine = [p for _, p in _others(board) if color_of(p) == color]
    return not (not mine or (len(mine) == 1 and _plain_minor(mine[0])))
