"""An act's map: eight floors, four columns and the boss (F4 spec §6.1). Five walks draw the ways,
the weights draw what each stop is, and a map that breaks a promise is drawn again."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace

from app.engine.core.rng import Rng
from app.engine.run.state import GAMES, Stop, StopKind

FLOORS, COLUMNS = 8, 4
BOSS = "boss"
WALKS = 5
TRIES = 400
FOES = 3
EACH_GAME = 2  # fights of each game an act has at least
ALONE: frozenset[StopKind] = frozenset({"elite", "shop", "rest"})  # never two in a row on a way
DRAWN: tuple[StopKind, ...] = ("fight", "event", "elite", "shop", "rest")


def _weights() -> dict[StopKind, int]:
    return {"fight": 45, "event": 25, "elite": 10, "shop": 10, "rest": 10}


@dataclass(frozen=True, slots=True)
class MapRules:
    weights: Mapping[StopKind, int] = field(default_factory=_weights)
    elite_from: int = 4  # the first floor an elite may stand on


def make_map(rng: Rng, rules: MapRules, events: Sequence[str]) -> tuple[Stop, ...]:
    """The first map of the generator that keeps every promise, or the reserve one."""
    stops = FALLBACK
    for _ in range(TRIES):
        drawn = _draw(rng, rules)
        if drawn is not None and keeps_its_promises(drawn, rules):
            stops = drawn
            break
    return _with_events(rng, stops, events)


# ------------------------------------------------------------------ the generator
Ways = dict[int, list[tuple[int, int]]]  # by floor: from this column to that one


def _walk(rng: Rng) -> Ways | None:
    """Five walks up the floors, a column aside at most each time. No stop has more than two ways
    on and no way crosses another; None when a walk is cornered."""
    ways: Ways = {floor: [] for floor in range(1, FLOORS)}
    for walk in range(WALKS):
        spread = (3 * walk + rng.randbelow(2)) % COLUMNS  # the first four over the first floor
        column = spread if walk < WALKS - 1 else rng.randbelow(COLUMNS)
        for floor in range(1, FLOORS):
            taken = ways[floor]
            mine = [to for frm, to in taken if frm == column]
            free = [
                to
                for to in range(max(0, column - 1), min(COLUMNS, column + 2))
                if (len(mine) < 2 or to in mine) and not _crosses(taken, column, to)
            ]
            if not free:
                return None
            to = free[rng.randbelow(len(free))]
            if to not in mine:
                taken.append((column, to))
            column = to
    return ways


def _crosses(ways: Sequence[tuple[int, int]], frm: int, to: int) -> bool:
    return any((a - frm) * (b - to) < 0 for a, b in ways)


def _draw(rng: Rng, rules: MapRules) -> tuple[Stop, ...] | None:
    ways = _walk(rng)
    if ways is None:
        return None
    stops: list[Stop] = []
    before: dict[int, set[StopKind]] = {}  # by column: what leads to the floor being drawn
    for floor in range(1, FLOORS + 1):
        here = {frm for frm, _ in ways[floor]} if floor < FLOORS else set(before)
        after: dict[int, set[StopKind]] = {}
        for column in sorted(here):
            kind = _kind(rng, rules, floor, before.get(column, set()))
            fights = kind in ("fight", "elite")
            onward = sorted(to for frm, to in ways.get(floor, []) if frm == column)
            for to in onward:
                after.setdefault(to, set()).add(kind)
            stops.append(
                Stop(
                    id=f"{floor}-{column}",
                    floor=floor,
                    column=column,
                    kind=kind,
                    game=GAMES[rng.randbelow(len(GAMES))] if fights else None,
                    foe=rng.randbelow(FOES) if fights else 0,
                    to=tuple(f"{floor + 1}-{to}" for to in onward) or (BOSS,),
                )
            )
        before = after
    return (*stops, _boss())


def _kind(rng: Rng, rules: MapRules, floor: int, before: set[StopKind]) -> StopKind:
    if floor == FLOORS:
        return "rest"
    weights = [rules.weights[k] if _may_be(k, rules, floor, before) else 0 for k in DRAWN]
    return DRAWN[rng.weighted_index(weights)] if any(weights) else "fight"


def _may_be(kind: StopKind, rules: MapRules, floor: int, before: set[StopKind]) -> bool:
    if kind == "fight":
        return True
    if kind in ALONE and kind in before:
        return False
    if kind == "elite":
        return floor >= rules.elite_from
    return floor > 2 and not (kind == "rest" and floor == FLOORS - 1)


def _boss() -> Stop:
    return Stop(id=BOSS, floor=FLOORS + 1, column=0, kind="boss")


def _with_events(rng: Rng, stops: tuple[Stop, ...], events: Sequence[str]) -> tuple[Stop, ...]:
    """Each event stop its own, none twice while there are others."""
    out, deck = [], rng.shuffled(events)
    for stop in stops:
        if stop.kind == "event":
            stop = replace(stop, event=deck[0])
            deck = [*deck[1:], deck[0]]
        out.append(stop)
    return tuple(out)


# ------------------------------------------------------------------ the promises
def keeps_its_promises(stops: Sequence[Stop], rules: MapRules) -> bool:
    """Whether a map is one an act may be played on."""
    by_id = {stop.id: stop for stop in stops}
    if any(to not in by_id for stop in stops for to in stop.to):
        return False
    pairs = [(stop, by_id[to]) for stop in stops for to in stop.to]
    led_to = {b.id for _, b in pairs}
    games = [stop.game for stop in stops]
    kinds = [stop.kind for stop in stops]
    return (
        all(_stands(stop, rules) for stop in stops)
        and all(stop.floor == 1 or stop.id in led_to for stop in stops)
        and all(b.floor == a.floor + 1 for a, b in pairs)
        and all(b.id == BOSS or abs(a.column - b.column) <= 1 for a, b in pairs)
        and not any(a.kind == b.kind and a.kind in ALONE for a, b in pairs)
        and not any(
            _crosses([(a.column, b.column)], c.column, d.column)
            for a, b in pairs
            for c, d in pairs
            if a.floor == c.floor and b.id != BOSS
        )
        and all(games.count(game) >= EACH_GAME for game in GAMES)
        and "shop" in kinds
        and "elite" in kinds
    )


def _stands(stop: Stop, rules: MapRules) -> bool:
    """Is this stop allowed where it is?"""
    if stop.id == BOSS:
        return stop.kind == "boss" and stop.floor == FLOORS + 1 and not stop.to
    if not (1 <= stop.floor <= FLOORS and 0 <= stop.column < COLUMNS and 1 <= len(stop.to) <= 2):
        return False
    if stop.floor == FLOORS:
        return stop.kind == "rest"
    return _may_be(stop.kind, rules, stop.floor, set())


# ------------------------------------------------------------------ the reserve map
_RESERVE: tuple[tuple[tuple[int, str, tuple[int, ...]], ...], ...] = (
    ((0, "blackjack", (0, 1)), (1, "poker", (1,)), (3, "chess", (2, 3))),
    ((0, "poker", (0,)), (1, "chess", (1, 2)), (2, "blackjack", (2,)), (3, "poker", (3,))),
    ((0, "event", (0, 1)), (1, "shop", (1,)), (2, "chess", (2,)), (3, "event", (2, 3))),
    ((0, "poker", (0,)), (1, "elite blackjack", (1,)), (2, "event", (2,)), (3, "blackjack", (3,))),
    ((0, "event", (0, 1)), (1, "chess", (1,)), (2, "rest", (1, 2)), (3, "shop", (3,))),
    ((0, "blackjack", (0,)), (1, "event", (0, 1)), (2, "elite poker", (2,)), (3, "chess", (2, 3))),
    ((0, "shop", (0, 1)), (1, "poker", (1,)), (2, "event", (1,)), (3, "elite chess", (2,))),
    ((0, "rest", ()), (1, "rest", ()), (2, "rest", ())),
)


def _reserve() -> tuple[Stop, ...]:
    stops = []
    for floor, row in enumerate(_RESERVE, start=1):
        for column, what, onward in row:
            game = what.removeprefix("elite ")
            fights = game in GAMES
            kind: StopKind = "elite" if game != what else "fight" if fights else what  # type: ignore[assignment]
            stops.append(
                Stop(
                    id=f"{floor}-{column}",
                    floor=floor,
                    column=column,
                    kind=kind,
                    game=game if fights else None,
                    foe=column % FOES if fights else 0,
                    to=tuple(f"{floor + 1}-{to}" for to in onward) or (BOSS,),
                )
            )
    return (*stops, _boss())


FALLBACK: tuple[Stop, ...] = _reserve()
