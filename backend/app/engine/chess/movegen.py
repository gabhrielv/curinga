"""Move generation (spec F3 §5.2).

Pseudo-legal moves come from each piece's atoms (a piece the Ice holds has none); applying a move
lets the Ice slide the piece one square further, knocking out an enemy piece there; a move is legal
when, after it, the mover's own king is not attacked and the king did not end on Lava. The search
uses the same functions, so chaos rules live in one place.
"""

from __future__ import annotations

from dataclasses import replace
from typing import NamedTuple

from app.engine.chess.board import (
    BISHOP,
    BK,
    BLACK,
    BQ,
    KIND_ATOMS,
    KIND_BITS,
    KING,
    KNIGHT,
    PAWN,
    QUIET_SECOND,
    ROOK,
    SHAPE,
    STANDARD_PROMOTIONS,
    WHITE,
    WK,
    WQ,
    Position,
    atoms_of,
    color_of,
    square,
    square_name,
    with_kind,
)

# Move flags. KNOCK: the slide knocks out the enemy piece on the square after the Ice.
CAPTURE, EN_PASSANT, CASTLE, DOUBLE, SLIDE, JUMP, KNOCK = 1, 2, 4, 8, 16, 32, 64


class Move(NamedTuple):
    frm: int
    to: int  # the square the piece is played to
    lands: int  # where it ends: one further when it slides on Ice
    promotion: str = ""
    flags: int = 0


def _on(r: int, f: int) -> bool:
    return 0 <= r < 8 and 0 <= f < 8


def _steps(deltas: tuple[tuple[int, int], ...]) -> tuple[tuple[int, ...], ...]:
    return tuple(
        tuple((r + dr) * 8 + f + df for dr, df in deltas if _on(r + dr, f + df))
        for r, f in ((sq // 8, sq % 8) for sq in range(64))
    )


def _rays(dirs: tuple[tuple[int, int], ...]) -> tuple[tuple[tuple[int, ...], ...], ...]:
    out: list[tuple[tuple[int, ...], ...]] = []
    for sq in range(64):
        r0, f0 = divmod(sq, 8)
        rays: list[tuple[int, ...]] = []
        for dr, df in dirs:
            ray: list[int] = []
            r, f = r0 + dr, f0 + df
            while _on(r, f):
                ray.append(r * 8 + f)
                r, f = r + dr, f + df
            if ray:
                rays.append(tuple(ray))
        out.append(tuple(rays))
    return tuple(out)


KNIGHT_TARGETS = _steps(((-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1)))
KING_TARGETS = _steps(((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)))
DIAGONAL_RAYS = _rays(((-1, -1), (-1, 1), (1, -1), (1, 1)))
ORTHOGONAL_RAYS = _rays(((-1, 0), (1, 0), (0, -1), (0, 1)))
# The squares a pawn of each colour on a square attacks (white moves toward row 0).
PAWN_ATTACKS = (_steps(((-1, -1), (-1, 1))), _steps(((1, -1), (1, 1))))

# Castling: (right, king from, king to, rook from, rook to, squares that must be empty).
CASTLES = (
    (WK, 60, 62, 63, 61, (61, 62)),
    (WQ, 60, 58, 56, 59, (57, 58, 59)),
    (BK, 4, 6, 7, 5, (5, 6)),
    (BQ, 4, 2, 0, 3, (1, 2, 3)),
)
_CORNER_RIGHTS = {63: WK, 56: WQ, 7: BK, 0: BQ}
# The castling rights still there once a piece leaves, or lands on, each square.
_KEEPS = tuple(15 & ~_CORNER_RIGHTS.get(sq, 0) for sq in range(64))
_KING_RIGHTS = (WK | WQ, BK | BQ)
_KING_KIND = 5 << 2  # kind bits of "k" in a packed piece
_PAWN_KIND = 0
_ROOK_KIND = 3 << 2

# The search spends its time in the functions below, so what does not change is worked out once.
# Every plain move there is: (target, the move, the same move taking what stands there).
_Plain = tuple[int, Move, Move]


def _plain(sq: int, targets: tuple[int, ...], flags: int = 0) -> tuple[_Plain, ...]:
    return tuple(
        (t, Move(sq, t, t, "", flags), Move(sq, t, t, "", flags | CAPTURE)) for t in targets
    )


def _plain_rays(
    rays: tuple[tuple[tuple[int, ...], ...], ...],
) -> tuple[tuple[tuple[_Plain, ...], ...], ...]:
    return tuple(tuple(_plain(sq, ray) for ray in rays[sq]) for sq in range(64))


_KNIGHT_MOVES = tuple(_plain(sq, KNIGHT_TARGETS[sq], JUMP) for sq in range(64))
_KING_MOVES = tuple(_plain(sq, KING_TARGETS[sq]) for sq in range(64))
_DIAGONAL_MOVES = _plain_rays(DIAGONAL_RAYS)
_ORTHOGONAL_MOVES = _plain_rays(ORTHOGONAL_RAYS)


def _moving_by(atom: int) -> tuple[tuple[bool, ...], ...]:
    """For each colour and shape (``p & SHAPE``, 0 for an empty square), whether it is a piece of
    that colour that moves by this atom."""
    return tuple(
        tuple(
            bool(p & 1 and color_of(p) == color and p >> 2 < len(KIND_ATOMS) and atoms_of(p) & atom)
            for p in range(SHAPE + 1)
        )
        for color in (WHITE, BLACK)
    )


_PAWNS, _KNIGHTS, _BISHOPS, _ROOKS, _KINGS = map(_moving_by, (PAWN, KNIGHT, BISHOP, ROOK, KING))

# For a king on each square, the squares that share no line with it.
_OFF_LINE = tuple(
    frozenset(range(64))
    - {sq, *(t for ray in DIAGONAL_RAYS[sq] + ORTHOGONAL_RAYS[sq] for t in ray)}
    for sq in range(64)
)
_NOWHERE: frozenset[int] = frozenset()


def attacked(board: tuple[int, ...], sq: int, by: int, walls: frozenset[int] = frozenset()) -> bool:
    """Is ``sq`` attacked by a piece of colour ``by``? Works for any combination of atoms. A
    wall stops a ray (Muralha); a knight's jump goes over it."""
    knights, kings, pawns = _KNIGHTS[by], _KINGS[by], _PAWNS[by]
    for t in KNIGHT_TARGETS[sq]:
        if knights[board[t] & SHAPE]:
            return True
    for t in KING_TARGETS[sq]:
        if kings[board[t] & SHAPE]:
            return True
    for t in PAWN_ATTACKS[1 - by][sq]:
        if pawns[board[t] & SHAPE]:
            return True
    for sliders, rays in ((_BISHOPS[by], DIAGONAL_RAYS[sq]), (_ROOKS[by], ORTHOGONAL_RAYS[sq])):
        for ray in rays:
            for t in ray:
                p = board[t]
                if p:
                    if sliders[p & SHAPE]:
                        return True
                    break
                if walls and t in walls:
                    break
    return False


def between(frm: int, to: int) -> range:
    """The squares strictly between two squares on one rank, file or diagonal."""
    dr, df = _sign(to // 8 - frm // 8), _sign(to % 8 - frm % 8)
    step = dr * 8 + df
    return range(frm + step, to, step)


def _unshielded(pos: Position, moves: list[Move]) -> list[Move]:
    """Escudo: no capture (en passant included) takes a shielded piece."""
    shielded = pos.shielded
    out = []
    for m in moves:
        if m.flags & CAPTURE:
            taken = m.to + (8 if pos.turn == WHITE else -8) if m.flags & EN_PASSANT else m.to
            if taken in shielded:
                continue
        if m.flags & KNOCK and m.lands in shielded:
            continue
        out.append(m)
    return out


def attacks_from(pos: Position, sq: int) -> list[int]:
    """The squares the piece on ``sq`` attacks (for forks), whatever stands there. No line goes
    past a wall."""
    board = pos.board
    p = board[sq]
    atoms = atoms_of(p)
    out: list[int] = []
    if atoms & KNIGHT:
        out += KNIGHT_TARGETS[sq]
    if atoms & KING:
        out += KING_TARGETS[sq]
    if atoms & PAWN:
        out += PAWN_ATTACKS[(p >> 1) & 1][sq]
    for flag, rays in ((BISHOP, DIAGONAL_RAYS[sq]), (ROOK, ORTHOGONAL_RAYS[sq])):
        if atoms & flag:
            for ray in rays:
                for t in ray:
                    if t in pos.walls:
                        break
                    out.append(t)
                    if board[t]:
                        break
    return out


def in_check(pos: Position) -> bool:
    king = pos.kings[pos.turn]
    return king >= 0 and attacked(pos.board, king, 1 - pos.turn, pos.walls)


def _sign(x: int) -> int:
    return (x > 0) - (x < 0)


def slide(pos: Position, frm: int, to: int, jump: bool) -> int:
    """Where a piece played from ``frm`` to ``to`` ends. On Ice it goes one square further in the
    direction of its move (a knight along the long leg of its L) if that square is on the board,
    has no wall, and is empty or holds an enemy piece other than the king, which it knocks out;
    it never chains."""
    if to not in pos.ice:
        return to
    dr, df = to // 8 - frm // 8, to % 8 - frm % 8
    step = (_sign(dr), _sign(df))
    if jump:  # a knight's jump slides along its long leg
        step = (0, step[1]) if abs(df) == 2 else (step[0], 0)
    r, f = to // 8 + step[0], to % 8 + step[1]
    if not _on(r, f):
        return to
    nxt = r * 8 + f
    if nxt in pos.walls:
        return to
    q = pos.board[nxt]
    if q == 0 or ((q >> 1) & 1 != pos.turn and q & KIND_BITS != _KING_KIND):
        # a shielded piece is never knocked out: the slide stops before it (Escudo)
        return to if q and nxt in pos.shielded else nxt
    return to


def pseudo_moves(pos: Position) -> list[Move]:
    """Every move by the pieces' atoms, legal or not (the search's hot path: only a move played to
    the Ice is worked out, any other is one of the plain ones). Muralha: no move ends on a wall nor
    crosses one; a knight jumps over."""
    board, ice, walls, locked = pos.board, pos.ice, pos.walls, pos.locked
    mine = 1 | (pos.turn << 1)
    out: list[Move] = []
    append = out.append
    for sq, p in enumerate(board):
        if p & 3 != mine or (locked and sq in locked):
            continue
        atoms = KIND_ATOMS[(p >> 2) & 15]
        if atoms & PAWN:
            _pawn_moves(pos, sq, out)
        if atoms & KNIGHT:
            for t, quiet, take in _KNIGHT_MOVES[sq]:
                q = board[t]
                if q & 3 != mine and not (walls and t in walls):
                    if ice and t in ice:
                        _add(pos, out, sq, t, CAPTURE if q else 0, jump=True)
                    else:
                        append(take if q else quiet)
        if atoms & KING:
            for t, quiet, take in _KING_MOVES[sq]:
                q = board[t]
                if q & 3 != mine and not (walls and t in walls):
                    if ice and t in ice:
                        _add(pos, out, sq, t, CAPTURE if q else 0, jump=False)
                    else:
                        append(take if q else quiet)
            if p & KIND_BITS == _KING_KIND and pos.castling:
                _castles(pos, sq, out)
        for flag, rays in ((BISHOP, _DIAGONAL_MOVES[sq]), (ROOK, _ORTHOGONAL_MOVES[sq])):
            if atoms & flag:
                for ray in rays:
                    for t, quiet, take in ray:
                        if walls and t in walls:
                            break
                        q = board[t]
                        if q:
                            if q & 3 != mine:
                                if ice and t in ice:
                                    _add(pos, out, sq, t, CAPTURE, jump=False)
                                else:
                                    append(take)
                            break
                        if ice and t in ice:
                            _add(pos, out, sq, t, 0, jump=False)
                        else:
                            append(quiet)
    if pos.second == QUIET_SECOND:
        out = [m for m in out if not m.flags & (CAPTURE | KNOCK)]
    return _unshielded(pos, out) if pos.shielded else out


def pseudo_captures(pos: Position) -> list[Move]:
    """Only the captures (knock-outs on the Ice included) and promotions (the quiescence search's
    moves), in the order ``pseudo_moves`` has them."""
    if pos.ice or pos.shielded or pos.second:
        return [m for m in pseudo_moves(pos) if m.flags & (CAPTURE | KNOCK) or m.promotion]
    board, walls, locked = pos.board, pos.walls, pos.locked
    mine = 1 | (pos.turn << 1)
    enemy = mine ^ 2
    out: list[Move] = []
    append = out.append
    for sq, p in enumerate(board):
        if p & 3 != mine or (locked and sq in locked):
            continue
        atoms = KIND_ATOMS[(p >> 2) & 15]
        if atoms & PAWN:
            _pawn_moves(pos, sq, out, quiet=False)
        if atoms & KNIGHT:
            for t, _, take in _KNIGHT_MOVES[sq]:
                if board[t] & 3 == enemy:
                    append(take)
        if atoms & KING:
            for t, _, take in _KING_MOVES[sq]:
                if board[t] & 3 == enemy:
                    append(take)
        for flag, rays in ((BISHOP, _DIAGONAL_MOVES[sq]), (ROOK, _ORTHOGONAL_MOVES[sq])):
            if atoms & flag:
                for ray in rays:
                    for t, _, take in ray:
                        q = board[t]
                        if q:
                            if q & 3 == enemy:
                                append(take)
                            break
                        if walls and t in walls:
                            break
    return out


def _slid(pos: Position, to: int, lands: int, flags: int) -> int:
    if lands != to:
        flags |= SLIDE | (KNOCK if pos.board[lands] else 0)
    return flags


def _add(pos: Position, out: list[Move], frm: int, to: int, flags: int, *, jump: bool) -> None:
    lands = slide(pos, frm, to, jump)
    flags = _slid(pos, to, lands, flags)
    out.append(Move(frm, to, lands, "", flags | (JUMP if jump else 0)))


def _pawn_moves(pos: Position, sq: int, out: list[Move], *, quiet: bool = True) -> None:
    """The pawn's moves; without ``quiet``, only its captures and promotions."""
    board, walls, me = pos.board, pos.walls, pos.turn
    r, f = divmod(sq, 8)
    step = -1 if me == WHITE else 1
    nr = r + step
    if not 0 <= nr < 8:
        return
    one = nr * 8 + f
    if board[one] == 0 and one not in walls:
        _pawn_add(pos, out, sq, one, 0, quiet)
        if r == (6 if me == WHITE else 1):
            two = (nr + step) * 8 + f
            if board[two] == 0 and two not in walls:
                _pawn_add(pos, out, sq, two, DOUBLE, quiet)
    for t in PAWN_ATTACKS[me][sq]:
        if t in walls:
            continue
        q = board[t]
        if q and (q >> 1) & 1 != me:
            _pawn_add(pos, out, sq, t, CAPTURE, quiet)
        elif t == pos.ep and not q:
            _pawn_add(pos, out, sq, t, CAPTURE | EN_PASSANT, quiet)


def _pawn_add(pos: Position, out: list[Move], frm: int, to: int, flags: int, quiet: bool) -> None:
    lands = to
    if to in pos.ice:
        lands = slide(pos, frm, to, jump=False)
        flags = _slid(pos, to, lands, flags)
    row = lands // 8
    # the last row, or Coroação's
    if (
        row <= pos.promo_rows[0] or row <= pos.early[0]
        if pos.turn == WHITE
        else row >= pos.promo_rows[1] or row >= pos.early[1]
    ):
        for kind in pos.promotions[pos.turn]:
            out.append(Move(frm, to, lands, kind, flags))
    elif quiet or flags & CAPTURE:
        out.append(Move(frm, to, lands, "", flags))


def _castles(pos: Position, sq: int, out: list[Move]) -> None:
    board = pos.board
    rook = 1 | (pos.turn << 1) | _ROOK_KIND
    for right, king_from, king_to, rook_from, _, empty in CASTLES:
        if not pos.castling & right or sq != king_from:
            continue
        if board[rook_from] & SHAPE != rook:  # a plain rook (not transformed)
            continue
        if any(board[t] or t in pos.walls for t in empty):
            continue
        out.append(Move(sq, king_to, king_to, "", CASTLE))


def _with[T](pair: tuple[T, T], color: int, value: T) -> tuple[T, T]:
    return (value, pair[1]) if color == WHITE else (pair[0], value)


def _hits(board: tuple[int, ...], sq: int, target: int, walls: frozenset[int]) -> bool:
    """Does the piece on ``sq`` itself attack ``target``, walls and pieces in the way counted?"""
    atoms = atoms_of(board[sq])
    if atoms & KNIGHT and target in KNIGHT_TARGETS[sq]:
        return True
    if atoms & PAWN and target in PAWN_ATTACKS[color_of(board[sq])][sq]:
        return True
    if atoms & KING and target in KING_TARGETS[sq]:
        return True
    dr, df = target // 8 - sq // 8, target % 8 - sq % 8
    straight = dr == 0 or df == 0
    if not atoms & (ROOK if straight else BISHOP) or not (straight or abs(dr) == abs(df)):
        return False
    return sq != target and not any(board[t] or t in walls for t in between(sq, target))


def make(pos: Position, move: Move) -> Position:
    """The position after ``move`` (no legality check). Promotion and transformation keep the
    piece's id."""
    board = list(pos.board)
    me = pos.turn
    p = board[move.frm]
    board[move.frm] = 0
    if move.flags & EN_PASSANT:
        board[move.to + (8 if me == WHITE else -8)] = 0
    if move.flags & CASTLE:
        for _, king_from, king_to, rook_from, rook_to, _ in CASTLES:
            if king_from == move.frm and king_to == move.to:
                board[rook_to], board[rook_from] = board[rook_from], 0
                break
    board[move.to] = 0
    board[move.lands] = with_kind(p, move.promotion) if move.promotion else p
    rights = pos.castling
    is_king = p & KIND_BITS == _KING_KIND
    if rights:
        if is_king:
            rights &= ~_KING_RIGHTS[me]
        rights &= _KEEPS[move.frm] & _KEEPS[move.to] & _KEEPS[move.lands]
    ep = (move.frm + move.to) // 2 if move.flags & DOUBLE and move.lands == move.to else -1
    reset = move.flags & (CAPTURE | KNOCK) or p & KIND_BITS == _PAWN_KIND
    locked = pos.locked
    if locked:  # a piece taken from the Ice takes its lock with it
        gone = {move.to, move.lands}
        if move.flags & EN_PASSANT:
            gone.add(move.to + (8 if me == WHITE else -8))
        locked = locked - gone
    kings = pos.kings
    if is_king:
        kings = (move.lands, kings[1]) if me == WHITE else (kings[0], move.lands)
    shielded = pos.shielded
    if shielded:  # the mark goes with its piece (a castling rook's too)
        marks = {move.lands if s == move.frm else s for s in shielded}
        if move.flags & CASTLE:
            for _, king_from, king_to, rook_from, rook_to, _ in CASTLES:
                if king_from == move.frm and king_to == move.to and rook_from in marks:
                    marks = (marks - {rook_from}) | {rook_to}
        shielded = frozenset(s for s in marks if board[s])
    promotions, early = pos.promotions, pos.early
    if move.promotion and promotions[me] != STANDARD_PROMOTIONS:  # Mutação serves one promotion
        promotions = _with(promotions, me, STANDARD_PROMOTIONS)
        early = _with(early, me, (0, 7)[me])
    nxt = Position(
        board=tuple(board),
        turn=1 - me,
        castling=rights,
        ep=ep,
        halfmove=0 if reset else pos.halfmove + 1,
        fullmove=pos.fullmove + (1 if me == BLACK else 0),
        kings=kings,
        ice=pos.ice,
        lava=pos.lava,
        promotions=promotions,
        locked=locked,
        walls=pos.walls,
        promo_rows=pos.promo_rows,
        shielded=shielded,
        early=early,
    )
    return keep_shields(nxt) if shielded else nxt


def keep_shields(pos: Position) -> Position:
    """Escudo: a shielded piece that gives check loses its shield, so it never mates."""
    kept = frozenset(
        s
        for s in pos.shielded
        if not _hits(pos.board, s, pos.kings[1 - color_of(pos.board[s])], pos.walls)
    )
    return pos if kept == pos.shielded else replace(pos, shielded=kept)


def exposed(pos: Position) -> bool:
    """Is the side that just moved in check? No position the players face ever is."""
    king = pos.kings[1 - pos.turn]
    return king >= 0 and attacked(pos.board, king, pos.turn, pos.walls)


def gives_check(pos: Position, before: Position) -> bool:
    """Does ``pos`` hold a check, on either king, that ``before`` did not?"""
    return (in_check(pos) and not in_check(before)) or (exposed(pos) and not exposed(before))


def burn(pos: Position) -> tuple[Position, tuple[int, ...]]:
    """The live Lava takes every piece of the side to move that stands on it, one by one from a8,
    and says which squares it emptied. Never a king, and never a piece whose going would leave
    the side that just moved in check: that one waits for its owner's next turn."""
    mine, board, gone = 1 | (pos.turn << 1), pos.board, []
    standing = [sq for sq in pos.lava if board[sq] & 3 == mine]
    for sq in sorted(standing):
        if board[sq] & KIND_BITS == _KING_KIND:
            continue
        trial = without(pos, sq)
        if exposed(trial):
            continue
        pos = trial
        gone.append(sq)
    return pos, tuple(gone)


def without(pos: Position, sq: int) -> Position:
    """The position with ``sq`` emptied by the chaos: its marks and castling right go too."""
    board = list(pos.board)
    board[sq] = 0
    return replace(
        pos,
        board=tuple(board),
        castling=pos.castling & ~_CORNER_RIGHTS.get(sq, 0),
        halfmove=0,
        locked=pos.locked - {sq},
        shielded=pos.shielded - {sq},
    )


def free_squares(pos: Position, checked: bool | None = None) -> frozenset[int]:
    """The squares a piece may leave without a look at its king: while the king is not in check, a
    piece on no line with it covers nothing. For ``is_legal``, over all the moves of a position.
    ``checked``: whether the king is in check, for who knows already."""
    king = pos.kings[pos.turn]
    if king < 0 or pos.second or (in_check(pos) if checked is None else checked):
        return _NOWHERE
    return _OFF_LINE[king]


def is_legal(
    pos: Position, move: Move, after: Position | None = None, free: frozenset[int] = _NOWHERE
) -> bool:
    # a slide and an en passant also empty a square that the piece did not leave
    if move.frm in free and move.lands == move.to and not move.flags & EN_PASSANT:
        return True
    me, them = pos.turn, 1 - pos.turn
    if move.flags & CASTLE:
        passing = (move.frm + move.to) // 2  # the square the king crosses
        if in_check(pos) or attacked(pos.board, passing, them, pos.walls):
            return False
    nxt = after if after is not None else make(pos, move)
    king = nxt.kings[me]
    if pos.second and in_check(nxt):
        return False
    if king == move.lands and king in pos.lava:  # the king never ends a move on Lava
        return False
    return not attacked(nxt.board, king, them, pos.walls)


def legal_moves(pos: Position) -> list[Move]:
    free = free_squares(pos)
    return [m for m in pseudo_moves(pos) if is_legal(pos, m, free=free)]


def perft(pos: Position, depth: int) -> int:
    """Leaf nodes at ``depth`` plies (the standard move-generator check)."""
    if depth == 0:
        return 1
    total = 0
    for m in pseudo_moves(pos):
        nxt = make(pos, m)
        if is_legal(pos, m, nxt):
            total += 1 if depth == 1 else perft(nxt, depth - 1)
    return total


def move_from_uci(pos: Position, text: str) -> Move:
    """A move written in UCI ("e2e4", "e7e8q"), built without generating moves: for trusted
    sources (the opening book). Untrusted ones are matched against ``legal_moves``."""
    frm, to, promotion = square(text[:2]), square(text[2:4]), text[4:]
    p, target = pos.board[frm], pos.board[to]
    dr, df = abs(to // 8 - frm // 8), abs(to % 8 - frm % 8)
    jump = (dr, df) in ((1, 2), (2, 1))
    flags = CAPTURE if target else 0
    kind_bits = p & KIND_BITS
    if kind_bits == _KING_KIND and df == 2:
        return Move(frm, to, to, "", CASTLE)
    if kind_bits == _PAWN_KIND:
        if dr == 2:
            flags |= DOUBLE
        elif df and not target:
            flags |= CAPTURE | EN_PASSANT
    lands = slide(pos, frm, to, jump)
    flags = _slid(pos, to, lands, flags)
    return Move(frm, to, lands, promotion, flags | (JUMP if jump else 0))


def uci(move: Move) -> str:
    """The move as python-chess and Stockfish write it (the played square, not the slide)."""
    return square_name(move.frm) + square_name(move.to) + move.promotion
