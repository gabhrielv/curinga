"""The measured odds of each fight of a run, and fights drawn from them (F4 spec §11)."""

from __future__ import annotations

import sys
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import pytest

from app.engine.bots.chess_levels import LEVELS
from app.engine.bots.poker import ROTATION
from app.engine.bots.run import wants
from app.engine.chess.rules import ChessRules
from app.engine.run.bosses import BOSSES
from app.engine.run.fight import FightSpec, fight_spec
from app.engine.run.state import FightReport
from scripts import run_odds
from scripts.run_odds import Cell, Odds, as_in_a_match, cells, fit, load_odds, place_of
from tests.unit.engine.chess_helpers import chaos_match, play_moves
from tests.unit.engine.run_helpers import enter, on_the_way, report
from tests.unit.services.test_stockfish import FAKE

GAMES = ("blackjack", "poker", "chess")


@pytest.fixture(scope="module")
def odds() -> Odds:
    return load_odds()


def every_fight() -> Iterator[FightSpec]:
    """Each act, kind of stop, foe and boss, from A0 to the hardest Infinito."""
    levels = [(n, ()) for n in range(11)]
    hard = [
        (10, ("foe_cards", "boss_cards", "harder")),
        (10, ("foe_cards", "boss_cards", "harder") * 2),
    ]
    for ascension, complications in [*levels, *hard]:
        for act in (1, 2, 3):
            fields = {"act": act, "ascension": ascension, "complications": complications}
            for game in GAMES:
                for kind in (game, f"elite {game}"):
                    for foe in range(len(ROTATION)) if game == "poker" else (0,):
                        run = on_the_way(kind, **fields)
                        stops = tuple(replace(stop, foe=foe) for stop in run.stops)
                        yield fight_spec(enter(replace(run, stops=stops)))
            for boss in (b.id for b in BOSSES.values() if b.act == act):
                yield fight_spec(enter(on_the_way(bosses=(boss,) * 3, **fields)))


def test_the_odds_file_covers_every_fight_a_run_can_ask_for(odds: Odds) -> None:
    for spec in every_fight():
        before = 0.0
        for asked in (0, 1, 3, 6):
            win, draw, steps = odds.fight(spec, asked)
            assert 0 < win < 1 and 0 <= draw < 1 and win + draw <= 1 and 0 <= steps <= 10
            assert win >= before  # a card more never makes it worse
            before = win


def test_a_harder_fight_is_won_less_often(odds: Odds) -> None:
    def win(what: str, **changes: object) -> float:
        return odds.fight(fight_spec(enter(on_the_way(*([what] if what else []), **changes))), 2)[0]

    for game in GAMES:
        assert win(game) > win(game, act=3)
        assert win(game, act=2) > win(f"elite {game}", act=2)
        assert win(game, act=2) >= win(game, act=2, complications=("foe_cards",))
    assert win("poker") > win("poker", ascension=2)


def test_every_cell_was_played(odds: Odds) -> None:
    measured = {cell.key: cell for cell in odds.cells}
    for spec, asked, games in cells():
        assert measured[place_of(spec, asked).key].games >= games


def test_the_curve_stays_close_to_what_was_played(odds: Odds) -> None:
    """No cell further from the fit than its own sample could explain, but for one in twenty."""
    far = Counter()
    for cell in odds.cells:
        win = odds.win(cell)
        spread = (win * (1 - win) / cell.games) ** 0.5
        far[abs(cell.wins / cell.games - win) > max(0.05, 3 * spread)] += 1
    assert far[True] <= len(odds.cells) / 20


def test_the_fit_finds_a_known_curve() -> None:
    base = place_of(fight_spec(enter(on_the_way("blackjack"))), 0)
    rates = {0: 0.40, 2: 0.45, 4: 0.50, 6: 0.55}
    played = [
        replace(base, asked=asked, games=100_000, wins=int(100_000 * rate))
        for asked, rate in rates.items()
    ]
    curve = fit(played)
    for asked, rate in rates.items():
        assert curve.win(replace(base, asked=asked)) == pytest.approx(rate, abs=0.01)


def test_a_drawn_fight_uses_the_real_account(odds: Odds) -> None:
    spec = fight_spec(enter(on_the_way("poker", debt=5000)))
    told = [odds.play(spec, n.to_bytes(16, "big"), wants("careful", spec)) for n in range(2000)]
    assert {t.asked for t in told} == {4}  # 1 + 2 + 3 + 4 thousand
    lost = [t for t in told if t.result == "lose"]
    assert all(t.debt == 15_000 - 1000 * t.steps for t in lost)
    win, _, steps = odds.fight(spec, 4)
    assert sum(t.result == "win" for t in told) / 2000 == pytest.approx(win, abs=0.04)
    assert sum(t.steps for t in lost) / len(lost) == pytest.approx(steps, abs=0.2)
    never = odds.play(spec, bytes(16), wants("never", spec))
    assert never.asked == 0 and never.limit == 50_000


def test_cards_given_count_as_cards(odds: Odds) -> None:
    plain, gifts = (
        fight_spec(enter(on_the_way("poker", benefits=names))) for names in ((), ("couvert",))
    )
    assert gifts.config.duel.terms.gifts == 1
    wins = []
    for spec in (plain, gifts):
        told = [odds.play(spec, n.to_bytes(16, "big"), wants("never", spec)) for n in range(6000)]
        wins.append(sum(t.result == "win" for t in told) / 6000)
    assert wins[1] > wins[0]


def test_a_cell_is_written_and_read(odds: Odds) -> None:
    for cell in odds.cells:
        assert Cell.from_json(cell.to_json()) == cell


def test_the_other_side_of_the_chess_is_the_one_of_a_real_match(tmp_path: Path) -> None:
    """Stockfish where no chaos is at work, at the level's strength: what a person will meet."""
    said = tmp_path / "said.txt"
    theirs = as_in_a_match([sys.executable, str(FAKE), "ok", "e2e4", str(said)])
    state = play_moves(ChessRules(), chaos_match(ChessRules()), "a2a3 h7h6 h2h3 a7a6")
    move = theirs("chess", ChessRules().view(state, 0), "club", bytes(16), "bots:4")
    assert move == {"kind": "move", "from": "e2", "to": "e4", "promotion": None}
    assert f"setoption name UCI_Elo value {LEVELS['club'].elo}" in said.read_text()


def test_one_fight_is_played_again_and_the_others_stay(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, odds: Odds
) -> None:
    monkeypatch.setattr(run_odds, "DATA", tmp_path / "run_odds.json")
    monkeypatch.setattr(run_odds, "ProcessPoolExecutor", lambda *a, **k: ThreadPoolExecutor(1))
    monkeypatch.setattr(run_odds, "_one", lambda job: report("win"))
    old = [replace(cell, wins=0) for cell in odds.cells]
    run_odds.write(old)
    run_odds.play_again("blackjack", "landlady", 1, "")
    after = {cell.key: cell for cell in run_odds.read()}
    assert after.keys() == {cell.key for cell in old}
    for cell in old:
        again = after[cell.key]
        assert again == cell if cell.place != "landlady" else again.wins == again.games == 1000


def test_a_first_look_plays_one_fight_and_writes_nothing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(run_odds, "DATA", tmp_path / "run_odds.json")
    monkeypatch.setattr(run_odds, "ProcessPoolExecutor", lambda *a, **k: ThreadPoolExecutor(1))
    played: list[tuple[str, int, int]] = []

    def one(job: tuple[FightSpec, int, int]) -> FightReport:
        spec, asked, n = job
        played.append((spec.foes[0].name, asked, n))
        return report("draw" if n < 20 else "win" if n < 80 else "lose")

    monkeypatch.setattr(run_odds, "_one", one)
    run_odds.look("blackjack", "landlady", 1, "", games=100)
    assert played == [("landlady", run_odds.LOOK_ASKED, n) for n in range(100)]
    said = capsys.readouterr().out
    assert "60 won, 20 drawn, 20 lost" in said
    assert "passed 75% \u00b110" in said  # a drawn boss is played again: 60 of the 80 decided
    assert not (tmp_path / "run_odds.json").exists()
    played.clear()
    run_odds.look("chess", "fight", 1, sys.executable, games=1)  # one for each level
    assert len(played) == len(LEVELS)
    assert "won 0%" in capsys.readouterr().out
