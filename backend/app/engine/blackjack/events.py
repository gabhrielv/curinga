"""The 21's ten chaos cards (wave 1 spec §11.2): dealt to each hand and played on their owner's
own turn. ``plays.py`` resolves each one at once; none has a trigger."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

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

CURSE_WINDOW = 15  # the cursed card is one of the next N cards in the shoe


def _target_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return event.params["target"]


def _threshold_hook(value: Any, event: ActiveEvent, info: Mapping[str, Any]) -> Any:
    return event.params["threshold"]


_TARGET_HOOKS = {"blackjack.target": _target_hook}
_THRESHOLD_HOOKS = {"blackjack.dealer_stand_threshold": _threshold_hook}

# The three cards for the whole table: they last (this round counts) and bend a rule of it.
COLLECTIVE = frozenset({MOVING_TARGET, CURSED_CARD, DRUNK_DEALER})

# The deal draws over this tuple, in this order.
BLACKJACK_CARDS: tuple[ChaosCardDef, ...] = tuple(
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
