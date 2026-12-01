"""The chess chaos mechanics shared by the cards and the rules (spec F3 §4).

Timing is counted in plies: ``len(state.history)``. The golden rule (spec F3 §4.3) shapes it: a
piece the chaos changes changes at the start of its owner's opponent's turn, so it never leaves the
side that is not to move in check; random changes never give check at all.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from app.engine.chess.board import (
    BISHOP,
    KNIGHT,
    ROOK,
    Position,
    color_of,
    extra_of,
    kind_of,
    piece,
    uid_of,
    with_kind,
)
from app.engine.chess.movegen import (
    CAPTURE,
    KNOCK,
    Move,
    attacked,
    attacks_from,
    in_check,
    legal_moves,
    make,
)
from app.engine.chess.state import ChessState, Offer, Swap, Temp
from app.engine.core.types import Fact

SWAP_KINDS = "pnbrq"


def find(board: Sequence[int], uid: int) -> int:
    for sq, p in enumerate(board):
        if p and uid_of(p) == uid:
            return sq
    return -1


def plies(state: ChessState) -> int:
    """Plies by turn: a Pressa's first move keeps the turn, so it does not count."""
    return len(state.history) - state.hasted


def haste_moves(pos: Position, captures: bool) -> list[Move]:
    """The second move of a Pressa: never a check, and never a capture or a knock-out unless
    upgraded (``captures``)."""
    return [
        m
        for m in legal_moves(pos)
        if (captures or not m.flags & (CAPTURE | KNOCK)) and not in_check(make(pos, m))
    ]


def turn_start(state: ChessState, color: int) -> int:
    """The ply count at which ``color``'s next turn starts (now, if it is to move)."""
    n = plies(state)
    return n if state.pos.turn == color else n + 1


def turns_until(state: ChessState, color: int, at: int) -> int:
    """How many of ``color``'s turns start before ``at`` plies (what a badge counts down)."""
    n = plies(state)
    first = n if state.pos.turn == color else n + 1
    return 0 if at <= first else (at - first + 1) // 2


def checks_with(board: Sequence[int], sq: int) -> bool:
    """Does the piece on ``sq`` attack the enemy king? (The chaos never gives check alone.)"""
    me = board[sq]
    targets = attacks_from(tuple(board), sq)
    return any(
        board[t] and kind_of(board[t]) == "k" and color_of(board[t]) != color_of(me)
        for t in targets
    )


def _set_piece(state: ChessState, sq: int, p: int) -> ChessState:
    board = list(state.pos.board)
    board[sq] = p
    return replace(state, pos=replace(state.pos, board=tuple(board)))


# ------------------------------------------------------------------------------------- Lava
def burn_at(state: ChessState, color: int) -> int:
    """A piece that lands on the Lava burns at the start of its owner's 2nd turn after landing:
    the owner keeps the whole next turn to move it away."""
    return turn_start(state, color) + 2


def mark_burning(state: ChessState, sq: int) -> ChessState:
    p = state.pos.board[sq]
    uid = uid_of(p)
    kept = tuple(b for b in state.burning if b[0] != uid)
    return replace(state, burning=(*kept, (uid, burn_at(state, color_of(p)))))


def burn(state: ChessState, uid: int) -> tuple[ChessState, list[Fact]]:
    """The Lava takes the piece if it is still there. If removing it would open a line onto the
    enemy king (a position the other side could never face), it waits for its owner's next turn."""
    kept = tuple(b for b in state.burning if b[0] != uid)
    sq = find(state.pos.board, uid)
    if sq < 0 or sq not in state.pos.lava:
        return replace(state, burning=kept), []
    p = state.pos.board[sq]
    owner = color_of(p)
    board = list(state.pos.board)
    board[sq] = 0
    if attacked(tuple(board), state.pos.kings[1 - owner], owner, state.pos.walls):
        return replace(state, burning=(*kept, (uid, plies(state) + 2))), []
    pos = replace(state.pos, board=tuple(board), halfmove=0, shielded=state.pos.shielded - {sq})
    fact = Fact("piece_burned", {"color": owner, "piece": kind_of(p), "square": sq})
    return replace(state, pos=pos, burning=kept, burned=(*state.burned, (owner, kind_of(p)))), [
        fact
    ]


def lift_walls(state: ChessState) -> ChessState:
    """The Muralha falls, unless its fall would open a line onto the king of the side that just
    moved (a position the side to move could never face): then it stands, and the next boundary
    tries again, as the Lava waits."""
    pos = state.pos
    if not pos.walls or attacked(pos.board, pos.kings[1 - pos.turn], pos.turn):
        return state
    return replace(state, pos=replace(pos, walls=frozenset()))


# ------------------------------------------------------------------------- Troca de papéis
def swap_choices(state: ChessState, color: int) -> list[tuple[int, str]]:
    """Every (square, new kind) a role swap may pick for ``color``: a non-king piece that is not
    already temporary becomes another standard kind, never a pawn on the first or last rank and
    never a form that would give check."""
    temp = {t.uid for t in state.temps}
    board = state.pos.board
    out: list[tuple[int, str]] = []
    for sq, p in enumerate(board):
        if not p or color_of(p) != color or kind_of(p) == "k" or uid_of(p) in temp:
            continue
        for kind in SWAP_KINDS:
            if kind == kind_of(p) and not extra_of(p):
                continue
            if kind == "p" and sq // 8 in (0, 7):
                continue
            changed = list(board)
            changed[sq] = with_kind(p, kind)
            if not checks_with(changed, sq):
                out.append((sq, kind))
    return out


def apply_swap(
    state: ChessState, color: int, rolls: tuple[int, int]
) -> tuple[ChessState, list[Fact]]:
    """One side's piece takes another role for 3 of its owner's turns."""
    choices = swap_choices(state, color)
    if not choices:
        return state, []
    squares = sorted({sq for sq, _ in choices})
    sq = squares[rolls[0] % len(squares)]
    kinds = [kind for s, kind in choices if s == sq]
    kind = kinds[rolls[1] % len(kinds)]
    p = state.pos.board[sq]
    back = Temp(uid_of(p), kind_of(p), extra_of(p), turn_start(state, color) + 2 * 3 - 1)
    state = _set_piece(state, sq, with_kind(p, kind))
    state = replace(state, temps=(*state.temps, back))
    fact = Fact("piece_transformed", {"square": sq, "from": kind_of(p), "to": kind, "turns": 3})
    return state, [fact]


def schedule_swap(state: ChessState, color: int, rolls: tuple[int, int]) -> ChessState:
    return replace(state, swaps=(*state.swaps, Swap(color, rolls, turn_start(state, 1 - color))))


# ------------------------------------------------------------------------------ Metamorfose
def offers_for(state: ChessState, color: int) -> list[Offer]:
    """Every transformation Metamorfose may offer ``color`` now (spec F3 §4.8)."""
    temp = {t.uid for t in state.temps}
    board = state.pos.board
    out: list[Offer] = []
    for sq, p in enumerate(board):
        if not p or color_of(p) != color or uid_of(p) in temp or extra_of(p):
            continue
        kind = kind_of(p)
        options: list[Offer] = []
        if kind == "b":
            options += [Offer("swap", sq, "n", 0, 0), Offer("graft", sq, "b", KNIGHT, 2)]
        elif kind == "n":
            options += [
                Offer("swap", sq, "b", 0, 0),
                Offer("graft", sq, "n", BISHOP, 2),
                Offer("graft", sq, "n", ROOK, 2),
            ]
        elif kind == "r":
            options += [Offer("upgrade", sq, "c", 0, 3), Offer("graft", sq, "r", KNIGHT, 2)]
        elif kind == "p" and sq // 8 not in (0, 7):
            options.append(Offer("upgrade", sq, "b", 0, 3))
        for offer in options:
            changed = list(board)
            changed[sq] = piece(color, offer.to, uid_of(p), offer.extra)
            if not checks_with(changed, sq):
                out.append(offer)
    return out


def pick_offers(options: list[Offer], rolls: Sequence[int], n: int = 3) -> tuple[Offer, ...]:
    pool = list(options)
    picked: list[Offer] = []
    for roll in rolls[:n]:
        if not pool:
            break
        picked.append(pool.pop(roll % len(pool)))
    return tuple(picked)


def transform(state: ChessState, offer: Offer) -> tuple[ChessState, list[Fact]]:
    """The chosen offer takes effect at once: the owner moves next with the new piece."""
    p = state.pos.board[offer.square]
    temps = state.temps
    if offer.turns:
        at = turn_start(state, color_of(p)) + 2 * offer.turns - 1
        temps = (*temps, Temp(uid_of(p), kind_of(p), extra_of(p), at))
    state = _set_piece(state, offer.square, piece(color_of(p), offer.to, uid_of(p), offer.extra))
    fact = Fact(
        "piece_transformed",
        {"square": offer.square, "from": kind_of(p), "to": offer.to, "turns": offer.turns},
    )
    return replace(state, temps=temps), [fact]


# ------------------------------------------------------------------------------ going back
def revert(state: ChessState, temp: Temp) -> tuple[ChessState, list[Fact]]:
    """A temporary piece goes back. A pawn that would go back on the last rank becomes a queen
    for good; on its own first rank it is a pawn again (it moves one square)."""
    temps = tuple(t for t in state.temps if t is not temp)
    state = replace(state, temps=temps)
    sq = find(state.pos.board, temp.uid)
    if sq < 0:
        return state, []
    p = state.pos.board[sq]
    kind, extra = temp.kind, temp.extra
    last_row = 0 if color_of(p) == 0 else 7
    if kind == "p" and sq // 8 == last_row:
        kind, extra = "q", 0
    state = _set_piece(state, sq, with_kind(p, kind, extra))
    return state, [Fact("piece_reverted", {"square": sq, "to": kind})]
