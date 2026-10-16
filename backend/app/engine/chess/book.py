"""Building the opening book (spec F3 §5.5): scripts/gen_openings.py runs it once and stores the
result in openings_data.py, which openings.py reads; no server builds the book at run time."""

from __future__ import annotations

from collections.abc import Iterable

from app.engine.chess.board import Position, start, to_fen
from app.engine.chess.movegen import make, move_from_uci

Book = tuple[dict[str, tuple[str, str]], dict[str, tuple[str, ...]]]


def book_key(pos: Position) -> str:
    """The FEN without its move counters: the pieces, who moves, castling and en passant."""
    return " ".join(to_fen(pos).split()[:4])


def build(lines: Iterable[tuple[str, str, str]]) -> Book:
    """Replays each (ECO, name, UCI moves) line with the engine's move generator: the name of the
    position each line ends at, and the moves the lines continue with from each one they pass."""
    named: dict[str, tuple[str, str]] = {}
    nexts: dict[str, list[str]] = {}
    for eco, name, moves in lines:
        pos = start()
        for text in moves.split():
            options = nexts.setdefault(book_key(pos), [])
            if text not in options:
                options.append(text)
            pos = make(pos, move_from_uci(pos, text))
        named.setdefault(book_key(pos), (eco, name))
    return named, {key: tuple(options) for key, options in nexts.items()}
