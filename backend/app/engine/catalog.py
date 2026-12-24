"""The global chaos card catalog (validated at import time, i.e. at server boot)."""

from __future__ import annotations

from app.engine.blackjack.events import BLACKJACK_CARDS
from app.engine.chess.events import CHESS_CARDS
from app.engine.events.catalog import Catalog
from app.engine.poker.events import POKER_CARDS, WAVE1_POKER_CARDS

# The rooms' cards: the 21's ten as rules_version 10 plays them, the poker's first wave since 9.
CATALOG = Catalog((*BLACKJACK_CARDS, *POKER_CARDS, *WAVE1_POKER_CARDS, *CHESS_CARDS))

# Today's cards and the first wave's (wave 1 spec): what the tests play until each game's table
# plan moves its wave cards into ``CATALOG`` (the 21's and the poker's are there already; the chess
# wave comes back card by card with rules version 11).
WAVE1_CATALOG = Catalog(
    (
        *BLACKJACK_CARDS,
        *POKER_CARDS,
        *WAVE1_POKER_CARDS,
        *CHESS_CARDS,
    ),
    require_upgrades=True,  # every card of the wave has its upgrade (wave 1 spec §3)
)
