"""Builders for poker engine tests: chosen stacks, button and cards."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from app.engine.events.scheduler import SchedulerState
from app.engine.poker.hands import new_deck
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, Player, PokerConfig, PokerState

R = PokerRules()


def table(chips: Sequence[int], button: int = 0, **config: Any) -> PokerState:
    """Hand 1 with these stacks (0 = already eliminated) and this button, blinds posted."""
    cfg = PokerConfig(seats=len(chips), **config)
    state = R.setup(cfg, bytes(16))
    players = tuple(Player(seat=i, chips=c, eliminated=c == 0) for i, c in enumerate(chips))
    before = replace(
        state,
        phase=Phase.HAND_END,
        hand_no=0,
        button=button,
        players=players,
        scheduler=SchedulerState(pool=state.scheduler.pool),
        last_hand=None,
    )
    return R._run(before)[0]


def rig(state: PokerState, holes: Mapping[int, str], board: str = "") -> PokerState:
    """Give seats these hole cards and put ``board`` on top of the deck (dealt in order)."""
    fixed = {seat: tuple(cards.split()) for seat, cards in holes.items()}
    top = tuple(board.split())
    used = {c for cards in fixed.values() for c in cards} | set(top) | set(state.board)
    rest = tuple(c for c in new_deck() if c not in used)
    players = tuple(replace(p, hole=fixed.get(p.seat, p.hole)) for p in state.players)
    return replace(state, players=players, deck=top + rest, deck_pos=0)


def act(state: PokerState, seat: int, kind: str, amount: int = 0) -> PokerState:
    return R.apply(state, Action(kind, seat, amount=amount)).state  # type: ignore[arg-type]


def total_chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)
