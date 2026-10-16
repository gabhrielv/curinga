"""The global chaos card catalog (validated at import time, i.e. at server boot)."""

from __future__ import annotations

from app.engine.blackjack.events import BLACKJACK_CARDS
from app.engine.chess.events import CHESS_CARDS
from app.engine.events.catalog import Catalog
from app.engine.poker.events import POKER_CARDS

CATALOG = Catalog((*BLACKJACK_CARDS, *POKER_CARDS, *CHESS_CARDS))
