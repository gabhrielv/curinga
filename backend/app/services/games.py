"""Bridges between a room and a game engine (config building, bots, timers, action codec)."""

from __future__ import annotations

import math
from collections.abc import Callable, Hashable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal, cast

from app.engine.blackjack.rules import BlackjackRules
from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
from app.engine.bots.blackjack import decide as blackjack_decide
from app.engine.bots.chess import decide as chess_decide
from app.engine.bots.poker import ROTATION
from app.engine.bots.poker import decide as poker_decide
from app.engine.chess.board import BLACK, square, square_name
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action as ChessAction
from app.engine.chess.state import ActionKind as ChessActionKind
from app.engine.chess.state import ChessConfig, ChessState
from app.engine.chess.state import Phase as ChessPhase
from app.engine.core.rng import Rng
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action as PokerAction
from app.engine.poker.state import PokerConfig
from app.services.room_config import (
    CLOCKS,
    BlackjackRoomConfig,
    ChessRoomConfig,
    PokerRoomConfig,
    parse_room_config,
)
from app.services.store import MatchRecord

# "clock": a chess clock, the seat to move's own time left (spec F3 §3.3); the others are the
# room's fixed timers for a bet or a turn.
TimerKind = Literal["bet", "turn", "clock"]
Hands = tuple[tuple[str, ...], ...]
BotDecide = Callable[[dict[str, Any], str | None, Rng], dict[str, Any] | None]


@dataclass(frozen=True)
class MatchSeats:
    """Who sits in a match, as its stored seats keep it: a person or a bot on each seat, the chaos
    hands carried from the room, and (chess) the seat that plays white when the room chose it."""

    kinds: tuple[str, ...]  # "user" or "bot" per seat
    hands: Hands
    white: int | None = None  # None: the engine draws it from the seed

    @classmethod
    def from_rows(cls, rows: Sequence[Mapping[str, Any]]) -> MatchSeats:
        white = next((i for i, row in enumerate(rows) if row.get("white")), None)
        return cls(
            kinds=tuple(str(row["kind"]) for row in rows),
            hands=tuple(tuple(row.get("initial_hand", [])) for row in rows),
            white=white,
        )


@dataclass(frozen=True)
class GameAdapter:
    game_id: str
    rules: Any
    build_config: Callable[[Any, MatchSeats], Any]
    bot_decide: BotDecide  # (view, personality, the bot's random stream) -> payload
    bot_style: Callable[[Any, int], str | None]  # (room config, n) -> the n-th bot's personality
    takeover_style: str | None  # personality that plays for a disconnected human
    timer_kind: Callable[[Any], TimerKind]
    timeout_action: Callable[[int], Any]
    action_to_json: Callable[[Any], dict[str, Any]]
    action_from_json: Callable[[Mapping[str, Any]], Any]
    # A chess clock (spec F3 §3.3). ``turn_key`` changes when a new turn starts (a chaos card
    # played on my turn does not start one); ``clock_left`` is the seat's time left in ms (None
    # without a clock); ``stamp`` writes the measured time into an action before it is applied.
    turn_key: Callable[[Any], Hashable] | None = None
    clock_left: Callable[[Any, int], int | None] | None = None
    stamp: Callable[[Any, float], Any] | None = None
    # What a seat that stays away past the grace does: None, a bot takes it over (21, poker);
    # chess loses by abandonment instead (spec F3 §3.4).
    abandon_action: Callable[[int], Any] | None = None
    # The seat that played black, so a rematch gives it white (chess, spec F3 §3.2).
    black_seat: Callable[[Any], int] | None = None
    # A finished match gets the end-of-match review (chess, spec F3 §6.5).
    reviewed: bool = False
    # What the takeover decides on for an absent person, from their seat's view: None, the view
    # as it is (the 21's takeover plays the person's chaos cards as its own bot would).
    takeover_view: Callable[[dict[str, Any]], dict[str, Any]] | None = None


class LogDecodeError(ValueError):
    """A stored action the codec cannot read back as it wrote it: not an object, no kind or
    seat, or a field of another type (a tampered row). The message names the field, never its
    value."""


def _stored(data: Mapping[str, Any], name: str, kind: type) -> Any:
    """A stored field of exactly this type: the log never holds a bool for an int, a float or a
    text for a number."""
    value = data[name]
    if type(value) is not kind:
        raise LogDecodeError(f"the stored {name!r} is not {kind.__name__}")
    return value


def _kind_and_seat(data: Any) -> tuple[str, int]:
    if not isinstance(data, Mapping) or "kind" not in data or "seat" not in data:
        raise LogDecodeError("a stored action needs its kind and seat")
    return _stored(data, "kind", str), _stored(data, "seat", int)


# The type of every field the 21's and poker's logs hold.
_FIELD_TYPES: dict[str, type] = {
    "amount": int,
    "index": int,
    "card": str,
    "target": int,
    "choice": int,
    "hand": int,
    "card2": str,
    "gag": int,
    "pay": str,
}


def _codec(
    fields: Mapping[str, tuple[str, ...]],
    action_type: Callable[..., Any],
    unset: Mapping[str, Any] | None = None,
) -> tuple[Callable[[Any], dict[str, Any]], Callable[[Mapping[str, Any]], Any]]:
    """The log stores only the fields an action kind uses (no amount on a fold), and reads back
    exactly those, with the types it wrote: a field the log does not hold keeps the action's
    default. A field added after logs were written (``unset``: its name and default) is stored
    only when it differs from the default, so an old row and a new one of the same play match."""
    unset = unset or {}

    def to_json(action: Any) -> dict[str, Any]:
        out: dict[str, Any] = {"kind": action.kind, "seat": action.seat}
        for name in fields.get(action.kind, ()):
            value = getattr(action, name)
            if name not in unset or value != unset[name]:
                out[name] = value
        return out

    def from_json(data: Mapping[str, Any]) -> Any:
        kind, seat = _kind_and_seat(data)
        stored = {
            name: _stored(data, name, _FIELD_TYPES[name])
            for name in fields.get(kind, ())
            if name in data
        }
        return action_type(kind=kind, seat=seat, **stored)

    return to_json, from_json


# ---------------------------------------------------------------------------------------- 21
def _blackjack_config(cfg: Any, seats: MatchSeats) -> BlackjackConfig:
    if not isinstance(cfg, BlackjackRoomConfig):
        raise TypeError("a 21 room needs a 21 config")
    return BlackjackConfig(
        seats=len(seats.kinds),
        total_rounds=cfg.total_rounds,
        events_mode=EventsMode(cfg.events_mode),
        chosen_events=tuple(cfg.chosen_events),
        initial_hands=seats.hands,
    )


def _blackjack_timer(state: BlackjackState) -> TimerKind:
    return "bet" if state.phase is Phase.BETTING else "turn"


def _blackjack_bot(view: dict[str, Any], style: str | None, rng: Rng) -> dict[str, Any] | None:
    return blackjack_decide(view, style)  # no randomness; in a room, no style either


# A play holds the choice and the hand its card asked for (wave 1 spec §4.1, §11.2); a play
# without them stores none. What a run asks the house for says how it was paid, unless by debt.
_bj_to_json, _bj_from_json = _codec(
    {
        "bet": ("amount",),
        "play_card": ("index", "choice", "hand"),
        "discard_card": ("index",),
        "ask_card": ("pay",),
        "take_card": ("index",),
    },
    Action,
    unset={"choice": 0, "hand": -1, "pay": "debt"},
)

BLACKJACK = GameAdapter(
    game_id="blackjack",
    rules=BlackjackRules(),
    build_config=_blackjack_config,
    bot_decide=_blackjack_bot,
    bot_style=lambda cfg, n: None,
    takeover_style=None,
    timer_kind=_blackjack_timer,
    timeout_action=lambda seat: Action("timeout", seat),
    action_to_json=_bj_to_json,
    action_from_json=_bj_from_json,
)


# ------------------------------------------------------------------------------------- poker
HANDS_PER_LEVEL = {"slow": 15, "normal": 10, "turbo": 5}


def _poker_config(cfg: Any, seats: MatchSeats) -> PokerConfig:
    """A poker match always starts with empty chaos hands: the hands kept in the room's series
    are ignored (an old room may still hold Blinds dobram), spec F2 §8."""
    if not isinstance(cfg, PokerRoomConfig):
        raise TypeError("a poker room needs a poker config")
    return PokerConfig(
        seats=len(seats.kinds),
        starting_chips=cfg.starting_chips,
        hand_limit=cfg.hand_limit,
        hands_per_level=HANDS_PER_LEVEL[cfg.blind_speed],
        events_mode=EventsMode(cfg.events_mode),
    )


# A card goes with the choice it needs (spec F2 §8): the Coringa's board card, the Espiã's seat,
# the Troca's hole card. A Coringa+'s second card is stored only when there is one, so older rows
# and new ones of a play match. A Mordaça goes with a call, a raise or an all-in (wave 1 spec
# §11.3): stored only when it does.
_pk_to_json, _pk_from_json = _codec(
    {
        "call": ("gag",),
        "raise": ("amount", "gag"),
        "all_in": ("gag",),
        "play_card": ("index", "card", "card2", "target"),
        "pick_card": ("index",),
        "ask_card": ("pay",),
        "take_card": ("index",),
    },
    PokerAction,
    unset={"card2": "", "gag": -1, "pay": "debt"},
)


def poker_takeover_view(view: dict[str, Any]) -> dict[str, Any]:
    """The seat's view without its chaos cards, so A Rocha never plays the cards of a person who
    is away (spec F2 §4). A copy: the view itself is left as it is."""
    you = view.get("you")
    if you is None:
        return dict(view)
    hidden = {
        **you,
        "chaos_hand": [],
        "playable_cards": [],
        "needs": [],
        "gag": None,
        "legal": [kind for kind in you["legal"] if kind != "play_card"],
    }
    return {**view, "you": hidden}


POKER = GameAdapter(
    game_id="poker",
    rules=PokerRules(),
    build_config=_poker_config,
    bot_decide=poker_decide,
    bot_style=lambda cfg, n: ROTATION[n % len(ROTATION)],
    takeover_style="rock",  # spec F2 §3.4: A Rocha plays for a disconnected human
    timer_kind=lambda state: "turn",  # 30 s per decision
    timeout_action=lambda seat: PokerAction("timeout", seat),
    action_to_json=_pk_to_json,
    action_from_json=_pk_from_json,
    takeover_view=poker_takeover_view,
)


# ------------------------------------------------------------------------------------- chess
def _chess_config(cfg: Any, seats: MatchSeats) -> ChessConfig:
    if not isinstance(cfg, ChessRoomConfig):
        raise TypeError("a chess room needs a chess config")
    seconds, increment = CLOCKS[cfg.clock]
    people = tuple(seat for seat, kind in enumerate(seats.kinds) if kind == "user")
    return ChessConfig(
        clock_ms=seconds * 1000,
        increment_ms=increment * 1000,
        white=seats.white,
        events_mode=EventsMode(cfg.events_mode),
        # A takeback only against the AI (one each), a draw offer only between two people.
        takeback_seats=people if len(people) == 1 else (),
        draw_offers=len(people) == 2,
    )


def _chess_clock_left(state: ChessState, seat: int) -> int | None:
    return state.clocks[seat] if state.config.clock_ms else None


def _chess_stamp(action: ChessAction, seconds: float) -> ChessAction:
    """What ends a turn carries the time since it began (rounded up, so a flag at the instant
    the clock reaches zero is never a millisecond short); a client never sends it."""
    if action.kind in ("move", "end_turn", "flag"):
        return replace(action, elapsed_ms=math.ceil(seconds * 1000))
    return action


_CHESS_FIELDS: dict[str, tuple[str, ...]] = {
    "move": ("from", "to", "promotion", "elapsed_ms"),
    "end_turn": ("elapsed_ms",),
    "flag": ("elapsed_ms",),
    "play_card": ("index", "squares"),
    "choose": ("index",),
    "ask_card": ("pay",),
    "take_card": ("index",),
}


def _chess_to_json(action: ChessAction) -> dict[str, Any]:
    out: dict[str, Any] = {"kind": action.kind, "seat": action.seat}
    for name in _CHESS_FIELDS.get(action.kind, ()):
        if name == "from":
            out["from"] = square_name(action.frm)
        elif name == "to":
            out["to"] = square_name(action.to)
        elif name == "squares":
            if action.squares:  # most cards ask for none
                out["squares"] = [square_name(sq) for sq in action.squares]
        elif name == "pay":
            if action.pay != "debt":
                out["pay"] = action.pay
        else:
            out[name] = getattr(action, name)
    return out


def _stored_square(data: Mapping[str, Any], name: str) -> int:
    if name not in data:
        return -1
    return _square(_stored(data, name, str), name)


def _square(text: object, name: str) -> int:
    try:
        return square(str(text))
    except ValueError:
        raise LogDecodeError(f"the stored {name!r} is not a square") from None


def _chess_from_json(data: Mapping[str, Any]) -> ChessAction:
    kind, seat = _kind_and_seat(data)
    return ChessAction(
        kind=cast(ChessActionKind, kind),  # an unknown kind is the engine's to refuse
        seat=seat,
        frm=_stored_square(data, "from"),
        to=_stored_square(data, "to"),
        promotion=_stored(data, "promotion", str) if "promotion" in data else "",
        index=_stored(data, "index", int) if "index" in data else 0,
        squares=tuple(_square(name, "squares") for name in _stored(data, "squares", list))
        if "squares" in data
        else (),
        pay=_stored(data, "pay", str) if "pay" in data else "debt",
        elapsed_ms=_stored(data, "elapsed_ms", int) if "elapsed_ms" in data else 0,
    )


CHESS = GameAdapter(
    game_id="chess",
    rules=ChessRules(),
    build_config=_chess_config,
    bot_decide=chess_decide,
    bot_style=lambda cfg, n: cfg.ai_level,
    takeover_style=None,  # nobody plays for a chess player who left: they lose by abandonment
    # The chess clock times every move.
    timer_kind=lambda state: "clock",
    timeout_action=lambda seat: ChessAction("flag", seat),
    action_to_json=_chess_to_json,
    action_from_json=_chess_from_json,
    turn_key=lambda state: (
        state.phase is ChessPhase.PLAYING,
        len(state.history),
        state.turns,  # the second move of a Pressa may be left out: no move, a new turn
        state.takebacks_used,
    ),
    clock_left=_chess_clock_left,
    stamp=_chess_stamp,
    abandon_action=lambda seat: ChessAction("forfeit", seat),
    black_seat=lambda state: state.colors.index(BLACK),
    reviewed=True,
)

GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK, "poker": POKER, "chess": CHESS}


def adapter_for(game: str) -> GameAdapter:
    return GAMES[game]


def seat_names(seats: Sequence[Mapping[str, Any]]) -> list[str]:
    return [str(s["name"]) for s in seats]


def setup_state(
    game: str, config: Mapping[str, Any], seats: Sequence[Mapping[str, Any]], seed: bytes
) -> tuple[GameAdapter, Any]:
    """The engine state a stored match started from (its config, seats, chaos hands and seed)."""
    adapter = adapter_for(game)
    built = adapter.build_config(parse_room_config(config), MatchSeats.from_rows(seats))
    return adapter, adapter.rules.setup(built, seed)


def initial_state(match: MatchRecord) -> tuple[GameAdapter, Any]:
    return setup_state(match.game, match.config, match.seats, match.seed)
