"""Opening names and the opening book (spec F3 §5.5), from the Lichess list (CC0).

A position is "in the book" when a named line passes through it; the book knows its name (if a
line ends there) and the moves the lines continue with. Only clean positions qualify: no terrain
and only standard pieces. The book is generated (openings_data.py), never built at run time.
"""

from __future__ import annotations

from app.engine.chess.board import Position, extra_of, kind_of
from app.engine.chess.book import book_key
from app.engine.chess.openings_data import NAMED, NEXT


def _clean(pos: Position) -> bool:
    if pos.ice or pos.lava:
        return False
    return all(not p or (kind_of(p) in "pnbrqk" and not extra_of(p)) for p in pos.board)


def opening_at(pos: Position) -> tuple[str, str] | None:
    """(ECO, name) when a named line ends at this position."""
    return NAMED.get(book_key(pos)) if _clean(pos) else None


def book_moves(pos: Position) -> tuple[str, ...]:
    """The UCI moves the named lines continue with from here (empty out of the book)."""
    return NEXT.get(book_key(pos), ()) if _clean(pos) else ()


def in_book(pos: Position) -> bool:
    if not _clean(pos):
        return False
    key = book_key(pos)
    return key in NAMED or key in NEXT


def family(name: str) -> str:
    """'Sicilian Defense: Najdorf Variation' -> 'Sicilian Defense' (the part the UI translates)."""
    return name.split(":")[0].split(",")[0].strip()
