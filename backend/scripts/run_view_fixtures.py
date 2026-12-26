"""What the run's screens are tested and drawn on (frontend/src/run/dev/fixtures.json): a real view
of the server in every phase, a few moments of real runs told view by view, the house's account in
a fight, and the engine's lists of everything that needs words or a figure. Run from backend/:

    uv run python -m scripts.run_view_fixtures
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import replace
from itertools import pairwise
from pathlib import Path
from typing import Any

from app.engine.bots.blackjack import STYLES as RIVALS
from app.engine.bots.chess_levels import LEVELS
from app.engine.bots.poker import ROTATION
from app.engine.core.types import View
from app.engine.events.catalog import Rarity
from app.engine.house import HouseTerms, account
from app.engine.run.ascension import ASCENSION, COMPLICATIONS
from app.engine.run.bosses import BOSSES
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES, STYLES, WAITING
from app.engine.run.events import EVENTS
from app.engine.run.rules import RunRules
from app.engine.run.signed import creditor_of
from app.engine.run.state import Deal, RunAction, RunState
from scripts.run_states import begun, states, walk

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
        "bosses": [
            {"id": b.id, "act": b.act, "game": b.game, "numbers": b.numbers}
            for b in BOSSES.values()
        ],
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


# ------------------------------------------------------------------ moments of real runs
Moment = Callable[[RunState, RunAction, RunState], bool]


def _signed(before: RunState, after: RunState) -> Deal | None:
    had = {deal.uid for deal in before.deals}
    return next((deal for deal in after.deals if deal.uid not in had), None)


def _signature(style: str | None, *, bought: bool = False) -> Moment:
    """A deal with a price, signed: it comes in this style."""

    def seen(before: RunState, action: RunAction, after: RunState) -> bool:
        deal = _signed(before, after) if action.kind == "sign" else None
        return (
            deal is not None
            and before.paper["price"] is not None
            and deal.style == style
            and bool(before.paper["cost"]) == bought
            and action.deal is None
            and not before.paper["debt"]
        )

    return seen


def _one_for_another(before: RunState, action: RunAction, after: RunState) -> bool:
    """With no room left, one of mine is broken for the new one."""
    return (
        action.kind == "sign" and len(after.deals) == len(before.deals) and action.deal is not None
    )


def _settled(result: str, *, boss: bool = False, over: bool = False, **more: Any) -> Moment:
    """A fight ends like this; ``lines`` that its account must have, ``phase`` that comes next."""

    def seen(before: RunState, action: RunAction, after: RunState) -> bool:
        if action.kind != "fight_over" or not after.settled:
            return False
        told, kinds = after.settled, [line["kind"] for line in after.settled["lines"]]
        return (
            told["result"] == result
            and (told["stop"] == "boss") == boss
            and (after.phase.value == "over") == over
            and after.phase.value == more.get("phase", after.phase.value)
            and all(kinds.count(kind) >= n for kind, n in more.get("lines", {}).items())
        )

    return seen


def _chosen(event: str, index: int) -> Moment:
    def seen(before: RunState, action: RunAction, after: RunState) -> bool:
        return (
            action.kind == "choose"
            and before.paper["event"] == event
            and action.index == index
            and bool(before.deals)
        )

    return seen


# how each ends, and how many views before that one it begins
STORIES: Mapping[str, tuple[Moment, int]] = {
    "signed": (_signature(None), 3),
    "lucky": (_signature("clean"), 1),
    "full": (_one_for_another, 1),
    "bought": (_signature(None, bought=True), 3),
    "win": (_settled("win", phase="map", lines={"step": 3, "deal": 2}), 1),
    "elite": (_settled("win", phase="deal", lines={"step": 3}), 1),
    "lose": (_settled("lose", phase="map", lines={"defeat": 1, "deal": 1}), 1),
    "collected": (_settled("lose", over=True), 1),
    "saved": (_settled("lose", lines={"saved": 1}), 1),
    "boss_lost": (_settled("lose", boss=True, over=True), 1),
    "paid": (_settled("win", boss=True, phase="share"), 1),
    "freed": (_settled("win", boss=True, over=True), 1),
    "dice": (_chosen("dice", 0), 1),
    "inspector": (_chosen("inspector", 0), 1),
}


def _crowded(run: RunState) -> RunState:
    """With every slot taken from the start."""
    slots = creditor_of(run).slots
    if slots is None:
        return run
    names = [b.id for b in BENEFITS.values() if b.rarity is Rarity.COMMON][:slots]
    deals = tuple(Deal(uid, name) for uid, name in enumerate(names, start=1))
    return replace(run, deals=deals, next_uid=len(deals) + 1)


def stories() -> dict[str, list[dict[str, Any]]]:
    """The first of each in the same runs every time: its first view whole, then what changed."""
    found: dict[str, list[dict[str, Any]]] = {}
    for n in range(2000):
        run, rng = begun(n)
        if n % 8 > 3:  # half the runs of each creditor
            run = _crowded(run)
        told = [run]
        for action, after in walk(run, rng):
            told.append(after)
            for name, (seen, back) in STORIES.items():
                if name not in found and len(told) > back and seen(told[-2], action, after):
                    found[name] = _changes([RULES.view(state) for state in told[-1 - back :]])
        if len(found) == len(STORIES):
            return {name: found[name] for name in STORIES}
    raise AssertionError(f"never told: {[name for name in STORIES if name not in found]}")


def _changes(views: list[View]) -> list[dict[str, Any]]:
    return [views[0], *({k: v for k, v in b.items() if a[k] != v} for a, b in pairwise(views))]


def build() -> str:
    views = {
        name: RULES.view(state) for name, state in sorted(states().items(), key=lambda kv: kv[0])
    }
    data = {"catalog": catalog(), "views": views, "stories": stories(), "houses": houses()}
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(build())
    print(f"wrote {OUT}")
