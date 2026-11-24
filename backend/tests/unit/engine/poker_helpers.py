"""Builders for poker engine tests: chosen stacks, button, hand number, chaos hands and cards."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from app.engine.poker.hands import new_deck
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, Player, PokerConfig, PokerState

R = PokerRules()


def table(
    chips: Sequence[int],
    button: int = 0,
    *,
    hand: int = 1,
    chaos: Mapping[int, tuple[str, ...]] | None = None,
    rules: PokerRules = R,
    **config: Any,
) -> PokerState:
    """Hand ``hand`` with these stacks (0 = already eliminated), this button and these chaos
    hands held before it starts (the hand's own deal comes on top), blinds posted."""
    cfg = PokerConfig(seats=len(chips), **config)
    state = rules.setup(cfg, bytes(16))
    held = chaos or {}
    players = tuple(
        Player(seat=i, chips=c, eliminated=c == 0, chaos_hand=held.get(i, ()))
        for i, c in enumerate(chips)
    )
    before = replace(
        state,
        phase=Phase.HAND_END,
        hand_no=hand - 1,
        button=button,
        players=players,
        last_hand=None,
        recent_hands=(),
    )
    if hand > 1:  # the button moves on when a later hand starts: start it one live seat back
        seats = len(chips)
        back = next(
            (button - step) % seats
            for step in range(1, seats + 1)
            if not players[(button - step) % seats].eliminated
        )
        before = replace(before, button=back)
    return rules._run(before)[0]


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


def play(
    state: PokerState, seat: int, index: int = 0, card: str = "", target: int = -1
) -> PokerState:
    """``seat`` plays the chaos card at ``index`` with this choice."""
    return R.apply(state, Action("play_card", seat, index=index, card=card, target=target)).state


def next_hand(state: PokerState) -> PokerState:
    """Everyone folds to the last seat, so the next hand starts."""
    hand = state.hand_no
    while state.hand_no == hand and state.phase is Phase.BETTING:
        state = act(state, state.to_act, "fold")  # type: ignore[arg-type]
    return state


def total_chips(state: PokerState) -> int:
    return sum(p.chips + p.invested for p in state.players)
