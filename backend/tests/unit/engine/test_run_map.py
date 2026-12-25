"""The map of an act: the reserve map and the way to it (F4 spec §6.1)."""

from dataclasses import replace

from app.engine.core.rng import Rng
from app.engine.run.map import FALLBACK, MapRules, keeps_its_promises, make_map
from app.engine.run.state import GAMES

EVENTS = ("dice", "safe", "altar", "mirror")


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(n.to_bytes(16, "big"), "map")


def test_the_fallback_keeps_every_promise() -> None:
    assert keeps_its_promises(FALLBACK, MapRules())
    assert {stop.game for stop in FALLBACK if stop.game} == set(GAMES)
    assert {stop.kind for stop in FALLBACK} == {"fight", "elite", "event", "shop", "rest", "boss"}


def test_a_generator_that_always_fails_gives_the_fallback() -> None:
    only_fights = MapRules({"fight": 100, "event": 0, "elite": 0, "shop": 0, "rest": 0})
    stops = make_map(rng(), only_fights, EVENTS)
    assert [replace(stop, event=None) for stop in stops] == list(FALLBACK)
    assert all(stop.event in EVENTS for stop in stops if stop.kind == "event")


def test_a_broken_promise_is_noticed() -> None:
    """Each of these takes one promise away from a map that keeps them all."""
    at = {stop.id: i for i, stop in enumerate(FALLBACK)}

    def changed(stop_id: str, **changes: object) -> bool:
        stops = list(FALLBACK)
        stops[at[stop_id]] = replace(stops[at[stop_id]], **changes)  # type: ignore[arg-type]
        return keeps_its_promises(stops, MapRules())

    first = next(stop for stop in FALLBACK if stop.floor == 1)
    last = next(stop for stop in FALLBACK if stop.floor == 8)
    shops = [stop.id for stop in FALLBACK if stop.kind == "shop"]
    elites = [stop for stop in FALLBACK if stop.kind == "elite"]
    assert not changed(first.id, kind="event")  # floors 1 and 2 are fights
    assert not changed(last.id, kind="fight", game="poker")  # the last floor is rest
    assert not changed(first.id, to=())  # a way that ends
    third = next(stop for stop in FALLBACK if stop.floor == 3)
    assert not changed(third.id, kind="elite", game="poker")  # an elite too early
    without = [replace(s, kind="event", game=None) if s.id in shops else s for s in FALLBACK]
    assert not keeps_its_promises(without, MapRules())
    without = [replace(s, kind="fight") if s in elites else s for s in FALLBACK]
    assert not keeps_its_promises(without, MapRules())
    one_game = [replace(s, game="chess") if s.game else s for s in FALLBACK]
    assert not keeps_its_promises(one_game, MapRules())


def test_an_event_comes_once_while_there_are_others() -> None:
    names = tuple(f"event{i}" for i in range(15))
    for n in range(50):
        met = [stop.event for stop in make_map(rng(n), MapRules(), names) if stop.event]
        assert len(set(met)) == len(met)
        assert set(met) <= set(names)
