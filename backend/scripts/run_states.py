"""A run as this version of the engine saves it (tests/fixtures/run_states/), for the versions to
come: a later one must still open these states and play on.

One file for each ``RUN_VERSION``: a state in every phase, the names the run knew, and a whole run
decision by decision, which leads elsewhere when a rule changes. When that happens, raise
``RUN_VERSION`` in app/engine/version.py and write the new version's file. Run from backend/:

    uv run python -m scripts.run_states
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from app.engine.core.rng import Rng
from app.engine.run.ascension import COMPLICATIONS
from app.engine.run.bosses import BOSSES
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES, STYLES, WAITING
from app.engine.run.events import EVENTS
from app.engine.run.fight import fight_spec
from app.engine.run.rules import RunRules
from app.engine.run.state import (
    FightReport,
    RunAction,
    RunPhase,
    RunState,
    action_to_json,
    to_json,
)
from app.engine.version import RUN_VERSION

FOLDER = Path(__file__).resolve().parents[1] / "tests/fixtures/run_states"
RULES = RunRules()
CATALOGS: dict[str, Any] = {
    "prices": PRICES,
    "styles": STYLES,
    "waiting": WAITING,
    "events": EVENTS,
    "bosses": BOSSES,
    "creditors": CREDITORS,
    "complications": COMPLICATIONS,
}
Step = tuple[RunAction, RunState]


def path_of(version: int) -> Path:
    return FOLDER / f"v{version}.json"


def _a_fight(run: RunState, rng: Rng) -> FightReport:
    """Three wins in four, half the ruler done and two cards asked for."""
    terms = fight_spec(run).config.duel.terms
    debt = max(0, min(terms.limit, terms.debt + 2 * terms.base) - 5000)
    won = rng.randbelow(4) > 0
    return FightReport(
        "win" if won else "lose",
        debt=debt,
        limit=terms.limit,
        asked=terms.asked + 2,
        steps=max(terms.steps, 5),
        purse=terms.purse,
        loyal=terms.loyal,
    )


def walk(run: RunState, rng: Rng) -> Iterator[Step]:
    """Random decisions to the end of the run."""
    while run.phase is not RunPhase.OVER:
        if run.phase is RunPhase.FIGHT:
            action = RunAction("fight_over", report=_a_fight(run, rng))
        else:
            legal = [a for a in RULES.legal_actions(run) if a.kind != "break"]
            kinds = sorted({a.kind for a in legal})  # paying in fifty ways is one decision
            kind = kinds[rng.randbelow(len(kinds))]
            some = [a for a in legal if a.kind == kind]
            action = some[rng.randbelow(len(some))]
        run = RULES.apply(run, action).state
        yield action, run


def begun(n: int) -> tuple[RunState, Rng]:
    seed = n.to_bytes(16, "big")
    creditor = list(CREDITORS)[n % len(CREDITORS)]
    level = n % 12
    run = RULES.start(creditor, min(level, 10), max(0, level - 10), seed)
    return run, Rng.from_seed(seed, "walk")


def states() -> dict[str, RunState]:
    """One in each phase, and the one with the most deals signed."""
    found: dict[str, RunState] = {}
    for n in range(2000):
        run, rng = begun(n)
        for state in (run, *(state for _, state in walk(run, rng))):
            found.setdefault(state.phase.value, state)
            if len(state.deals) > len(found.setdefault("deals", state).deals):
                found["deals"] = state
        if n >= 100 and all(phase.value in found for phase in RunPhase):
            return found
    raise AssertionError(f"never seen: {[p.value for p in RunPhase if p.value not in found]}")


def journey() -> dict[str, Any]:
    """The longest of a few whole runs."""
    _, n, steps = max(
        (len(steps), n, steps) for n in range(40) for steps in [list(walk(*begun(n)))]
    )
    return {"begun": n, "actions": [action_to_json(a) for a, _ in steps], "end": steps[-1][1]}


def build() -> dict[str, Any]:
    whole = journey()
    return {
        "benefits": {b.id: b.rarity and b.rarity.value for b in BENEFITS.values()},
        **{name: sorted(catalog) for name, catalog in CATALOGS.items()},
        "states": {name: to_json(state) for name, state in states().items()},
        "journey": {**whole, "end": to_json(whole["end"])},
    }


if __name__ == "__main__":
    FOLDER.mkdir(parents=True, exist_ok=True)
    path_of(RUN_VERSION).write_text(json.dumps(build(), indent=1, sort_keys=True) + "\n")
