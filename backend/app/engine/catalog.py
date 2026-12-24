"""The global chaos card catalog (validated at import time, i.e. at server boot)."""

from __future__ import annotations

from app.engine.blackjack.events import BLACKJACK_CARDS
from app.engine.chess.cards import CHESS_DECK, ChessCard
from app.engine.events.catalog import Catalog, ChaosCardDef, Trigger, Upgrade, WhenPlayed
from app.engine.poker.events import POKER_CARDS, WAVE1_POKER_CARDS


def _listed(card: ChessCard) -> ChaosCardDef:
    """A chess card as the catalog lists it. Its rules stay in its own file (``chess/cards``)."""
    return ChaosCardDef(
        id=card.id,
        game="chess",
        rarity=card.rarity,
        trigger=Trigger("random" if card.board else "never"),
        duration=card.turns,
        when_played=WhenPlayed.SYMMETRIC if card.board else WhenPlayed.OWNER_BENEFITS,
        upgrade=Upgrade(duration=card.turns_up),
    )


# The rooms' cards: the 21's ten since rules_version 10, the poker's first wave since 9 and the
# chess ten since 11. Every one has its upgrade (wave 1 spec §3).
CATALOG = Catalog(
    (*BLACKJACK_CARDS, *POKER_CARDS, *WAVE1_POKER_CARDS, *map(_listed, CHESS_DECK)),
    require_upgrades=True,
)
