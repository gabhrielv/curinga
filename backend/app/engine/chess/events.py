"""The chess chaos cards the rooms play (spec F3 §4.2): Lava, Ice and Fog."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from functools import partial
from typing import Any

from app.engine.chess import chaos
from app.engine.chess.board import (
    BLACK,
    WHITE,
    color_of,
    square,
    square_name,
)
from app.engine.chess.movegen import attacked, legal_moves
from app.engine.chess.state import ChessState
from app.engine.core.rng import Rng
from app.engine.events.catalog import (
    ActiveEvent,
    ChaosCardDef,
    Rarity,
    Trigger,
    Upgrade,
    WhenPlayed,
)

LAVA = "chess.lava"
ICE = "chess.ice"
FOG = "chess.fog"
# Where Lava and Ice may fall, half by half (spec F3 §4.4): white's side (ranks 3 and 4) and
# black's side (ranks 5 and 6), each listed rank by rank from the a-file.
HALVES = (tuple(range(40, 48)) + tuple(range(32, 40)), tuple(range(24, 32)) + tuple(range(16, 24)))
PER_HALF = 2
PER_HALF_UPGRADED = 3  # Lava+ and Gelo+: six squares
SHORTLIST = 5  # the most contested squares of a half...
PICK_AMONG = 3  # ...of which each pick takes one of the first three
CONTESTED, ATTACKED, NEIGHBOUR, DRAW = 300, 120, 60, 81


def _taken(state: ChessState) -> set[int]:
    """Squares with terrain live or announced."""
    taken = set(state.pos.lava | state.pos.ice | state.pos.walls)
    for event in (*state.scheduler.active, *state.scheduler.pending):
        taken.update(square(name) for name in event.params.get("squares", ()))
    return taken


def terrain_scores(state: ChessState, squares: Sequence[int]) -> dict[int, int]:
    """How contested each square that terrain may take is: empty, without terrain, never next to
    a king. Attacked by both sides 300, by one 120, plus 60 for every piece around it."""
    board = state.pos.board
    kings = [k for k in state.pos.kings if k >= 0]
    taken = _taken(state)
    out: dict[int, int] = {}
    for sq in squares:
        if board[sq] or sq in taken:
            continue
        r, f = divmod(sq, 8)
        if any(max(abs(k // 8 - r), abs(k % 8 - f)) <= 1 for k in kings):
            continue
        by_white, by_black = attacked(board, sq, WHITE), attacked(board, sq, BLACK)
        score = CONTESTED if by_white and by_black else ATTACKED if by_white or by_black else 0
        for dr in (-1, 0, 1):
            for df in (-1, 0, 1):
                rr, ff = r + dr, f + df
                if (dr or df) and 0 <= rr < 8 and 0 <= ff < 8 and board[rr * 8 + ff]:
                    score += NEIGHBOUR
        out[sq] = score
    return out


def _near_fight(
    rng: Rng, state: Any, per_half: tuple[int, int] = (PER_HALF, PER_HALF)
) -> Mapping[str, Any]:
    """Squares near the fight, drawn when the card is announced (everyone knows where the
    terrain will open one turn ahead): two on each side's half (three upgraded), among its most
    contested; white's half first."""
    picked: list[int] = []
    for half, count in zip(HALVES, per_half, strict=True):
        scores = terrain_scores(state, half)
        drawn = [
            (score + rng.randbelow(DRAW), i, sq) for i, (sq, score) in enumerate(scores.items())
        ]
        shortlist = [sq for _, _, sq in sorted(drawn, key=lambda d: (-d[0], d[1]))[:SHORTLIST]]
        for _ in range(count):
            if not shortlist:
                break
            picked.append(shortlist.pop(rng.randbelow(min(PICK_AMONG, len(shortlist)))))
    return {"squares": [square_name(sq) for sq in sorted(picked)]}


def _squares(event: ActiveEvent) -> list[int]:
    return [square(name) for name in event.params["squares"]]


def _lava_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The Lava opens; a square under a king does not. A piece already standing on it counts as
    having landed now."""
    kings = set(state.pos.kings)
    squares = frozenset(sq for sq in _squares(event) if sq not in kings)
    state = replace(state, pos=replace(state.pos, lava=squares))
    for sq in sorted(squares):
        if state.pos.board[sq]:
            state = chaos.mark_burning(state, sq)
    return state


def _lava_off(state: ChessState, event: ActiveEvent) -> ChessState:
    """When the Lava expires, whoever still stands on it is safe."""
    return replace(state, pos=replace(state.pos, lava=frozenset()), burning=())


def _ice_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The Ice forms, never under a king, and holds the pieces standing on it until it melts;
    but it never leaves the side to move without a move (the golden rule): then that side's
    pieces stay free."""
    kings = set(state.pos.kings)
    squares = frozenset(sq for sq in _squares(event) if sq not in kings)
    pos = replace(state.pos, ice=squares)
    held = frozenset(sq for sq in squares if pos.board[sq])
    pos = replace(pos, locked=held)
    if held and not legal_moves(pos):
        mover = pos.turn
        pos = replace(pos, locked=frozenset(sq for sq in held if color_of(pos.board[sq]) != mover))
    return replace(state, pos=pos)


def _ice_off(state: ChessState, event: ActiveEvent) -> ChessState:
    """The Ice melts: whatever it held is free."""
    return replace(state, pos=replace(state.pos, ice=frozenset(), locked=frozenset()))


def _fog_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Played from a hand, only the player's opponent is in the Fog."""
    seats = (0, 1) if event.owner is None else (1 - event.owner,)
    # ``fog_since`` indexes the history (a Pressa's two moves are two entries)
    return replace(state, fog=seats, fog_since=len(state.history), fog_board=state.pos.board)


def _fog_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, fog=(), fog_since=-1, fog_board=())


_SIX = Upgrade(resolve_on=partial(_near_fight, per_half=(PER_HALF_UPGRADED, PER_HALF_UPGRADED)))


# The cards chess plays now (spec F3 §4.2): the mockup's three.
CHESS_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=LAVA,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({ICE}),
        resolve_on=_near_fight,
        on_activate=_lava_on,
        on_expire=_lava_off,
        upgrade=_SIX,
    ),
    ChaosCardDef(
        id=ICE,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({LAVA}),
        resolve_on=_near_fight,
        on_activate=_ice_on,
        on_expire=_ice_off,
        upgrade=_SIX,
    ),
    ChaosCardDef(
        id=FOG,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_fog_on,
        on_expire=_fog_off,
        upgrade=Upgrade(duration=2),
    ),
)
