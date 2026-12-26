"""Which match each stop of the map is, and what the run hears when it ends (F4 spec §6.3, §10.2).

A stop's match is a pure function of the run's state: nothing about it is stored, so it can be
opened again, or checked, from the state alone.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from app.engine.blackjack.state import BlackjackConfig, EventsMode
from app.engine.bots.blackjack import STYLES as RIVALS
from app.engine.bots.chess_levels import LEVELS as CHESS
from app.engine.bots.poker import ROTATION
from app.engine.chess.state import ChessConfig
from app.engine.core.types import Outcome, SeatId
from app.engine.events.hand import HAND_LIMIT
from app.engine.house import Duel, HouseTerms, PriceRule, complete, in_reach, open_account
from app.engine.poker.state import PokerConfig
from app.engine.run import difficulty
from app.engine.run.bosses import BOSSES, Boss
from app.engine.run.difficulty import BOSS_CARDS, CHIPS, HARDER_CHIPS
from app.engine.run.signed import creditor_of, gain, here, limit_of, terms, waiting_for
from app.engine.run.state import FIGHTS, FightReport, Rivals, RunState, Stop

ME: SeatId = 0


@dataclass(frozen=True, slots=True)
class Foe:
    name: str  # who it is: a boss, or the character that goes with a style
    style: str  # how its bot plays


@dataclass(frozen=True, slots=True)
class FightSpec:
    game: str
    config: Any
    foes: tuple[Foe, ...]  # seats 1 on
    act: int
    floor: int
    attempt: int

    @property
    def boss(self) -> bool:
        return self.foes[0].name in BOSSES


def fight_spec(run: RunState) -> FightSpec:
    """The match of the stop I am at."""
    stop = here(run)
    if stop is None or stop.kind not in FIGHTS:
        raise ValueError("there is no fight here")
    return spec_at(run, stop)


@dataclass(frozen=True, slots=True)
class Table:
    """Who sits at a stop, before anything is known of what I owe."""

    game: str
    foes: tuple[Foe, ...]
    rivals: Rivals
    boss: Boss | None

    @property
    def foe_cards(self) -> int:
        return min(self.rivals.cards, HAND_LIMIT)


def table_at(run: RunState, stop: Stop) -> Table:
    boss = BOSSES[run.bosses[run.act - 1]] if stop.kind == "boss" else None
    game = boss.game if boss is not None else stop.game
    if game is None:
        raise ValueError("there is no fight at this stop")
    rivals = _rivals(run, stop)
    act = run.act if boss is None or boss.chess is None else 1  # that one says how it plays
    level = min(len(difficulty.ACTS), max(act, 1 + rivals.harder))
    return Table(game, _FOES[game](level, stop, boss), rivals, boss)


def spec_at(run: RunState, stop: Stop) -> FightSpec:
    table = table_at(run, stop)
    rivals, boss = table.rivals, table.boss
    duel = Duel(
        ME,
        fight_terms(run, stop),
        foe_cards=table.foe_cards,
        foe_upgraded=min(HAND_LIMIT, rivals.upgraded + max(0, rivals.cards - HAND_LIMIT)),
        foe_deals=boss is not None and difficulty.BOSSES[boss.id].deals,
    )
    options = boss.options if boss is not None else {}
    config = _CONFIGS[table.game](duel, 1 + len(table.foes), rivals, options)
    return FightSpec(table.game, config, table.foes, run.act, stop.floor, run.attempt)


# ------------------------------------------------------------------ who sits there
def _next_after(names: Sequence[str], n: int) -> str:
    return names[(n + 1) % len(names)]


def _rivals(run: RunState, stop: Stop) -> Rivals:
    rivals = Rivals(BOSS_CARDS if stop.kind == "boss" else run.act - 1 + (stop.kind == "elite"))
    for term in (*terms(run), *waiting_for(run, "fight")):
        rivals = term.foes(run, stop, rivals)
    return rivals


def _blackjack_foes(level: int, stop: Stop, boss: Boss | None) -> tuple[Foe, ...]:
    style = difficulty.ACTS[level - 1].rival
    if boss is not None:
        return (Foe(boss.id, style),)
    names = [style]
    if stop.kind == "elite":
        names.append(_next_after(RIVALS, RIVALS.index(style)))
    return tuple(Foe(name, style) for name in names)


def _poker_foes(level: int, stop: Stop, boss: Boss | None) -> tuple[Foe, ...]:
    if boss is not None:
        return (Foe(boss.id, boss.style or ROTATION[0]),)
    names = [ROTATION[stop.foe]]
    if stop.kind == "elite":
        names.append(_next_after(ROTATION, stop.foe))
    return tuple(Foe(name, name) for name in names)


def _chess_foes(level: int, stop: Stop, boss: Boss | None) -> tuple[Foe, ...]:
    line = difficulty.ACTS[level - 1]
    name = line.chess_elite if stop.kind == "elite" else line.chess  # one AI, never two
    if boss is not None and boss.chess is not None:
        name = max(name, boss.chess, key=list(CHESS).index)
    return (Foe(boss.id if boss is not None else name, name),)


_FOES: Mapping[str, Callable[[int, Stop, Boss | None], tuple[Foe, ...]]] = {  # by level
    "blackjack": _blackjack_foes,
    "poker": _poker_foes,
    "chess": _chess_foes,
}


# ------------------------------------------------------------------ what I owe
def fight_terms(run: RunState, stop: Stop) -> HouseTerms:
    """My account as the fight begins, after everything I signed and was promised."""
    percent = creditor_of(run).card_percent
    account = HouseTerms(
        debt=run.debt,
        limit=limit_of(run),
        base=difficulty.ACTS[run.act - 1].card,
        prices=() if percent == 100 else (PriceRule(percent=percent),),
        asked=run.asked,
        steps=run.steps,
    )
    for term in (*terms(run), *waiting_for(run, "fight")):
        account = term.fight(run, stop, account)
    # a boss played again goes on from its ruler: the step given at the start was given then
    return replace(account, free_steps=0) if run.steps else account


def cards_in_reach(run: RunState, stop: Stop) -> int:
    """How many cards what I owe still lets me ask for at a stop, with what getting there adds."""
    if stop.id not in run.path:
        run = gain(run, *(term.entered(run, stop) for term in terms(run)))
    return in_reach(fight_terms(run, stop))


def rest_of_the_ruler(run: RunState, stop: Stop, told: FightReport) -> tuple[int, list[int], int]:
    """A win completes the ruler: the debt it leaves, what each step took and what was over."""
    account, _ = open_account(fight_terms(run, stop), bytes(16), {})
    account, each, over = complete(replace(account, debt=told.debt, steps=told.steps))
    return account.debt, list(each), over


# ------------------------------------------------------------------ the three games
Options = Mapping[str, Any]


def _blackjack(duel: Duel, seats: int, rivals: Rivals, options: Options) -> BlackjackConfig:
    return BlackjackConfig(seats=seats, events_mode=EventsMode.RANDOM, duel=duel, **options)


def _poker(duel: Duel, seats: int, rivals: Rivals, options: Options) -> PokerConfig:
    if rivals.harder:
        mine, *theirs = options.get("seat_chips", (CHIPS,) * seats)
        percent = 100 + HARDER_CHIPS * rivals.harder
        options = {**options, "seat_chips": (mine, *(n * percent // 100 for n in theirs))}
    return PokerConfig(seats=seats, events_mode=EventsMode.RANDOM, duel=duel, **options)


def _chess(duel: Duel, seats: int, rivals: Rivals, options: Options) -> ChessConfig:
    mine: dict[str, Any] = {"clock_ms": 0, "increment_ms": 0, "takeback_seats": (ME,), **options}
    return ChessConfig(events_mode=EventsMode.RANDOM, duel=duel, **mine)


_CONFIGS: Mapping[str, Callable[[Duel, int, Rivals, Options], Any]] = {
    "blackjack": _blackjack,
    "poker": _poker,
    "chess": _chess,
}
_HAND: Mapping[str, Callable[[Any], tuple[str, ...]]] = {  # my cards never played
    "blackjack": lambda state: state.seats[ME].chaos_hand,
    "poker": lambda state: state.players[ME].chaos_hand,
    "chess": lambda state: state.hands[ME],
}


def fight_seed(run_seed: bytes, act: int, floor: int, attempt: int) -> bytes:
    """Each fight has its own: showing one never shows the run's."""
    place = bytes([act, floor]) + attempt.to_bytes(2, "big")
    return hashlib.sha256(run_seed + b"fight" + place).digest()[:16]


def report(spec: FightSpec, match_state: Any, outcome: Outcome) -> FightReport:
    account = match_state.house
    alone = len(outcome.winners) == 1
    return FightReport(
        result=("win" if alone else "draw") if ME in outcome.winners else "lose",
        debt=account.debt,
        limit=account.terms.limit,
        asked=account.asked,
        steps=account.steps,
        left=len(_HAND[spec.game](match_state)),
        purse=account.purse,
        loyal=account.loyal,
    )
