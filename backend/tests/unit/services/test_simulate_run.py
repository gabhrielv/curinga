"""The simulator of whole runs (F4 spec §11): what a line plays and how two are compared. The
targets themselves are in ``tests/property/test_run_targets.py``."""

from __future__ import annotations

import pytest

from app.engine.bots.run import play_run
from app.engine.run.ascension import ASCENSION
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES
from app.engine.run.rules import RunRules
from app.engine.run.state import RunPhase
from scripts import simulate_run as sim
from scripts.simulate_run import BLANK, ENDS, Line, Seen, Told, begin, measure, tables


@pytest.mark.parametrize("line", [Line(), Line("always", "agiota", 10), Line(term="shortcut")])
def test_the_short_view_plays_the_same_runs(line: Line) -> None:
    """The simulator leaves out of a view what no bot reads, to be quick: nothing else changes."""
    for n in range(6):
        seed = n.to_bytes(16, "big")
        ends = [
            play_run(rules, begin(line, seed), seed, Told(line).fight)
            for rules in (RunRules(), sim.RULES)
        ]
        assert ends[0] == ends[1] and ends[0].phase is RunPhase.OVER


def test_a_line_may_start_with_a_benefit_or_a_price() -> None:
    assert begin(Line(), bytes(16)).deals == ()
    (deal,) = begin(Line(term="encore"), bytes(16)).deals
    assert (deal.benefit, deal.price) == ("encore", None)
    (deal,) = begin(Line(term="loss_1500"), bytes(16)).deals
    assert (deal.benefit, deal.price) == (BLANK, "loss_1500")


def test_the_tables_cover_every_benefit_price_creditor_and_level() -> None:
    base = Line()
    seen = tables(base)
    assert [line.term for line in seen["benefits"]] == [None, *BENEFITS]
    assert [line.term for line in seen["prices"]] == [BLANK, *PRICES]
    assert {line.creditor for line in seen["creditors"]} == set(CREDITORS)
    assert [line.ascension for line in seen["ascension"]] == list(range(len(ASCENSION) + 1))
    assert all(lines[0].policy == "careful" for lines in seen.values())


def won(*shares: float) -> Seen:
    ends = tuple((1 - share, *[0.0] * (len(ENDS) - 2), share) for share in shares)
    return Seen(ends=ends)


def test_two_lines_are_compared_seed_by_seed() -> None:
    a, b = won(1, 1, 0, 0), won(1, 0, 0, 0)
    mean, error = a.over(b)
    assert a.rate == 0.5 and mean == 0.25
    assert error == pytest.approx(0.25)
    assert a.over(a) == (0, 0)


def test_the_same_line_is_measured_the_same_twice() -> None:
    first, again = measure([Line(), Line()], 5)
    assert first == again and first.fights >= 5
    assert first.asked > 0 and measure([Line("never")], 5)[0].asked == 0


def test_every_run_ends_somewhere() -> None:
    (seen,) = measure([Line()], 20)
    assert all(sum(ends) == pytest.approx(1) for ends in seen.ends)
    assert sum(seen.ended(end) for end in ENDS) == pytest.approx(1)
    assert seen.ended("won") == pytest.approx(seen.rate)
