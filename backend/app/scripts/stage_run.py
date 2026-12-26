"""Begin an account's run at one of its moments, to see or to test a screen without playing up to
there. For whoever is at the server's own shell: no route, message or setting reaches this, and
a run that is going on is left alone.

    uv run python -m app.scripts.stage_run <username> <scene>

The seeds are fixed, so a scene is the same run every time. Its log begins with the state it opens
at, as after an update of the game: it plays on, and verifies, from there.
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace

from app.core.config import get_settings
from app.db.repositories import users
from app.db.session import Database
from app.db.store import SqlStore
from app.engine.core.commit import seed_commit
from app.engine.run.bosses import BOSSES
from app.engine.run.fight import fight_seed, fight_spec, spec_at
from app.engine.run.rules import RunRules
from app.engine.run.signed import limit_of, stops_by_id, ways_on
from app.engine.run.state import FightReport, RunAction, RunPhase, RunState, to_json
from app.engine.version import RUN_VERSION
from app.services.games import adapter_for
from app.services.store import Store

RULES = RunRules()
CREDITOR = "casa"
SEEDS = 500


@dataclass(frozen=True)
class Scene:
    here: Callable[[RunState, bytes], bool]
    changed: Callable[[RunState], RunState] = lambda run: run


def _at_the_door(game: str) -> Callable[[RunState, bytes], bool]:
    """The courtesy taken, and a fight of this game one step away. At chess, I move first."""

    def here(run: RunState, seed: bytes) -> bool:
        if run.phase is not RunPhase.MAP or run.path:
            return False
        stops = stops_by_id(run)
        way = next((stops[to] for to in ways_on(run) if stops[to].game == game), None)
        if way is None or game != "chess":
            return way is not None
        rules = adapter_for(game).rules
        spec = spec_at(run, way)
        match = rules.setup(spec.config, fight_seed(seed, spec.act, spec.floor, spec.attempt))
        return tuple(rules.pending_seats(match)) == (0,)

    return here


def _in(phase: RunPhase, *kinds: str) -> Callable[[RunState, bytes], bool]:
    """In this phase, with all of these decisions open."""
    return lambda run, _: (
        run.phase is phase and {*kinds} <= {action.kind for action in RULES.legal_actions(run)}
    )


def _at_a_chess_boss(run: RunState, _: bytes) -> bool:
    boss = BOSSES[run.bosses[run.act - 1]]
    return run.phase is RunPhase.MAP and ways_on(run) == ("boss",) and boss.game == "chess"


def _owing(debt: int) -> Callable[[RunState], RunState]:
    return lambda run: replace(run, debt=debt)


SCENES: Mapping[str, Scene] = {
    "blackjack": Scene(_at_the_door("blackjack")),
    "poker": Scene(_at_the_door("poker")),
    "chess": Scene(_at_the_door("chess")),
    "deal": Scene(lambda run, _: run.phase is RunPhase.DEAL and not run.paper["free"]),
    "shop": Scene(_in(RunPhase.SHOP, "buy", "strip"), _owing(12_000)),
    "rest": Scene(_in(RunPhase.REST, "style"), _owing(21_000)),
    "event": Scene(_in(RunPhase.EVENT)),
    # any defeat is the last one
    "debt": Scene(_at_the_door("chess"), lambda run: replace(run, debt=limit_of(run))),
    "boss": Scene(_at_a_chess_boss, _owing(20_000)),
    "share": Scene(_in(RunPhase.SHARE, "share")),
}


def _next(run: RunState) -> RunState:
    """The first decision that goes on: every fight won, and every deal signed."""
    if run.phase is RunPhase.FIGHT:
        terms = fight_spec(run).config.duel.terms
        told = FightReport("win", terms.debt, terms.limit, asked=0, steps=5, purse=terms.purse)
        return RULES.apply(run, RunAction("fight_over", report=told)).state
    legal = RULES.legal_actions(run)
    for kind in ("sign", "price", "benefit", "decline", "go", "bless", "share", "leave", "choose"):
        for action in legal:
            if action.kind == kind:
                return RULES.apply(run, action).state
    raise AssertionError(f"nothing to do in {run.phase}: {legal}")


def staged(scene: Scene) -> tuple[bytes, RunState]:
    """The first run whose first act gets there."""
    for n in range(SEEDS):
        seed = n.to_bytes(16, "big")
        run = RULES.start(CREDITOR, 0, 0, seed)
        while run.act == 1:
            if scene.here(run, seed):
                return seed, scene.changed(run)
            run = _next(run)
    raise AssertionError("no run gets there")


async def begin_at(store: Store, user_id: uuid.UUID, name: str, run_id: uuid.UUID) -> bool:
    """False when the account has a run going on, which is left alone."""
    seed, run = staged(SCENES[name])
    begun = RULES.start(run.creditor, 0, 0, seed)
    state = to_json(run)
    async with store.unit() as unit:
        added = await unit.add_run(
            id=run_id,
            user_id=user_id,
            creditor=run.creditor,
            ascension=0,
            infinite=0,
            seed=seed,
            commit=seed_commit(seed, str(run_id)),
            run_version=RUN_VERSION,
            state=to_json(begun),
        )
        if not added:
            return False
        await unit.add_step(
            run_id,
            1,
            {"kind": "update", "from": RUN_VERSION, "to": RUN_VERSION, "state": state},
            None,
            status="active",
            state=state,
            result=None,
            run_version=RUN_VERSION,
        )
        await unit.commit()
    return True


async def stage(db: Database, username: str, name: str) -> str | None:
    """Why it could not be done, or None."""
    async with db.session() as session:
        user = await users.get_user_by_username(session, username)
    if user is None:
        return f"nenhuma conta com o nome {username}"
    if not await begin_at(SqlStore(db), user.id, name, uuid.uuid4()):
        return f"{username} já tem uma run em andamento: abandone-a antes"
    return None


async def run(username: str, scene: str) -> int:
    db = Database(get_settings().database_url)
    try:
        wrong = await stage(db, username, scene)
    finally:
        await db.dispose()
    print(wrong or f"a run de {username} está em: {scene}")
    return 1 if wrong else 0


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] not in SCENES:
        scenes = ", ".join(SCENES)
        print(
            f"uso: python -m app.scripts.stage_run <usuário> <cena>\ncenas: {scenes}",
            file=sys.stderr,
        )
        return 2
    return asyncio.run(run(*argv))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
