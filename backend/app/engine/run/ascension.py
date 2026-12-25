"""What makes a run harder: the ten levels of Ascensão, which add up, and the ten complications the
Infinito draws from (F4 spec §8). A change is a term like a deal's, with a few moments of its own;
a new one is one more entry."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace

from app.engine.core.rng import Rng
from app.engine.run.deals.base import Term, more, selling
from app.engine.run.map import MapRules
from app.engine.run.state import Rivals, RunState, Stop


def _same_map(rules: MapRules) -> MapRules:
    return rules


@dataclass(frozen=True, slots=True, kw_only=True)
class Change(Term):
    map: Callable[[MapRules], MapRules] = _same_map
    income: int = 0  # % more, or less, of what the house pays
    limit_cut: int = 0  # % off the limit, once everything else is in it
    no_styles: bool = False  # a rest sells none
    no_blessing: bool = False
    deals_off: int = 0  # deals drawn each act that do nothing in it


def _more_cards(*kinds: str, upgraded: int = 0) -> Callable[[RunState, Stop, Rivals], Rivals]:
    def hook(run: RunState, stop: Stop, rivals: Rivals) -> Rivals:
        if stop.kind not in kinds:
            return rivals
        return replace(rivals, cards=rivals.cards + 1, upgraded=rivals.upgraded + upgraded)

    return hook


def _harder(run: RunState, stop: Stop, rivals: Rivals) -> Rivals:
    return replace(rivals, harder=rivals.harder + 1)


def _fewer_rests(rules: MapRules) -> MapRules:
    return replace(rules, weights={**rules.weights, "rest": 4})


def _early_elites(rules: MapRules) -> MapRules:
    return replace(rules, elite_from=2)


ASCENSION: tuple[Change, ...] = (
    Change(id="a1", foes=_more_cards("elite")),
    Change(id="a2", foes=_harder),
    Change(id="a3", shop=selling(percent=20)),
    Change(id="a4", loss=lambda run, stop, amount: 3000),
    Change(id="a5", fight=more(hold=-1)),
    Change(id="a6", map=_fewer_rests),
    Change(id="a7", foes=_more_cards("boss", upgraded=1)),
    Change(id="a8", shop=selling(offers=-1)),
    Change(id="a9", offers=-1),
    Change(id="a10", limit_cut=20),
)
_COMPLICATIONS: tuple[Change, ...] = (
    Change(id="foe_cards", foes=_more_cards("fight", "elite")),
    Change(id="limit", limit=-3000),
    Change(id="fewer_fichas", income=-25),
    Change(id="dear_shop", shop=selling(percent=15)),
    Change(id="early_elites", map=_early_elites),
    Change(id="boss_cards", foes=_more_cards("boss")),
    Change(id="no_styles", no_styles=True),
    Change(id="deal_off", deals_off=1),
    Change(id="harder", foes=_harder),
    Change(id="no_blessing", no_blessing=True),
)
COMPLICATIONS: Mapping[str, Change] = {change.id: change for change in _COMPLICATIONS}


def changes(run: RunState) -> tuple[Change, ...]:
    """Everything that makes this run harder."""
    drawn = (COMPLICATIONS[name] for name in run.complications)
    return (*ASCENSION[: run.ascension], *drawn)


def draw_complications(rng: Rng, count: int) -> tuple[str, ...]:
    """All ten before any comes again."""
    names: list[str] = []
    while len(names) < count:
        names += rng.shuffled(list(COMPLICATIONS))
    return tuple(names[:count])


def map_rules(run: RunState) -> MapRules:
    rules = MapRules()
    for change in changes(run):
        rules = change.map(rules)
    return rules
