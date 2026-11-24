"""The chess chaos cards (spec F3 §4.2): Lava, Ice and Fog, plus the three that wait for later."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from functools import partial
from typing import Any

from app.engine.chess import chaos
from app.engine.chess.board import (
    BLACK,
    MUTANT_PROMOTIONS,
    STANDARD_PROMOTIONS,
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
ROLE_SWAP = "chess.role_swap"
FOG = "chess.fog"
MUTATION = "chess.mutation"
METAMORPHOSIS = "chess.metamorphosis"
WALL = "chess.wall"
CORONATION = "chess.coronation"
SHIELD = "chess.shield"
HASTE = "chess.haste"
# Where Lava and Ice may fall, half by half (spec F3 §4.4): white's side (ranks 3 and 4) and
# black's side (ranks 5 and 6), each listed rank by rank from the a-file.
HALVES = (tuple(range(40, 48)) + tuple(range(32, 40)), tuple(range(24, 32)) + tuple(range(16, 24)))
PER_HALF = 2
PER_HALF_UPGRADED = 3  # Lava+ and Gelo+: six squares
OFFERS, OFFERS_UPGRADED = 3, 4  # Metamorfose and Metamorfose+
CORONATION_ROWS, CORONATION_ROWS_UPGRADED = (2, 5), (3, 4)  # ranks 6 and 3; ranks 5 and 4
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


def _rolls(n: int) -> Any:
    def resolve(rng: Rng) -> Mapping[str, Any]:
        return {"rolls": [rng.next_u32() for _ in range(n)]}

    return resolve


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


def _swap_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The side not to move changes now; the side to move waits for the start of the other
    side's turn (the golden rule)."""
    rolls = event.params["rolls"]
    waiting = state.pos.turn
    state, _ = chaos.apply_swap(state, 1 - waiting, (rolls[0], rolls[1]))
    return chaos.schedule_swap(state, waiting, (rolls[2], rolls[3]))


def _fog_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Played from a hand, only the player's opponent is in the Fog."""
    seats = (0, 1) if event.owner is None else (1 - event.owner,)
    # ``fog_since`` indexes the history (a Pressa's two moves are two entries)
    return replace(state, fog=seats, fog_since=len(state.history), fog_board=state.pos.board)


def _fog_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, fog=(), fog_since=-1, fog_board=())


def _mutation_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Promotions become two of {rook, bishop, knight}: for both sides, or only the player's."""
    mutant = (MUTANT_PROMOTIONS, MUTANT_PROMOTIONS)
    if event.owner is not None:
        color = state.colors[event.owner]
        mutant = (
            (MUTANT_PROMOTIONS, STANDARD_PROMOTIONS)
            if color == 0
            else (STANDARD_PROMOTIONS, MUTANT_PROMOTIONS)
        )
    return replace(state, pos=replace(state.pos, promotions=mutant))


def _mutation_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, promotions=(STANDARD_PROMOTIONS,) * 2))


def _metamorphosis_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Each chosen seat gets its offers at the start of its next turn (the rules hand them out)."""
    seats = (0, 1) if event.owner is None else (event.owner,)
    at = list(state.offer_at)
    for seat in seats:
        at[seat] = chaos.turn_start(state, state.colors[seat])
    return replace(
        state,
        offer_at=(at[0], at[1]),
        offer_rolls=tuple(event.params["rolls"]),
        offer_count=OFFERS_UPGRADED if event.upgraded else OFFERS,
    )


_SIX = Upgrade(resolve_on=partial(_near_fight, per_half=(PER_HALF_UPGRADED, PER_HALF_UPGRADED)))


def _wall_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The Muralha rises on the announced squares still empty, square by square, never on one
    that would leave the side to move without a legal move (the golden rule)."""
    pos = state.pos
    walls: set[int] = set()
    for sq in sorted(_squares(event)):
        if pos.board[sq]:
            continue
        if legal_moves(replace(pos, walls=frozenset({*walls, sq}))):
            walls.add(sq)
    return replace(state, pos=replace(pos, walls=frozenset(walls)))


def _wall_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, walls=frozenset()))


def _coronation_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Pawns promote on the 6th rank (3rd for black); upgraded, on the 5th (4th)."""
    rows = CORONATION_ROWS_UPGRADED if event.upgraded else CORONATION_ROWS
    return replace(state, pos=replace(state.pos, promo_rows=rows))


def _coronation_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, promo_rows=(0, 7)))


def _seats(event: ActiveEvent, on: bool = True) -> tuple[bool, bool]:
    """Drawn by the table, for both seats; played from a hand, for its owner."""
    return (on, on) if event.owner is None else (event.owner == 0, event.owner == 1)


def _shield_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Escudo: the next piece each chosen seat moves cannot be captured until it expires."""
    return replace(state, shield_next=_seats(event))


def _shield_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, shield_next=(False, False), pos=replace(state.pos, shielded=frozenset()))


def _haste_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Pressa: each chosen seat's next move is followed by a second one (the rules play it)."""
    seats = _seats(event)
    captures = seats if event.upgraded else (False, False)
    return replace(state, haste=seats, haste_captures=captures)


def _haste_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, haste=(False, False), haste_captures=(False, False))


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

# Approved on 08/10/2026 and kept with their tests, but out of the catalog until they come back
# (spec F3 §14): tests build a catalog with them to play them.
LATER_CHESS_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=ROLE_SWAP,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({METAMORPHOSIS}),
        resolve=_rolls(4),
        on_activate=_swap_on,
        upgrade=Upgrade(duration=5),
    ),
    ChaosCardDef(
        id=MUTATION,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=6,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_mutation_on,
        on_expire=_mutation_off,
        upgrade=Upgrade(duration=10),
    ),
    ChaosCardDef(
        id=METAMORPHOSIS,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        incompatible_with=frozenset({ROLE_SWAP}),
        resolve=_rolls(2 * OFFERS),
        on_activate=_metamorphosis_on,
        upgrade=Upgrade(resolve=_rolls(2 * OFFERS_UPGRADED)),  # four offers each
    ),
)


# The first wave's new chess cards (wave 1 spec §6.2).
WAVE1_CHESS_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=WALL,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({LAVA, ICE}),  # one terrain at a time
        resolve_on=partial(_near_fight, per_half=(1, 1)),  # two squares
        on_activate=_wall_on,
        on_expire=_wall_off,
        upgrade=Upgrade(resolve_on=partial(_near_fight, per_half=(2, 1))),  # three
    ),
    ChaosCardDef(
        id=CORONATION,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        on_activate=_coronation_on,
        on_expire=_coronation_off,
        upgrade=Upgrade(),  # the 5th rank (4th for black): see _coronation_on
    ),
    ChaosCardDef(
        id=SHIELD,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=2,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_shield_on,
        on_expire=_shield_off,
        upgrade=Upgrade(duration=3),
    ),
    ChaosCardDef(
        id=HASTE,
        game="chess",
        rarity=Rarity.LEGENDARY,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_haste_on,
        on_expire=_haste_off,
        upgrade=Upgrade(),  # the second move may capture: see _haste_on
    ),
)


def wave1_chess_cards() -> tuple[ChaosCardDef, ...]:
    """The chess cards of the first wave's catalog (wave 1 spec §6): today's three, the three
    that come back, and the wave's new ones; out of the rooms' catalog until the table draws
    them. Lava and Ice are copies that also refuse the Muralha (the rooms' catalog has none)."""
    terrain = tuple(
        replace(card, incompatible_with=card.incompatible_with | {WALL})
        if card.id in (LAVA, ICE)
        else card
        for card in CHESS_CARDS
    )
    return (*terrain, *LATER_CHESS_CARDS, *WAVE1_CHESS_CARDS)
