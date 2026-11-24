"""The four poker chaos cards (spec F2 §4, revised 20/10/2026).

Poker chaos is personal: the table never draws a card (trigger ``never``) and nothing goes through
the scheduler. Each player is dealt cards into their own hand and plays them on their own turn;
``rules.py`` resolves each one at once. These definitions are the catalog, the rarity the deal
weighs and the i18n keys.
"""

from __future__ import annotations

from app.engine.events.catalog import ChaosCardDef, Rarity, Trigger, Upgrade, WhenPlayed

WILD_CARD = "poker.wild_card"
INVERTED_HAND = "poker.inverted_hand"
SPY_CARD = "poker.spy_card"
THREE_CARDS = "poker.three_cards"

# The deal draws over this tuple, in this order (rules_version 6).
POKER_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=WILD_CARD,
        game="poker",
        rarity=Rarity.RARE,
        trigger=Trigger("never"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        incompatible_with=frozenset({INVERTED_HAND}),
        upgrade=Upgrade(),  # its behaviour is in rules.py
    ),
    ChaosCardDef(
        id=INVERTED_HAND,
        game="poker",
        rarity=Rarity.RARE,
        trigger=Trigger("never"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({WILD_CARD}),
        upgrade=Upgrade(),  # its behaviour is in rules.py
    ),
    ChaosCardDef(
        id=SPY_CARD,
        game="poker",
        rarity=Rarity.COMMON,
        trigger=Trigger("never"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        upgrade=Upgrade(),  # its behaviour is in rules.py
    ),
    ChaosCardDef(
        id=THREE_CARDS,
        game="poker",
        rarity=Rarity.COMMON,
        trigger=Trigger("never"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        upgrade=Upgrade(),  # its behaviour is in rules.py
    ),
)

# The first wave's cards (wave 1 spec §5): out of the rooms' catalog until the table draws them.
WAVE1_POKER_CARDS: tuple[ChaosCardDef, ...] = ()
