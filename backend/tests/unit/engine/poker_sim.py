"""Bot-vs-bot poker matches for strength tests."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from typing import Any

from app.engine.bots.poker import decide
from app.engine.bots.poker_ranges import percentile
from app.engine.core.rng import Rng
from app.engine.poker.hands import Category
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Phase, PokerConfig

R = PokerRules()
Player = Callable[[dict[str, Any], Rng], dict[str, Any] | None]


def naive(view: dict[str, Any], rng: Rng) -> dict[str, Any] | None:
    """Plays only the raw strength of its own cards: no position, odds, ranges or reads."""
    me = view["you"]
    if not me or "fold" not in me["legal"]:
        return None
    legal = me["legal"]
    if view["street"] == "preflop":
        p = percentile(me["hole"])
        strong, fair = p <= 0.1, p <= 0.6
    else:
        rank = Category[me["hand_rank"].upper()]
        strong, fair = rank >= Category.TWO_PAIR, rank >= Category.PAIR
    if strong and "raise" in legal:
        return {"kind": "raise", "amount": me["raise"]["min"]}
    if fair or "check" in legal:
        return {"kind": "check"} if "check" in legal else {"kind": "call"}
    return {"kind": "fold"}


def styled(style: str) -> Player:
    return lambda view, rng: decide(view, style, rng)


def play(players: Sequence[Player], seed: bytes, hand_limit: int = 0) -> tuple[int, ...]:
    """Final chips per seat of one match."""
    state = R.setup(PokerConfig(seats=len(players), hand_limit=hand_limit), seed)
    step = 0
    while state.phase is not Phase.OVER:
        seat = R.pending_seats(state)[0]
        rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
        payload = players[seat](R.view(state, seat), rng)
        assert payload is not None
        state = R.apply(state, R.parse_action(seat, payload)).state
        step += 1
    return tuple(p.chips for p in state.players)
