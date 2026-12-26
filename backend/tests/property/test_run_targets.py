"""The numbers of the run hold what the spec promises (F4 spec §11), by whole runs played by bots.

A failure here means a number moved: measure again with ``scripts/simulate_run.py``, set it right
and write it in ``docs/superpowers/specs/2026-12-25-f4-run-numbers.md``. Each line plays the same
seeds, and the margins are what a sample of this size can miss by luck.

The balance of the whole run is checked in CI (``slow``). Each deal, price and Ascensão by itself
takes an hour of processor: run ``-m numbers`` when a number of the run changes, or a deal, a price
or a level is added."""

from __future__ import annotations

from dataclasses import replace
from functools import cache

import pytest

from app.engine.run.ascension import ASCENSION
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import BENEFITS, PRICES
from scripts.simulate_run import BLANK, Line, Seen, measure

RUNS = 500
TERM_RUNS = 250


@cache
def seen(line: Line, runs: int = RUNS) -> Seen:
    return measure([line], runs)[0]


@pytest.mark.slow
@pytest.mark.parametrize("policy", ["never", "always"])
def test_careful_wins_half_again_as_often_as_never_and_always(policy: str) -> None:
    other = seen(replace(Line(), policy=policy))  # type: ignore[arg-type]
    assert seen(Line()).rate >= 1.5 * other.rate


@pytest.mark.slow
def test_a_careful_first_run_wins_about_one_in_three() -> None:
    # The target is 0.40. The shop that haggles brought it to 0.405, with odds measured before the
    # chess bosses changed: the numbers are set, and this goes back to 0.40, once those fights have
    # been played again (26/12/2026).
    assert 0.28 <= seen(Line()).rate <= 0.43


@pytest.mark.slow
@pytest.mark.parametrize("creditor", [name for name in CREDITORS if name != "casa"])
def test_each_creditor_is_near_the_house(creditor: str) -> None:
    assert 0.7 <= seen(Line(creditor=creditor)).rate / seen(Line()).rate <= 1.3


@pytest.mark.slow
def test_the_last_ascension_is_much_harder_and_can_still_be_won() -> None:
    assert 0.10 <= seen(Line(ascension=len(ASCENSION))).rate <= 0.7 * seen(Line()).rate


@pytest.mark.numbers
@pytest.mark.parametrize("level", range(1, len(ASCENSION) + 1))
def test_each_ascension_is_harder_than_the_one_before(level: int) -> None:
    gain, _ = seen(Line(ascension=level)).over(seen(Line(ascension=level - 1)))
    assert gain <= 0.01


@pytest.mark.numbers
@pytest.mark.parametrize("benefit", BENEFITS)
def test_no_benefit_is_a_must(benefit: str) -> None:
    gain, _ = seen(Line(term=benefit), TERM_RUNS).over(seen(Line(), TERM_RUNS))
    assert gain <= 0.06 + 0.03


@pytest.mark.numbers
@pytest.mark.parametrize("price", PRICES)
def test_no_price_ruins_a_deal(price: str) -> None:
    gain, _ = seen(Line(term=price), TERM_RUNS).over(seen(Line(term=BLANK), TERM_RUNS))
    assert gain >= -0.02 - 0.03


@pytest.mark.slow
def test_going_on_past_a_boss_gives_the_same_odds_with_less_luck() -> None:
    """A run goes on past every boss, worth the chance of having beaten it: the same mean as
    drawing who dies there, and a smaller error for as many runs."""
    drawn, weighed = measure([Line(drawn=True), Line()], 300)
    assert {share for ends in drawn.ends for share in ends} == {0, 1}
    assert weighed.error < 0.6 * drawn.error
    apart = abs(weighed.rate - drawn.rate)
    assert apart < 3 * (weighed.error**2 + drawn.error**2) ** 0.5
