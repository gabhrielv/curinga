"""The six chess chaos cards (spec F3 §4.2)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from app.engine.chess import chaos
from app.engine.chess.board import MUTANT_PROMOTIONS, STANDARD_PROMOTIONS, square, square_name
from app.engine.chess.state import ChessState
from app.engine.core.rng import Rng
from app.engine.events.catalog import ActiveEvent, ChaosCardDef, Rarity, Trigger, WhenPlayed

LAVA = "chess.lava"
ICE = "chess.ice"
ROLE_SWAP = "chess.role_swap"
FOG = "chess.fog"
MUTATION = "chess.mutation"
METAMORPHOSIS = "chess.metamorphosis"
TERRAIN_SQUARES = 4


def _empty_middle(rng: Rng, state: Any) -> Mapping[str, Any]:
    """Four empty squares of ranks 3 to 6, drawn when the card is announced: everyone knows
    where the terrain will open one turn ahead."""
    board = state.pos.board
    empty = [sq for sq in chaos.MIDDLE if board[sq] == 0]
    picked = sorted(rng.shuffled(empty)[:TERRAIN_SQUARES])
    return {"squares": [square_name(sq) for sq in picked]}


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
    return replace(state, pos=replace(state.pos, ice=frozenset(_squares(event))))


def _ice_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, ice=frozenset()))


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
    return replace(state, fog=seats, fog_since=chaos.plies(state), fog_board=state.pos.board)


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
    return replace(state, offer_at=(at[0], at[1]), offer_rolls=tuple(event.params["rolls"]))


CHESS_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=LAVA,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({ICE}),
        resolve_on=_empty_middle,
        on_activate=_lava_on,
        on_expire=_lava_off,
    ),
    ChaosCardDef(
        id=ICE,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({LAVA}),
        resolve_on=_empty_middle,
        on_activate=_ice_on,
        on_expire=_ice_off,
    ),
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
    ),
    ChaosCardDef(
        id=METAMORPHOSIS,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        incompatible_with=frozenset({ROLE_SWAP}),
        resolve=_rolls(6),
        on_activate=_metamorphosis_on,
    ),
)
