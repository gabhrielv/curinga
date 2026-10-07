"""Bridges between a room and a game engine (config building, bots, timers, action codec)."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.bots.blackjack import decide as blackjack_decide
from app.engine.bots.poker import ROTATION
from app.engine.bots.poker import decide as poker_decide
from app.engine.core.rng import Rng
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action as PokerAction
from app.engine.poker.state import PokerConfig
from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig

TimerKind = Literal["bet", "turn"]
Hands = tuple[tuple[str, ...], ...]
BotDecide = Callable[[dict[str, Any], str | None, Rng], dict[str, Any] | None]


@dataclass(frozen=True)
class GameAdapter:
    game_id: str
    rules: Any
    build_config: Callable[[Any, int, Hands], Any]
    bot_decide: BotDecide  # (view, personality, the bot's random stream) -> payload
    bot_style: Callable[[int], str | None]  # personality of the n-th bot seat of a match
    takeover_style: str | None  # personality that plays for a disconnected human
    timer_kind: Callable[[Any], TimerKind]
    timeout_action: Callable[[int], Any]
    action_to_json: Callable[[Any], dict[str, Any]]
    action_from_json: Callable[[Mapping[str, Any]], Any]


def _codec(
    fields: Mapping[str, tuple[str, ...]], action_type: Callable[..., Any]
) -> tuple[Callable[[Any], dict[str, Any]], Callable[[Mapping[str, Any]], Any]]:
    """The log stores only the fields an action kind uses (no amount on a fold)."""

    def to_json(action: Any) -> dict[str, Any]:
        out: dict[str, Any] = {"kind": action.kind, "seat": action.seat}
        for name in fields.get(action.kind, ()):
            out[name] = getattr(action, name)
        return out

    def from_json(data: Mapping[str, Any]) -> Any:
        return action_type(
            kind=data["kind"],
            seat=int(data["seat"]),
            amount=int(data.get("amount", 0)),
            index=int(data.get("index", 0)),
        )

    return to_json, from_json


# ---------------------------------------------------------------------------------------- 21
def _blackjack_config(cfg: Any, seats: int, hands: Hands) -> BlackjackConfig:
    if not isinstance(cfg, BlackjackRoomConfig):
        raise TypeError("a 21 room needs a 21 config")
    return BlackjackConfig(
        seats=seats,
        total_rounds=cfg.total_rounds,
        events_mode=EventsMode(cfg.events_mode),
        chosen_events=tuple(cfg.chosen_events),
        initial_hands=hands,
    )


def _blackjack_timer(state: BlackjackState) -> TimerKind:
    return "bet" if state.phase is Phase.BETTING else "turn"


def _blackjack_bot(view: dict[str, Any], style: str | None, rng: Rng) -> dict[str, Any] | None:
    return blackjack_decide(view)  # the 21 bot has one style and no randomness


_bj_to_json, _bj_from_json = _codec(
    {"bet": ("amount",), "play_card": ("index",), "discard_card": ("index",)}, Action
)

BLACKJACK = GameAdapter(
    game_id="blackjack",
    rules=BlackjackRules(),
    build_config=_blackjack_config,
    bot_decide=_blackjack_bot,
    bot_style=lambda n: None,
    takeover_style=None,
    timer_kind=_blackjack_timer,
    timeout_action=lambda seat: Action("timeout", seat),
    action_to_json=_bj_to_json,
    action_from_json=_bj_from_json,
)


# ------------------------------------------------------------------------------------- poker
HANDS_PER_LEVEL = {"slow": 15, "normal": 10, "turbo": 5}


def _poker_config(cfg: Any, seats: int, hands: Hands) -> PokerConfig:
    if not isinstance(cfg, PokerRoomConfig):
        raise TypeError("a poker room needs a poker config")
    return PokerConfig(
        seats=seats,
        starting_chips=cfg.starting_chips,
        hand_limit=cfg.hand_limit,
        hands_per_level=HANDS_PER_LEVEL[cfg.blind_speed],
        events_mode=EventsMode(cfg.events_mode),
        chosen_events=tuple(cfg.chosen_events),
        initial_hands=hands,
    )


_pk_to_json, _pk_from_json = _codec(
    {"raise": ("amount",), "play_card": ("index",), "discard_card": ("index",)}, PokerAction
)

POKER = GameAdapter(
    game_id="poker",
    rules=PokerRules(),
    build_config=_poker_config,
    bot_decide=poker_decide,
    bot_style=lambda n: ROTATION[n % len(ROTATION)],
    takeover_style="rock",  # spec F2 §3.4: A Rocha plays for a disconnected human
    timer_kind=lambda state: "turn",  # 30 s per decision
    timeout_action=lambda seat: PokerAction("timeout", seat),
    action_to_json=_pk_to_json,
    action_from_json=_pk_from_json,
)

GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK, "poker": POKER}


def adapter_for(game: str) -> GameAdapter:
    return GAMES[game]


def seat_names(seats: Sequence[Mapping[str, Any]]) -> list[str]:
    return [str(s["name"]) for s in seats]
