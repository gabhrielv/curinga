"""The global chaos card catalog (validated at import time, i.e. at server boot)."""

from __future__ import annotations

from app.engine.blackjack.events import BLACKJACK_CARDS
from app.engine.events.catalog import Catalog

CATALOG = Catalog(BLACKJACK_CARDS)
