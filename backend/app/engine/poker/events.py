"""The four poker chaos cards (spec F2 §4)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.events.catalog import ActiveEvent, ChaosCardDef, Rarity, Trigger, WhenPlayed
from app.engine.poker.state import SpyMark

WILD_CARD = "poker.wild_card"
INVERTED_HAND = "poker.inverted_hand"
SPY_CARD = "poker.spy_card"
DOUBLE_BLINDS = "poker.double_blinds"

BOARD_POSITIONS = 5


def _resolve_wild(rng: Rng) -> Mapping[str, Any]:
    """Hidden: which board position (0-4) is wild. Nobody knows until that card is dealt."""
    return {"index": rng.randbelow(BOARD_POSITIONS)}


def _wild_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return event.secret["index"]


def _low_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return "low"


def _double_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    small, big = value
    return small * 2, big * 2


def _resolve_spy(rng: Rng) -> Mapping[str, Any]:
    """Public rolls that pick the spy and the target among the seats of the hand."""
    return {"spy_roll": rng.next_u32(), "target_roll": rng.next_u32()}


def _resolve_spied_card(rng: Rng) -> Mapping[str, Any]:
    """Hidden: which of the target's two cards the spy sees."""
    return {"card": rng.randbelow(2)}


def _mark_spy(state: Any, event: ActiveEvent) -> Any:
    seats = [p.seat for p in state.players if not p.eliminated]
    if len(seats) < 2:
        return state
    owner = event.owner
    spy: int = (
        owner
        if owner is not None and owner in seats
        else seats[event.params["spy_roll"] % len(seats)]
    )
    targets = [seat for seat in seats if seat != spy]
    target = targets[event.params["target_roll"] % len(targets)]
    return replace(state, spy=SpyMark(spy=spy, target=target, card=event.secret["card"]))


def _clear_spy(state: Any, event: ActiveEvent) -> Any:
    return replace(state, spy=None)


POKER_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=WILD_CARD,
        game="poker",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({INVERTED_HAND}),
        resolve_secret=_resolve_wild,
        hooks={"poker.wild_board_index": _wild_hook},
    ),
    ChaosCardDef(
        id=INVERTED_HAND,
        game="poker",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({WILD_CARD}),
        hooks={"poker.showdown_order": _low_hook},
    ),
    ChaosCardDef(
        id=SPY_CARD,
        game="poker",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        resolve=_resolve_spy,
        resolve_secret=_resolve_spied_card,
        on_activate=_mark_spy,
        on_expire=_clear_spy,
    ),
    ChaosCardDef(
        id=DOUBLE_BLINDS,
        game="poker",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        hooks={"poker.blinds": _double_hook},
    ),
)
