"""Whole solo runs, played by bots, to see how often each kind of player wins (F4 spec §11).
Outside CI, but for the targets in ``tests/property/test_run_targets.py``.

A line is one way of playing one kind of run: who is owed, how hard it is, when the player asks
the house for cards, and a deal they may start with. Its fights come from the odds measured by
``run_odds.py``; ``--real`` plays the 21's and the poker's instead, card by card. Every line plays
the same seeds, so two lines differ by what they are and not by their luck.

    uv run python scripts/simulate_run.py --runs 4000
    uv run python scripts/simulate_run.py --runs 4000 --policy always --creditor banco --ascension 3
    uv run python scripts/simulate_run.py --runs 4000 --with couvert --real
    uv run python scripts/simulate_run.py --table benefits --table prices
"""

from __future__ import annotations

import argparse
import hashlib
import math
import sys
from collections.abc import Iterable, Iterator, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, replace
from functools import cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engine.bots.run import Policy, play_fight, play_run, wants
from app.engine.core.types import View
from app.engine.run import view
from app.engine.run.ascension import ASCENSION
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.fight import FightSpec
from app.engine.run.rules import ACTS, RunRules
from app.engine.run.signed import guarantor_of, here
from app.engine.run.state import Deal, FightReport, RunAction, RunPhase, RunState
from scripts.run_odds import Odds, load_odds


class ShortView(RunRules):
    """The rules, without what a simulated run spent most of its time on: the map is in the view
    only when a way is being chosen, since no bot looks at it otherwise, and the list of what is
    possible is made once for each decision, not again to check the answer."""

    def __init__(self) -> None:
        self._listed: tuple[RunState, tuple[RunAction, ...]] | None = None

    def legal_actions(self, run: RunState) -> tuple[RunAction, ...]:
        if self._listed is None or self._listed[0] is not run:
            self._listed = run, tuple(super().legal_actions(run))
        return self._listed[1]

    def view(self, run: RunState) -> View:
        legal = self.legal_actions(run)
        if run.phase is not RunPhase.MAP:
            run = replace(run, stops=tuple(stop for stop in run.stops if stop.id in run.path))
        return view.render(run, legal)


RULES = ShortView()
POLICIES: tuple[Policy, ...] = ("never", "thrifty", "careful", "always")
ENDS = ("debt 1", "boss 1", "debt 2", "boss 2", "debt 3", "boss 3", "won")
BLANK = "magnifier"  # a benefit no bot looks at: a price is weighed on it


@dataclass(frozen=True, slots=True)
class Line:
    policy: Policy = "careful"
    creditor: str = "casa"
    ascension: int = 0
    infinite: int = 0
    term: str | None = None  # a benefit or a price, signed before the run starts
    real: bool = False  # the 21 and the poker are played, card by card
    drawn: bool = False  # who dies at a boss is drawn, as in ``real``: only to check the other way

    @property
    def name(self) -> str:
        level = f"infinite {self.infinite}" if self.infinite else f"A{self.ascension}"
        parts = (self.creditor, level, self.policy, self.term, "real" if self.real else None)
        return " ".join(part for part in parts if part)


@dataclass(frozen=True, slots=True)
class Seen:
    """What a line's runs came to: for each one, how much of it ended at each of ``ENDS``."""

    ends: tuple[tuple[float, ...], ...]
    asked: float = 0
    fights: float = 0

    def ended(self, end: str) -> float:
        return sum(run[ENDS.index(end)] for run in self.ends) / len(self.ends)

    @property
    def wins(self) -> list[float]:
        return [run[-1] for run in self.ends]

    @property
    def rate(self) -> float:
        return self.ended("won")

    @property
    def error(self) -> float:
        """One standard error of the rate."""
        return _mean_and_error(self.wins)[1]

    def over(self, other: Seen) -> tuple[float, float]:
        """How much more often this line wins than the other on the same seeds, and the error."""
        return _mean_and_error([a - b for a, b in zip(self.wins, other.wins, strict=True)])


def _mean_and_error(values: Sequence[float]) -> tuple[float, float]:
    mean = sum(values) / len(values)
    spread = sum((x - mean) ** 2 for x in values) / max(1, len(values) - 1)
    return mean, math.sqrt(spread / len(values))


@cache
def _odds() -> Odds:
    return load_odds()


def begin(line: Line, seed: bytes) -> RunState:
    run = RULES.start(line.creditor, line.ascension, line.infinite, seed)
    if line.term is None:
        return run
    deal = Deal(1, line.term) if line.term in BENEFITS else Deal(1, BLANK, price=line.term)
    return replace(run, deals=(deal,), next_uid=2)


class Told:
    """One run's fights, and what is left of it: a run goes on past each boss, worth the chance
    of having beaten it. Drawing who dies there gives the same mean, with far more luck in it."""

    def __init__(self, line: Line) -> None:
        self.line = line
        self.left = 1.0  # how much of the run got this far
        self.at_bosses = [0.0] * ACTS
        self.asked = self.fights = 0.0

    def fight(self, run: RunState, spec: FightSpec, seed: bytes) -> FightReport:
        asks, here_now = wants(self.line.policy, spec), self.left
        if self.line.real and spec.game != "chess":
            told = play_fight(spec, seed, asks)
        elif spec.boss and not self.line.drawn and guarantor_of(run) is None:
            told, survives = _odds().survive(spec, seed, asks)
            self.at_bosses[run.act - 1] += here_now * (1 - survives)
            self.left *= survives
        else:
            told = _odds().play(spec, seed, asks)
        self.asked += here_now * told.asked
        self.fights += here_now
        return told

    def ends(self, run: RunState) -> tuple[float, ...]:
        """How much of the run ended at each of ``ENDS``, now that it is over."""
        out = [0.0] * len(ENDS)
        out[1:-1:2] = self.at_bosses
        stop = here(run)
        at_boss = stop is not None and stop.kind == "boss"
        out[-1 if run.won else 2 * (run.act - 1) + at_boss] += self.left
        return tuple(out)


def one(job: tuple[Line, int]) -> tuple[tuple[float, ...], float, float]:
    """Run ``n`` of a line: how it ended, the cards asked for and the fights."""
    line, n = job
    seed = hashlib.sha256(f"run#{n}".encode()).digest()[:16]
    told = Told(line)
    end = play_run(RULES, begin(line, seed), seed, told.fight)
    return told.ends(end), told.asked, told.fights


def measure(lines: Sequence[Line], runs: int, workers: int = 1, first: int = 0) -> list[Seen]:
    """Each line's runs, on the seeds ``first`` to ``first + runs``."""
    jobs = [(line, n) for line in lines for n in range(first, first + runs)]
    if workers == 1:
        done = [one(job) for job in jobs]
    else:
        with ProcessPoolExecutor(workers) as pool:
            done = list(pool.map(one, jobs, chunksize=50))
    out = []
    for i in range(len(lines)):
        mine = done[i * runs : (i + 1) * runs]
        ends, asked, fights = zip(*mine, strict=True)
        out.append(Seen(ends, sum(asked), sum(fights)))
    return out


# ------------------------------------------------------------------ on the screen
def tables(base: Line) -> dict[str, list[Line]]:
    """The first line of each is the one the others are compared with."""
    return {
        "policies": [
            replace(base, policy=policy)
            for policy in sorted(POLICIES, key=lambda policy: policy != base.policy)
        ],
        "creditors": [replace(base, creditor=name) for name in CREDITORS],
        "ascension": [replace(base, ascension=n) for n in range(len(ASCENSION) + 1)],
        "benefits": [base, *(replace(base, term=term) for term in BENEFITS)],
        "prices": [replace(base, term=BLANK), *(replace(base, term=term) for term in PRICES)],
    }


def report(lines: Sequence[Line], seen: Iterable[Seen]) -> Iterator[str]:
    first: Seen | None = None
    for line, this in zip(lines, seen, strict=True):
        first = first or this
        apart, error = this.over(first)
        dead = " ".join(f"{this.ended(end):4.0%}" for end in ENDS[:-1])
        yield (
            f"{line.name:<44} wins {this.rate:5.1%} ±{2 * this.error:4.1%}"
            f"   against the first {100 * apart:+5.1f} ±{200 * error:3.1f}"
            f"   dies by the debt and at the boss, by act: {dead}"
            f"   cards a fight {this.asked / max(1, this.fights):.1f}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=4000)
    parser.add_argument("--policy", choices=POLICIES, default="careful")
    parser.add_argument("--creditor", choices=list(CREDITORS), default="casa")
    parser.add_argument("--ascension", type=int, default=0)
    parser.add_argument("--infinite", type=int, default=0)
    parser.add_argument("--with", dest="term", choices=[*BENEFITS, *PRICES])
    parser.add_argument("--real", action="store_true", help="play the 21 and the poker")
    parser.add_argument("--table", choices=list(tables(Line())), action="append", default=[])
    parser.add_argument("--workers", type=int, default=7)
    args = parser.parse_args()
    line = Line(args.policy, args.creditor, args.ascension, args.infinite, args.term, args.real)
    wanted = [tables(line)[name] for name in args.table] or [[line]]
    for lines in wanted:
        print("\n".join(report(lines, measure(lines, args.runs, args.workers))), flush=True)
        print()


if __name__ == "__main__":
    main()
