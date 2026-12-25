"""What the run's screens are tested and drawn on (frontend/src/run/dev/fixtures.json): a real view
of the server in every phase, the house's account in a fight, and the engine's lists of everything
that needs words or a figure. Run from backend/:

    uv run python -m scripts.run_view_fixtures
"""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path
from typing import Any

from app.engine.bots.blackjack import STYLES as RIVALS
from app.engine.bots.poker import ROTATION
from app.engine.events.catalog import Rarity
from app.engine.house import HouseTerms, account
from app.engine.run.ascension import ASCENSION, COMPLICATIONS
from app.engine.run.bosses import BOSSES
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES, STYLES, WAITING
from app.engine.run.events import EVENTS
from app.engine.run.fight import LEVELS
from app.engine.run.rules import RunRules
from scripts.run_states import states

OUT = Path(__file__).resolve().parents[2] / "frontend/src/run/dev/fixtures.json"
RULES = RunRules()


def catalog() -> dict[str, Any]:
    return {
        "creditors": [
            {"id": c.id, "slots": c.slots, "limit": c.limit, "card_percent": c.card_percent}
            for c in CREDITORS.values()
        ],
        "benefits": [
            {"id": b.id, "rarity": b.rarity and b.rarity.value} for b in BENEFITS.values()
        ],
        "prices": list(PRICES),
        "styles": list(STYLES),
        "waiting": list(WAITING),
        "events": {e.id: [choice.id for choice in e.choices] for e in EVENTS.values()},
        "bosses": [{"id": b.id, "act": b.act, "game": b.game} for b in BOSSES.values()],
        "foes": {"blackjack": list(RIVALS), "poker": list(ROTATION), "chess": list(LEVELS)},
        "ascension": [change.id for change in ASCENSION],
        "complications": list(COMPLICATIONS),
    }


def houses() -> dict[str, Any]:
    """The account as a fight begins, with cards on offer, and owing all there is to owe."""
    deck = {
        "blackjack.white_flag": Rarity.COMMON,
        "blackjack.gala_round": Rarity.RARE,
        "blackjack.joker": Rarity.LEGENDARY,
    }
    terms = HouseTerms(debt=12_000, limit=50_000, base=1000)
    start, hand = account.open_account(terms, bytes(16), deck)
    offer, _, _ = account.act(start, "ask_card", hand, bool)
    poor, _ = account.open_account(replace(terms, debt=terms.limit), bytes(16), deck)
    seen = {"start": start, "offer": offer, "poor": poor}
    return {name: account.render(a, hand, bool) for name, a in seen.items()}


def build() -> str:
    views = {
        name: RULES.view(state) for name, state in sorted(states().items(), key=lambda kv: kv[0])
    }
    data = {"catalog": catalog(), "views": views, "houses": houses()}
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(build())
    print(f"wrote {OUT}")
