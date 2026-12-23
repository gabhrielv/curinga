"""The four 21 chaos cards."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.core.types import SeatId
from app.engine.events.catalog import (
    ActiveEvent,
    ChaosCardDef,
    Rarity,
    Trigger,
    Upgrade,
    WhenPlayed,
)

MOVING_TARGET = "blackjack.moving_target"
CURSED_CARD = "blackjack.cursed_card"
DRUNK_DEALER = "blackjack.drunk_dealer"
BUST_INSURANCE = "blackjack.bust_insurance"
GALA_ROUND = "blackjack.gala_round"
FIVE_CARD_RULE = "blackjack.five_card_rule"
WHITE_FLAG = "blackjack.white_flag"
FREE_SPLIT = "blackjack.free_split"
FACE_UP = "blackjack.face_up"
JOKER_CARD = "blackjack.joker"

ALL_SEATS = -1  # a seat-set rule point holding this means every seat

CURSE_WINDOW = 15  # the cursed card is one of the next N cards in the shoe


def _resolve_target(rng: Rng) -> Mapping[str, Any]:
    return {"target": (19, 25)[rng.randbelow(2)]}


def _target_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return event.params["target"]


def _target(choice: int) -> Mapping[str, Any]:
    return {"target": choice}


def _drunk(threshold: int) -> Mapping[str, Any]:
    return {"variant": "hit_to_18" if threshold == 18 else "stand_on_15", "threshold": threshold}


def _resolve_drunk(rng: Rng) -> Mapping[str, Any]:
    return _drunk((18, 15)[rng.randbelow(2)])


def _threshold_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return event.params["threshold"]


def _resolve_curse(rng: Rng) -> Mapping[str, Any]:
    """Hidden: how many cards after the activation point the cursed card sits."""
    return {"offset": rng.randbelow(CURSE_WINDOW)}


def _mark_curse(state: Any, event: ActiveEvent) -> Any:
    offset = event.secret["offset"]
    if offset >= len(state.shoe) - state.shoe_pos:
        return state  # fewer cards left than the offset: the curse misses
    return replace(state, curse_index=state.shoe_pos + offset)


def _clear_curse(state: Any, event: ActiveEvent) -> Any:
    return replace(state, curse_index=None)


def _grant_insurance(state: Any, event: ActiveEvent) -> Any:
    uses = 2 if event.upgraded else 1  # Seguro de estouro+: two uses
    seats = tuple(
        replace(s, insurance_uses=s.insurance_uses + uses, insurance_granted=True)
        if not s.eliminated
        and not s.insurance_granted
        and (event.owner is None or event.owner == s.seat)
        else s
        for s in state.seats
    )
    return replace(state, seats=seats)


def _can_play_insurance(state: Any, seat: SeatId) -> bool:
    return not state.seats[seat].insurance_granted


BLACKJACK_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=MOVING_TARGET,
        game="blackjack",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        resolve=_resolve_target,
        hooks={"blackjack.target": _target_hook},
        upgrade=Upgrade(choices=(19, 25), choose=_target),  # the player picks the target
    ),
    ChaosCardDef(
        id=CURSED_CARD,
        game="blackjack",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        resolve_secret=_resolve_curse,
        on_activate=_mark_curse,
        on_expire=_clear_curse,
        # the rules pay the owner one more bet if the dealer is dealt the cursed card
        upgrade=Upgrade(),
    ),
    ChaosCardDef(
        id=DRUNK_DEALER,
        game="blackjack",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        resolve=_resolve_drunk,
        hooks={"blackjack.dealer_stand_threshold": _threshold_hook},
        upgrade=Upgrade(choices=(18, 15), choose=_drunk),  # the player picks the variant
    ),
    ChaosCardDef(
        id=BUST_INSURANCE,
        game="blackjack",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=0,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_grant_insurance,
        can_play=_can_play_insurance,
        upgrade=Upgrade(),  # two uses (see _grant_insurance)
    ),
)


def _gala_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return value * 2  # every win pays double this round


def _five_card_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return 2 if event.upgraded else 1  # Regra dos cinco+ pays 2:1


def _white_flag_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    # Bandeira branca+: also after drawing
    return value | ({"surrender", "surrender_late"} if event.upgraded else {"surrender"})


def _free_split_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    # Divisão livre+: a split ace plays on (it may draw)
    return value | ({"free_split", "split_aces_play"} if event.upgraded else {"free_split"})


def _for_whom(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    """Drawn by the table, it is for every seat; played from a hand, only for its owner."""
    return value | {ALL_SEATS if event.owner is None else event.owner}


# The first wave's cards (wave 1 spec §4): in the rooms' catalog since rules_version 8.
WAVE1_BLACKJACK_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=GALA_ROUND,
        game="blackjack",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        hooks={"blackjack.win_multiplier": _gala_hook},
        upgrade=Upgrade(duration=2),
    ),
    ChaosCardDef(
        id=FIVE_CARD_RULE,
        game="blackjack",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=2,
        when_played=WhenPlayed.SYMMETRIC,
        hooks={"blackjack.five_card_pays": _five_card_hook},
        upgrade=Upgrade(),
    ),
    ChaosCardDef(
        id=WHITE_FLAG,
        game="blackjack",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        hooks={"blackjack.player_abilities": _white_flag_hook},
        upgrade=Upgrade(),
    ),
    ChaosCardDef(
        id=FREE_SPLIT,
        game="blackjack",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=2,
        when_played=WhenPlayed.SYMMETRIC,
        hooks={"blackjack.player_abilities": _free_split_hook},
        upgrade=Upgrade(),
    ),
    ChaosCardDef(
        id=FACE_UP,
        game="blackjack",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        hooks={"blackjack.hole_visible": _for_whom},
        upgrade=Upgrade(duration=2),
    ),
    ChaosCardDef(
        id=JOKER_CARD,
        game="blackjack",
        rarity=Rarity.LEGENDARY,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        hooks={"blackjack.joker_seats": _for_whom},
        upgrade=Upgrade(duration=2),
    ),
)


# ------------------------------------------------------------------ own-turn rules (version 10)
def target_params(target: int) -> Mapping[str, Any]:
    return _target(target)


def drunk_params(threshold: int) -> Mapping[str, Any]:
    return _drunk(threshold)


def mark_curse(state: Any, event: ActiveEvent) -> Any:
    """Mark the card ``offset`` places into the shoe, counted from the next one dealt."""
    return _mark_curse(state, event)


_TARGET_HOOKS = {"blackjack.target": _target_hook}
_THRESHOLD_HOOKS = {"blackjack.dealer_stand_threshold": _threshold_hook}

# The three cards for the whole table: they last (this round counts) and bend a rule of it.
COLLECTIVE = frozenset({MOVING_TARGET, CURSED_CARD, DRUNK_DEALER})

# The ten cards as the own-turn rules deal them (spec §11.2): no trigger, ``plays.py`` resolves
# each one at once. The deal draws over this tuple, in this order.
OWN_TURN_CARDS: tuple[ChaosCardDef, ...] = tuple(
    ChaosCardDef(
        id=card_id,
        game="blackjack",
        rarity=rarity,
        trigger=Trigger("never"),
        duration=duration,
        when_played=(WhenPlayed.SYMMETRIC if card_id in COLLECTIVE else WhenPlayed.OWNER_BENEFITS),
        hooks=hooks,
        upgrade=Upgrade(duration=2) if card_id == DRUNK_DEALER else Upgrade(),
    )
    for card_id, rarity, duration, hooks in (
        (MOVING_TARGET, Rarity.RARE, 1, _TARGET_HOOKS),
        (CURSED_CARD, Rarity.COMMON, 3, {}),
        (DRUNK_DEALER, Rarity.COMMON, 1, _THRESHOLD_HOOKS),
        (BUST_INSURANCE, Rarity.RARE, 1, {}),
        (GALA_ROUND, Rarity.COMMON, 1, {}),
        (FIVE_CARD_RULE, Rarity.RARE, 1, {}),
        (WHITE_FLAG, Rarity.COMMON, 1, {}),
        (FREE_SPLIT, Rarity.COMMON, 1, {}),
        (FACE_UP, Rarity.RARE, 1, {}),
        (JOKER_CARD, Rarity.LEGENDARY, 1, {}),
    )
)
