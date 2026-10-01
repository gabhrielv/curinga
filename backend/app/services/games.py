"""Bridges between a room and a game engine (config building, bots, timers, action codec)."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.bots.blackjack import decide as blackjack_decide
from app.services.room_config import RoomConfig

TimerKind = Literal["bet", "turn"]


@dataclass(frozen=True)
class GameAdapter:
    game_id: str
    rules: Any
    build_config: Callable[[RoomConfig, int, tuple[tuple[str, ...], ...]], Any]
    bot_decide: Callable[[dict[str, Any]], dict[str, Any] | None]
    timer_kind: Callable[[Any], TimerKind]
    timeout_action: Callable[[int], Any]
    action_to_json: Callable[[Any], dict[str, Any]]
    action_from_json: Callable[[Mapping[str, Any]], Any]


def _blackjack_config(
    cfg: RoomConfig, seats: int, hands: tuple[tuple[str, ...], ...]
) -> BlackjackConfig:
    return BlackjackConfig(
        seats=seats,
        total_rounds=cfg.total_rounds,
        events_mode=EventsMode(cfg.events_mode),
        chosen_events=tuple(cfg.chosen_events),
        initial_hands=hands,
    )


def _blackjack_timer(state: BlackjackState) -> TimerKind:
    return "bet" if state.phase is Phase.BETTING else "turn"


# Fields an action kind actually uses; the log stores only these (no amount on a hit).
_BLACKJACK_FIELDS: dict[str, tuple[str, ...]] = {
    "bet": ("amount",),
    "play_card": ("index",),
    "discard_card": ("index",),
}


def _blackjack_to_json(action: Action) -> dict[str, Any]:
    out: dict[str, Any] = {"kind": action.kind, "seat": action.seat}
    for name in _BLACKJACK_FIELDS.get(action.kind, ()):
        out[name] = getattr(action, name)
    return out


def _blackjack_from_json(data: Mapping[str, Any]) -> Action:
    return Action(
        kind=data["kind"],
        seat=int(data["seat"]),
        amount=int(data.get("amount", 0)),
        index=int(data.get("index", 0)),
    )


BLACKJACK = GameAdapter(
    game_id="blackjack",
    rules=BlackjackRules(),
    build_config=_blackjack_config,
    bot_decide=blackjack_decide,
    timer_kind=_blackjack_timer,
    timeout_action=lambda seat: Action("timeout", seat),
    action_to_json=_blackjack_to_json,
    action_from_json=_blackjack_from_json,
)

GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK}


def adapter_for(game: str) -> GameAdapter:
    return GAMES[game]


def seat_names(seats: Sequence[Mapping[str, Any]]) -> list[str]:
    return [str(s["name"]) for s in seats]
