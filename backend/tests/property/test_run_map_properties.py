"""Three thousand maps, each checked stop by stop (F4 spec §6.1)."""

from __future__ import annotations

from collections import Counter

import pytest

from app.engine.core.rng import Rng
from app.engine.run.map import FALLBACK, MapRules, make_map
from app.engine.run.state import GAMES, Stop

SEEDS = 3000
EVENTS = tuple(f"event{i}" for i in range(15))
EARLY = MapRules(elite_from=2)  # the Infinite's complication
Map = tuple[Stop, ...]


def made(n: int, rules: MapRules) -> Map:
    return make_map(Rng.from_seed(n.to_bytes(16, "big"), "map"), rules, EVENTS)


@pytest.fixture(scope="module")
def maps() -> list[Map]:
    return [made(n, MapRules()) for n in range(SEEDS)]


def floor(stops: Map, number: int) -> list[Stop]:
    return [stop for stop in stops if stop.floor == number]


def ways(stops: Map) -> list[tuple[Stop, Stop]]:
    by_id = {stop.id: stop for stop in stops}
    return [(stop, by_id[to]) for stop in stops for to in stop.to]


def test_eight_floors_four_columns_one_or_two_ways_and_no_crossing(maps: list[Map]) -> None:
    for stops in maps:
        assert stops[-1].id == "boss" and {stop.floor for stop in stops} == {*range(1, 10)}
        for stop in stops[:-1]:
            assert 0 <= stop.column < 4 and stop.id == f"{stop.floor}-{stop.column}"
            assert 1 <= len(set(stop.to)) == len(stop.to) <= 2
        for number in range(1, 9):
            row = floor(stops, number)
            assert 1 <= len(row) <= 4
            if number == 8:
                assert all(stop.to == ("boss",) for stop in row)
                continue
            edges = [(a.column, b.column) for a, b in ways(stops) if a.floor == number]
            assert all(abs(a - b) <= 1 for a, b in edges)
            assert not any(a < c and b > d for a, b in edges for c, d in edges)
        assert all(b.floor == a.floor + 1 for a, b in ways(stops))


def test_every_stop_is_reached_from_floor_1_and_reaches_the_boss(maps: list[Map]) -> None:
    for stops in maps:
        reached = {stop.id for stop in floor(stops, 1)} | {b.id for _, b in ways(stops)}
        assert reached == {stop.id for stop in stops}  # and each stop but the boss has a way on
        assert len(floor(stops, 1)) >= 2


def test_floors_1_and_2_are_fights_and_floor_8_is_rest(maps: list[Map]) -> None:
    for stops in maps:
        assert all(stop.kind == "fight" for stop in stops if stop.floor <= 2)
        assert all(stop.kind == "rest" for stop in floor(stops, 8))
        assert all(stop.kind != "rest" for stop in floor(stops, 7))  # never two in a row
        for stop in stops:
            assert (stop.game is not None) == (stop.kind in ("fight", "elite"))
            assert stop.game is None or stop.game in GAMES
            assert 0 <= stop.foe <= 2 and (stop.event is not None) == (stop.kind == "event")


def test_no_elite_before_its_floor(maps: list[Map]) -> None:
    assert min(stop.floor for stops in maps for stop in stops if stop.kind == "elite") == 4
    early = [made(n, EARLY) for n in range(300)]
    assert min(stop.floor for stops in early for stop in stops if stop.kind == "elite") == 2


def test_two_fights_of_each_game_a_shop_and_an_elite_reachable(maps: list[Map]) -> None:
    for stops in maps:
        games = Counter(stop.game for stop in stops if stop.game)
        assert all(games[game] >= 2 for game in GAMES)
        kinds = Counter(stop.kind for stop in stops)
        assert kinds["shop"] >= 1 and kinds["elite"] >= 1


def test_no_way_has_two_elites_two_shops_or_two_rests_in_a_row(maps: list[Map]) -> None:
    for stops in maps:
        for a, b in ways(stops):
            assert not (a.kind == b.kind and a.kind in ("elite", "shop", "rest"))


def test_same_seed_same_map(maps: list[Map]) -> None:
    assert [made(n, MapRules()) for n in range(100)] == maps[:100]
    assert len(set(maps)) > SEEDS * 0.99


def test_the_fallback_is_rare(maps: list[Map]) -> None:
    shape = [(stop.id, stop.kind, stop.game, stop.to) for stop in FALLBACK]
    reserve = sum([(s.id, s.kind, s.game, s.to) for s in stops] == shape for stops in maps)
    assert reserve < SEEDS / 100


def test_kinds_come_near_their_weights(maps: list[Map]) -> None:
    met = Counter(stop.kind for stops in maps for stop in stops if 3 <= stop.floor <= 6)
    for kind, weight in MapRules().weights.items():
        assert abs(100 * met[kind] / met.total() - weight) < 6, (kind, met)
