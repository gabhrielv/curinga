"""Squares, pieces and positions (spec F3 §5.1).

The board is a tuple of 64 squares, a8 = 0 ... h1 = 63 (row 0 is the 8th rank). A square holds 0
when empty, or a piece packed in a small int, so the search copies boards cheaply:

    bit 0       1 (an occupied square is never 0)
    bit 1       colour: 0 white, 1 black
    bits 2-5    kind: index into KINDS ("pnbrqkcaz")
    bits 6+     the piece's id, stable across moves (what a card marks follows it)

A piece moves by its **atoms** (pawn, knight, bishop, rook, king): the queen is bishop + rook, the
Chancellor rook + knight, the Archbishop bishop + knight and the Amazon all three, so no combined
piece needs a special case.
"""

from __future__ import annotations

from dataclasses import dataclass, field

WHITE, BLACK = 0, 1

PAWN, KNIGHT, BISHOP, ROOK, KING = 1, 2, 4, 8, 16
# c = Chancellor (rook + knight), a = Archbishop (bishop + knight), z = Amazon (queen + knight)
KINDS = "pnbrqkcaz"
KIND_ATOMS = (
    PAWN,
    KNIGHT,
    BISHOP,
    ROOK,
    BISHOP | ROOK,
    KING,
    ROOK | KNIGHT,
    BISHOP | KNIGHT,
    BISHOP | ROOK | KNIGHT,
)
VALUES = {"p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 0, "c": 8, "a": 7, "z": 12}
STANDARD_PROMOTIONS = "qrbn"
AMAZON_PROMOTIONS = "z" + STANDARD_PROMOTIONS  # Mutação: a colour's next promotion

_KIND_INDEX = {kind: i for i, kind in enumerate(KINDS)}
KIND_BITS = 0x3C
SHAPE = 0x3F  # everything but the id: what a position "looks like"

# Castling rights, one bit each.
WK, WQ, BK, BQ = 1, 2, 4, 8
FILES = "abcdefgh"


def piece(color: int, kind: str, uid: int = 0) -> int:
    return 1 | (color << 1) | (_KIND_INDEX[kind] << 2) | (uid << 6)


def color_of(p: int) -> int:
    return (p >> 1) & 1


def kind_of(p: int) -> str:
    return KINDS[(p >> 2) & 15]


def atoms_of(p: int) -> int:
    return KIND_ATOMS[(p >> 2) & 15]


def uid_of(p: int) -> int:
    return p >> 6


def shape_of(p: int) -> int:
    """The piece without its id: two positions that look the same compare equal."""
    return p & SHAPE


def with_kind(p: int, kind: str) -> int:
    return piece(color_of(p), kind, uid_of(p))


def square(name: str) -> int:
    """'e4' -> 36."""
    if len(name) != 2 or name[0] not in FILES or name[1] not in "12345678":
        raise ValueError(f"not a square: {name!r}")
    return (8 - int(name[1])) * 8 + FILES.index(name[0])


def square_name(sq: int) -> str:
    return FILES[sq % 8] + str(8 - sq // 8)


def file_of(sq: int) -> int:
    return sq % 8


def row_of(sq: int) -> int:
    """0 is the 8th rank, 7 the 1st."""
    return sq // 8


def is_light(sq: int) -> bool:
    return (sq // 8 + sq % 8) % 2 == 0


QUIET_SECOND, FREE_SECOND = 1, 2  # Position.second


@dataclass(slots=True, unsafe_hash=True)
class Position:
    """What the move generator needs: pieces, the side to move, castling, en passant, the
    clocks for the 50-move rule, the terrain that changes how pieces land, the pieces the Ice
    holds in place, and which pieces each side may promote to.

    Nobody changes one: ``replace`` makes another. It is not ``frozen`` only because the search
    makes thousands a second, and a frozen dataclass takes three times as long to build."""

    board: tuple[int, ...]
    turn: int = WHITE
    castling: int = 0
    ep: int = -1  # the square a pawn just skipped, or -1
    halfmove: int = 0  # plies since the last capture or pawn move
    fullmove: int = 1
    kings: tuple[int, int] = (-1, -1)  # each side's king square
    ice: frozenset[int] = field(default_factory=frozenset)
    lava: frozenset[int] = field(default_factory=frozenset)
    promotions: tuple[str, str] = (STANDARD_PROMOTIONS, STANDARD_PROMOTIONS)
    locked: frozenset[int] = field(default_factory=frozenset)  # pieces the Ice holds in place
    # Muralha: empty squares no piece enters nor crosses (a knight jumps over them)
    walls: frozenset[int] = field(default_factory=frozenset)
    # the row each colour's pawn promotes on, white at or before it (row 0 = rank 8), black at
    # or after it; Coroação moves them in
    promo_rows: tuple[int, int] = (0, 7)
    # the same row for one colour's next promotion alone (Mutação upgraded)
    early: tuple[int, int] = (0, 7)
    # Pressa: the side to move plays the second of its two moves, which gives no check and, but
    # for ``FREE_SECOND``, takes nothing
    second: int = 0
    # Escudo: squares of pieces that cannot be captured (they still attack and give check)
    shielded: frozenset[int] = field(default_factory=frozenset)


def find_kings(board: tuple[int, ...]) -> tuple[int, int]:
    kings = [-1, -1]
    for sq, p in enumerate(board):
        if p and kind_of(p) == "k":
            kings[color_of(p)] = sq
    return kings[0], kings[1]


START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
_FEN_KINDS = {"p", "n", "b", "r", "q", "k"}


def from_fen(fen: str) -> Position:
    """A standard position (ids follow square order: a8 = 1 ...)."""
    parts = fen.split()
    if len(parts) != 6:
        raise ValueError("a FEN has six fields")
    rows = parts[0].split("/")
    if len(rows) != 8:
        raise ValueError("a FEN board has eight rows")
    board: list[int] = []
    uid = 1
    for row in rows:
        for ch in row:
            if ch.isdigit():
                board.extend([0] * int(ch))
                continue
            kind = ch.lower()
            if kind not in _FEN_KINDS:
                raise ValueError(f"unknown piece {ch!r}")
            board.append(piece(WHITE if ch.isupper() else BLACK, kind, uid))
            uid += 1
        if len(board) % 8:
            raise ValueError("a FEN row holds eight squares")
    if len(board) != 64:
        raise ValueError("a FEN board holds 64 squares")
    rights = 0
    for ch in parts[2]:
        rights |= {"K": WK, "Q": WQ, "k": BK, "q": BQ, "-": 0}[ch]
    cells = tuple(board)
    return Position(
        board=cells,
        turn=WHITE if parts[1] == "w" else BLACK,
        castling=rights,
        ep=-1 if parts[3] == "-" else square(parts[3]),
        halfmove=int(parts[4]),
        fullmove=int(parts[5]),
        kings=find_kings(cells),
    )


def to_fen(pos: Position) -> str:
    """Only for standard pieces (Stockfish and python-chess know no Chancellor)."""
    rows: list[str] = []
    for r in range(8):
        out, empty = "", 0
        for f in range(8):
            p = pos.board[r * 8 + f]
            if not p:
                empty += 1
                continue
            kind = kind_of(p)
            if kind not in _FEN_KINDS:
                raise ValueError("this position holds a piece FEN cannot write")
            if empty:
                out, empty = out + str(empty), 0
            out += kind.upper() if color_of(p) == WHITE else kind
        rows.append(out + (str(empty) if empty else ""))
    rights = "".join(
        c for bit, c in ((WK, "K"), (WQ, "Q"), (BK, "k"), (BQ, "q")) if pos.castling & bit
    )
    ep = square_name(pos.ep) if pos.ep >= 0 else "-"
    side = "w" if pos.turn == WHITE else "b"
    return f"{'/'.join(rows)} {side} {rights or '-'} {ep} {pos.halfmove} {pos.fullmove}"


def start() -> Position:
    return from_fen(START_FEN)
