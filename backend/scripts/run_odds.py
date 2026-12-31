"""How often each fight of a run is won, by how many cards I ask for (F4 spec §11). Outside CI.

It plays the real matches with a bot in every seat (``app/engine/bots/run.py``) and keeps what it
saw in ``data/run_odds.json``: a cell for each fight and number of cards. Each cell is saved as it
ends, so a stopped run goes on from there. The 21 and the poker take minutes; the chess, hours.

    nice -n 19 uv run python scripts/run_odds.py --game blackjack
    nice -n 19 uv run python scripts/run_odds.py --game chess
    nice -n 19 uv run python scripts/run_odds.py --look gravedigger  # near its target? In minutes
    nice -n 19 uv run python scripts/run_odds.py --only gravedigger  # once its numbers are set
    uv run python scripts/run_odds.py --show

At chess the other side is the server's: Stockfish where no chaos is at work, our own search in the
rest. The API's image has the Stockfish that a real match uses, so run the chess in it.

``Odds`` joins the cells of a game with one logistic curve, since forty games of a cell alone are
only good to eight points: who plays there, what they hold and each card of mine move it.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import shutil
import sys
from collections.abc import Iterable, Iterator, Mapping, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engine.bots.poker import ROTATION
from app.engine.bots.run import Theirs, Wants, play_fight, take, way_to_pay
from app.engine.catalog import CATALOG
from app.engine.core.rng import Rng
from app.engine.house import Account, act, advance, open_account, played, refusal, render
from app.engine.run.bosses import BOSSES
from app.engine.run.difficulty import CHIPS
from app.engine.run.fight import FightSpec, fight_spec
from app.engine.run.rules import RunRules
from app.engine.run.state import FightReport, Stop
from app.services.bots import BotRunner
from app.services.stockfish import StockfishClient

DATA = Path(__file__).resolve().parent / "data" / "run_odds.json"
GAMES = ("blackjack", "poker", "chess")
ASKED = (0, 2, 4, 6)
PLAYED = {"blackjack": 1000, "poker": 200, "chess": 40}  # games a cell
BOSS_PLAYED = {**PLAYED, "chess": 100}  # one lost there ends a run: worth knowing better
LOOK_ASKED = 2  # cards of mine in a first look
RULES = RunRules()


@dataclass(frozen=True, slots=True)
class Cell:
    """A fight, as far as its odds go, the cards I ask for in it, and what was seen."""

    game: str
    place: str  # "fight", "elite" (two foes: at chess it is one, stronger) or the boss's name
    styles: tuple[str, ...]
    foe_cards: int
    foe_upgraded: int
    harder: int  # % more poker chips than the place usually has
    asked: int
    games: int = 0
    wins: int = 0
    draws: int = 0
    steps: int = 0  # of the ruler, in all the defeats
    left: int = 0  # cards left in my hand, in all the games
    paid: int = 0  # cards really asked for, in all the games

    @property
    def key(self) -> str:
        who = (self.game, self.place, *self.styles)
        return "|".join(map(str, (*who, *self._numbers())))

    def _numbers(self) -> tuple[int, ...]:
        return (self.foe_cards, self.foe_upgraded, self.harder, self.asked)

    def features(self) -> dict[str, float]:
        """What moves the curve: who is there, as one, and the numbers. The first two cards of
        mine are worth more than the ones after."""
        numbers = (*self._numbers(), min(self.asked, 2))
        by_name = zip(_NUMBERS, numbers, strict=True)
        who = " ".join((self.place, *self.styles))
        return {who: 1.0, **{name: number * _NUMBERS[name] for name, number in by_name}}

    def to_json(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> Cell:
        return cls(**{**data, "styles": tuple(data["styles"])})


# what each one more does to me: a card of theirs never helps, a card of mine never hurts
_NUMBERS = {"foe_cards": -1.0, "foe_upgraded": -1.0, "harder": -0.04, "asked": 1.0, "first": 1.0}


def place_of(spec: FightSpec, asked: int) -> Cell:
    duel, name = spec.config.duel, spec.foes[0].name
    boss = BOSSES.get(name)
    harder = 0
    if spec.game == "poker" and spec.config.seat_chips:
        usual = CHIPS if boss is None else boss.options.get("seat_chips", (CHIPS, CHIPS))[1]
        harder = 100 * spec.config.seat_chips[1] // usual - 100
    return Cell(
        game=spec.game,
        place=name if boss is not None else ("elite" if len(spec.foes) > 1 else "fight"),
        styles=tuple(sorted(foe.style for foe in spec.foes)),
        foe_cards=duel.foe_cards,
        foe_upgraded=duel.foe_upgraded,
        harder=harder,
        asked=asked,
    )


# ------------------------------------------------------------------ the fights to play
def _spec(kind: str, game: str | None, act: int, foe: int = 0, **changes: Any) -> FightSpec:
    stop = Stop("stop", 5, 0, kind, game, foe)  # type: ignore[arg-type]
    run = RULES.start("casa", 0, 0, bytes(16))
    return fight_spec(replace(run, act=act, stops=(stop,), path=("stop",), **changes))


def cells() -> list[tuple[FightSpec, int, int]]:
    """Every fight of A0 with none to six cards of mine, and enough harder ones to tell what a
    card of theirs, an upgrade, a level and more chips are worth."""
    plain, harder = [], []
    for number in (1, 2, 3):
        for game in GAMES:
            foes = range(len(ROTATION)) if game == "poker" else (0,)
            plain += [_spec(kind, game, number, foe) for kind in ("fight", "elite") for foe in foes]
        for boss in (b.id for b in BOSSES.values() if b.act == number):
            bosses = (boss,) * 3
            plain.append(_spec("boss", None, number, bosses=bosses))
            harder.append(_spec("boss", None, number, bosses=bosses, ascension=7))
            for more in (("harder",), ("harder",) * 2):  # each level it can play at
                harder.append(_spec("boss", None, number, bosses=bosses, complications=more))
    for game in GAMES:
        for more in (("foe_cards",) * 2, ("harder",), ("harder",) * 2):
            harder.append(_spec("fight", game, 1, complications=more))
        harder.append(_spec("elite", game, 3, complications=("foe_cards",) * 2))
    wanted = []
    for spec in plain:
        games = BOSS_PLAYED if spec.boss else PLAYED
        wanted += [(spec, asked, games[spec.game]) for asked in ASKED]
    wanted += [(spec, asked, PLAYED[spec.game]) for spec in harder for asked in (0, 4)]
    seen: dict[str, tuple[FightSpec, int, int]] = {}
    for spec, asked, games in wanted:
        seen.setdefault(place_of(spec, asked).key, (spec, asked, games))
    return list(seen.values())


def as_in_a_match(stockfish: Sequence[str]) -> Theirs:
    """The other seats think with the server's own bot runner, in this process."""
    loop, bots = asyncio.new_event_loop(), BotRunner(0, StockfishClient(stockfish))
    return lambda *what: loop.run_until_complete(bots.decide(*what))


_theirs: Theirs | None = None  # of this worker process


def _start(stockfish: Sequence[str] | None) -> None:
    global _theirs
    _theirs = as_in_a_match(stockfish) if stockfish else None


def _one(job: tuple[FightSpec, int, int]) -> FightReport:
    spec, asked, n = job
    duel = spec.config.duel
    terms = replace(duel.terms, limit=10**9)  # as many as I say, whatever they cost
    spec = replace(spec, config=replace(spec.config, duel=replace(duel, terms=terms)))
    seed = hashlib.sha256(f"{place_of(spec, 0).key}#{n}".encode()).digest()[:16]
    return play_fight(spec, seed, lambda house, _: bool(house["asked"] < asked), _theirs)


def _engine(game: str, stockfish: str) -> tuple[list[str] | None]:
    """What each worker process starts with; it ends here when the chess has no Stockfish."""
    if game == "chess" and shutil.which(stockfish) is None:
        raise SystemExit(f"no Stockfish at {stockfish}: the chess is measured with it")
    return ([stockfish] if game == "chess" else None,)


def look(game: str, place: str, workers: int, stockfish: str, games: int | None = None) -> None:
    """A first look at a fight whose numbers are being set: few games, and nothing is saved. It
    says whether it is near its target; ``play_again`` is what the runs are simulated with."""
    seen: dict[str, FightSpec] = {}
    for spec, asked, _ in cells():
        cell = place_of(spec, asked)
        usual = (cell.foe_upgraded, cell.harder, asked) == (0, 0, LOOK_ASKED)
        if (cell.game, cell.place) == (game, place) and usual:
            seen[cell.key] = spec
    engine = _engine(game, stockfish)
    with ProcessPoolExecutor(workers, initializer=_start, initargs=engine) as pool:
        for key, spec in seen.items():
            jobs = [(spec, LOOK_ASKED, n) for n in range(games or BOSS_PLAYED[game])]
            told = [report.result for report in pool.map(_one, jobs)]
            won, drawn, lost = (told.count(result) for result in ("win", "draw", "lose"))
            # a boss drawn is played again: what counts there is who won the others
            rate, off = _share(won, won + lost if spec.boss else len(told))
            print(
                f"{key}: {won} won, {drawn} drawn, {lost} lost;"
                f" {'passed' if spec.boss else 'won'} {rate:.0%} \u00b1{100 * off:.0f}",
                flush=True,
            )


def _share(some: int, all_: int) -> tuple[float, float]:
    """The share, and how far off chance alone may put it (two standard errors)."""
    share = some / max(1, all_)
    return share, 2 * math.sqrt(share * (1 - share) / max(1, all_))


def play_cells(game: str, workers: int, stockfish: str, only: str | None = None) -> None:
    """The cells of a game that are still short, or one fight's, each saved as it ends."""
    engine = _engine(game, stockfish)
    with ProcessPoolExecutor(workers, initializer=_start, initargs=engine) as pool:
        for spec, asked, games in cells():
            cell = place_of(spec, asked)
            known = {c.key: c for c in read()}
            cell = known.get(cell.key, cell)
            if spec.game != game or cell.games >= games or only not in (None, cell.place):
                continue
            jobs = [(spec, asked, n) for n in range(cell.games, games)]
            chunk = 1 if game == "chess" else 10
            for told in pool.map(_one, jobs, chunksize=chunk):
                cell = replace(
                    cell,
                    games=cell.games + 1,
                    wins=cell.wins + (told.result == "win"),
                    draws=cell.draws + (told.result == "draw"),
                    steps=cell.steps + (told.steps if told.result == "lose" else 0),
                    left=cell.left + told.left,
                    paid=cell.paid + told.asked,
                )
            write([*(c for c in read() if c.key != cell.key), cell])
            print(f"{cell.key}: {cell.wins}/{cell.games}", flush=True)


def play_again(game: str, place: str, workers: int, stockfish: str) -> None:
    """One fight from nothing: what was seen of it is no longer true once its numbers change. If
    this is stopped, ``--game`` plays what is missing."""
    _engine(game, stockfish)  # with none, nothing is forgotten
    write([c for c in read() if (c.game, c.place) != (game, place)])
    play_cells(game, workers, stockfish, only=place)


def read() -> list[Cell]:
    return [Cell.from_json(data) for data in json.loads(DATA.read_text())] if DATA.exists() else []


def write(all_cells: Iterable[Cell]) -> None:
    lines = [json.dumps(cell.to_json()) for cell in sorted(all_cells, key=lambda c: c.key)]
    DATA.parent.mkdir(exist_ok=True)
    fresh = DATA.with_suffix(".new")
    fresh.write_text("[\n" + ",\n".join(lines) + "\n]\n")
    fresh.replace(DATA)  # whole or not at all: a stopped run leaves the last good one


# ------------------------------------------------------------------ the curve
@dataclass(frozen=True, slots=True)
class Curve:
    weights: Mapping[str, float]

    def win(self, cell: Cell) -> float:
        return _logistic(sum(self.weights.get(k, 0.0) * x for k, x in cell.features().items()))


def _logistic(x: float) -> float:
    return 1 / (1 + math.exp(-max(-30.0, min(30.0, x))))


def fit(played: Sequence[Cell]) -> Curve:
    """The likeliest logistic curve through these cells (Newton's method, with a pull towards
    zero too light to be seen, which settles what two features could share). A number that would
    help the wrong side is noise, and is left out."""
    names = sorted({name for cell in played for name in cell.features()})
    while True:
        weights = _newton(played, names)
        wrong = [name for name in names if name in _NUMBERS and weights[name] < 0]
        if not wrong:
            return Curve(weights)
        names = [name for name in names if name not in wrong]


def _newton(played: Sequence[Cell], names: Sequence[str], pull: float = 0.01) -> dict[str, float]:
    rows = [[cell.features().get(name, 0.0) for name in names] for cell in played]
    w = [0.0] * len(names)
    for _ in range(40):
        slope = [-pull * x for x in w]
        curve = [[pull * (i == j) for j in range(len(names))] for i in range(len(names))]
        for row, cell in zip(rows, played, strict=True):
            p = _logistic(sum(a * x for a, x in zip(w, row, strict=True)))
            some = [i for i, x in enumerate(row) if x]
            for i in some:
                slope[i] += row[i] * (cell.wins - cell.games * p)
                for j in some:
                    curve[i][j] += row[i] * row[j] * cell.games * p * (1 - p)
        step = _solve(curve, slope)
        w = [a + b for a, b in zip(w, step, strict=True)]
        if max(map(abs, step)) < 1e-9:
            break
    return dict(zip(names, w, strict=True))


def _solve(matrix: list[list[float]], right: list[float]) -> list[float]:
    rows = [[*row, value] for row, value in zip(matrix, right, strict=True)]
    size = len(rows)
    for i in range(size):
        pivot = max(range(i, size), key=lambda r: abs(rows[r][i]))
        rows[i], rows[pivot] = rows[pivot], rows[i]
        for r in range(i + 1, size):
            by = rows[r][i] / rows[i][i]
            rows[r] = [a - by * b for a, b in zip(rows[r], rows[i], strict=True)]
    out = [0.0] * size
    for i in reversed(range(size)):
        known = sum(rows[i][j] * out[j] for j in range(i + 1, size))
        out[i] = (rows[i][size] - known) / rows[i][i]
    return out


# ------------------------------------------------------------------ the odds
@dataclass(frozen=True, slots=True)
class Odds:
    cells: tuple[Cell, ...]
    curves: Mapping[str, Curve]
    # by game and place: draws among the fights not won, steps of a defeat, cards left in hand
    ends: Mapping[tuple[str, str], tuple[float, float, float]] = field(repr=False)

    def win(self, cell: Cell) -> float:
        return self.curves[cell.game].win(cell)

    def fight(self, spec: FightSpec, asked: int) -> tuple[float, float, float]:
        """The chance of a win and of a draw, and the steps a defeat has done on average."""
        cell = place_of(spec, asked)
        win = self.win(cell)
        draws, steps, _ = self.ends[cell.game, cell.place]
        return win, (1 - win) * draws, steps

    def play(self, spec: FightSpec, seed: bytes, wants: Wants) -> FightReport:
        """A fight drawn from the odds."""
        return self._drawn(spec, seed, wants, may_lose=True)[0]

    def survive(self, spec: FightSpec, seed: bytes, wants: Wants) -> tuple[FightReport, float]:
        """The same fight among the times it is not lost, and how often that is."""
        return self._drawn(spec, seed, wants, may_lose=False)

    def _drawn(
        self, spec: FightSpec, seed: bytes, wants: Wants, *, may_lose: bool
    ) -> tuple[FightReport, float]:
        """The account is the real one: every card is asked for at the start and played at once."""
        rng = Rng.from_seed(seed, "odds")
        terms = spec.config.duel.terms
        deck = {card.id: card.rarity for card in CATALOG.for_game(spec.game)}
        account, gifts = open_account(terms, seed, deck)
        account, cards = _ask(account, spec, wants, len(gifts))
        win, draw, steps = self.fight(spec, cards)
        luck = _chance(rng) * (1 if may_lose else win + draw)
        result = "win" if luck < win else "draw" if luck < win + draw else "lose"
        if result == "lose":
            account, _ = advance(account, _round(steps, rng))
        left = min(cards, _round(self.ends[spec.game, place_of(spec, 0).place][2], rng))
        told = FightReport(
            result,  # type: ignore[arg-type]
            debt=account.debt,
            limit=terms.limit,
            asked=account.asked,
            steps=account.steps,
            left=left,
            purse=account.purse,
            loyal=account.loyal,
        )
        return told, win + draw


def _ask(account: Account, spec: FightSpec, wants: Wants, cards: int) -> tuple[Account, int]:
    """Every card I want, each played as it comes, and how many I played in all."""

    def playable(card: str) -> bool:
        return True

    spent = 0
    while refusal(account, (), playable) is None:
        shown = render(account, (), playable)
        if not wants(shown, spent):
            break
        pay = way_to_pay(shown, act=spec.act, boss=spec.boss)
        spent += shown["price"] if pay == "debt" else 0
        account, _, _ = act(account, "ask_card", (), playable, pay=pay)
        offer = render(account, (), playable)
        account, hand, _ = act(
            account, "take_card", (), playable, index=take({"you": {"house": offer}})
        )
        account, back = played(account, hand[0])
        cards += 1 + back
    return account, cards


def _chance(rng: Rng) -> float:
    return rng.randbelow(10**9) / 10**9


def _round(mean: float, rng: Rng) -> int:
    """A whole number that is ``mean`` on average."""
    return int(mean) + (_chance(rng) < mean % 1)


def odds_of(played: Sequence[Cell]) -> Odds:
    curves = {game: fit([c for c in played if c.game == game]) for game in {c.game for c in played}}
    ends = {}
    for place in {(c.game, c.place) for c in played}:
        here = [c for c in played if (c.game, c.place) == place]
        games, wins, draws = (sum(getattr(c, n) for c in here) for n in ("games", "wins", "draws"))
        ends[place] = (
            draws / max(1, games - wins),
            sum(c.steps for c in here) / max(1, games - wins - draws),
            sum(c.left for c in here) / games,
        )
    return Odds(tuple(played), curves, ends)


def load_odds() -> Odds:
    return odds_of(read())


# ------------------------------------------------------------------ on the screen
def _lines(odds: Odds) -> Iterator[str]:
    for game, curve in sorted(odds.curves.items()):
        yield f"\n{game}: " + ", ".join(f"{k} {w:+.2f}" for k, w in sorted(curve.weights.items()))
        for cell in (c for c in odds.cells if c.game == game):
            seen, said = cell.wins / cell.games, odds.win(cell)
            draws, steps, left = odds.ends[game, cell.place]
            yield (
                f"  {cell.key:<48} played {seen:5.1%}  curve {said:5.1%}"
                f"  asked {cell.paid / cell.games:.1f}  draws {draws:4.1%}"
                f"  steps {steps:.1f}  left {left:.1f}"
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", choices=GAMES)
    parser.add_argument(
        "--only",
        choices=("fight", "elite", *BOSSES),
        help="forget one fight and play it again: after a change to its numbers",
    )
    parser.add_argument(
        "--look",
        choices=("fight", "elite", *BOSSES),
        help="a hundred games of one fight, saved nowhere: is it near its target?",
    )
    parser.add_argument(
        "--workers", type=int, help="7; 4 at chess, where Stockfish plays by the clock"
    )
    parser.add_argument("--stockfish", default="/usr/games/stockfish")
    parser.add_argument("--show", action="store_true")
    args = parser.parse_args()
    place = args.look or args.only
    if place in BOSSES:
        args.game = BOSSES[place].game
    if place and not args.game:
        parser.error("a fight or an elite needs a --game")
    args.workers = args.workers or (4 if args.game == "chess" else 7)
    if args.look:
        look(args.game, args.look, args.workers, args.stockfish)
    elif args.only:
        play_again(args.game, args.only, args.workers, args.stockfish)
    elif args.game:
        play_cells(args.game, args.workers, args.stockfish)
    if args.show:
        print("\n".join(_lines(load_odds())))


if __name__ == "__main__":
    main()
