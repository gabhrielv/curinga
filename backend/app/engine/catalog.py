"""The global chaos card catalog (validated at import time, i.e. at server boot)."""

from __future__ import annotations

from app.engine.blackjack.events import BLACKJACK_CARDS, OWN_TURN_CARDS, WAVE1_BLACKJACK_CARDS
from app.engine.chess.events import CHESS_CARDS, wave1_chess_cards
from app.engine.events.catalog import Catalog
from app.engine.poker.events import POKER_CARDS, WAVE1_POKER_CARDS

# The rooms' cards: the 21's first wave joined them with rules_version 8, the poker's with 9.
CATALOG = Catalog(
    (*BLACKJACK_CARDS, *WAVE1_BLACKJACK_CARDS, *POKER_CARDS, *WAVE1_POKER_CARDS, *CHESS_CARDS)
)

# The rooms' cards from rules_version 10 on: the 21's ten are dealt to each hand and played on
# their owner's turn (spec §11.2). The rooms move to it in the last task of its plan.
OWN_TURN_CATALOG = Catalog((*OWN_TURN_CARDS, *POKER_CARDS, *WAVE1_POKER_CARDS, *CHESS_CARDS))

# Today's cards and the first wave's (wave 1 spec): what the tests play until each game's table
# plan moves its wave cards into ``CATALOG`` (the 21's and the poker's are there already).
WAVE1_CATALOG = Catalog(
    (
        *BLACKJACK_CARDS,
        *WAVE1_BLACKJACK_CARDS,
        *POKER_CARDS,
        *WAVE1_POKER_CARDS,
        *wave1_chess_cards(),
    ),
    require_upgrades=True,  # every card of the wave has its upgrade (wave 1 spec §3)
)
