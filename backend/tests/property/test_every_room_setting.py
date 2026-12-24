"""Every room setting the API accepts, played to the end through the room's game adapter.

Each setting gets one seeded match whose seats mix the ways a seat is played in a room: a person
choosing any legal action (chaos cards included, on the turn, with an answer for what the card
asks), a
person who keeps every chaos card, a bot of the room's rotation, the bot that takes over a
disconnected person (chess: a person who leaves and loses by abandonment), and the turn clock
running out (chess: the flag).
After every action the engine's invariants hold; at the end the match has an outcome, and its
action log, sent through the adapter's JSON codec as the event store keeps it, replays to the
same final state.
"""

from __future__ import annotations

import hashlib
import itertools
import json
import random
from collections.abc import Iterator
from dataclasses import replace
from typing import Any, get_args

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.blackjack.events import BLACKJACK_CARDS
from app.engine.blackjack.state import Phase as BlackjackPhase
from app.engine.bots import chess as chess_bot
from app.engine.bots import chess_cards
from app.engine.chess.board import BLACK, WHITE, kind_of
from app.engine.chess.cards import CHESS_DECK
from app.engine.chess.movegen import in_check
from app.engine.chess.sight import HALF
from app.engine.chess.state import Phase as ChessPhase
from app.engine.chess.turns import HAND_MOST, HAND_START
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import base_id
from app.engine.events.modes import EventsMode
from app.engine.poker.events import POKER_CARDS, WAVE1_POKER_CARDS, WILD_CARD
from app.engine.poker.state import HAND_CAP
from app.engine.poker.state import Phase as PokerPhase
from app.services.games import BLACKJACK, CHESS, POKER, GameAdapter, MatchSeats
from app.services.room_config import (
    AiLevel,
    BlackjackRoomConfig,
    ChessRoomConfig,
    ClockName,
    EventsModeName,
    PokerRoomConfig,
)
from tests.property.test_blackjack_properties import check_transition, check_views

SEATS = range(2, 7)
MODES: tuple[str, ...] = get_args(EventsModeName)
# A person who plays a chaos card now and then, one who keeps every card, a bot of the room's
# rotation and the bot that takes over a disconnected person.
SEAT_KINDS = ("person", "keeper", "bot", "takeover")
CHESS_SEAT_KINDS = ("person", "keeper", "bot", "leaves")
MAX_ACTIONS = 40_000
# The chess bot's levels differ by their search budget; a few dozen positions keep 24 settings fast.
TINY_LEVELS = {name: replace(level, budget=40) for name, level in chess_bot.LEVELS.items()}
TINY_CARDS = dict.fromkeys(chess_cards.CARD_BUDGET, 400)
CHESS_SECRETS = frozenset(
    {"rng", "key", "buffer", "counter", "seed", "chaos_rng", "draft_rng", "deal_rng"}
)
POKER_SECRETS = frozenset(
    {"deck", "deck_pos", "hole", "secret", "seed", "key", "deck_rng", "events_rng", "draft_rng"}
)


def _keys(obj: Any) -> set[str]:
    if isinstance(obj, dict):
        return set(obj) | {key for value in obj.values() for key in _keys(value)}
    if isinstance(obj, list):
        return {key for value in obj for key in _keys(value)}
    return set()


def _events(mode: str, cards: tuple[str, ...]) -> dict[str, Any]:
    return {"events_mode": mode, "chosen_events": cards if mode == "chosen" else ()}


def blackjack_rooms() -> Iterator[BlackjackRoomConfig]:
    cards = tuple(c.id for c in BLACKJACK_CARDS)
    for seats, mode, rounds in itertools.product(SEATS, MODES, (10, 15, 20)):
        yield BlackjackRoomConfig(seats=seats, total_rounds=rounds, **_events(mode, cards))


CARDS_21 = tuple(c.id for c in BLACKJACK_CARDS)


def chosen_21_rooms() -> Iterator[BlackjackRoomConfig]:
    """The 21's cards in the rooms: each chosen alone, then the ten together, at a full table and
    at two seats."""
    for seats, chosen in itertools.product((6, 2), (*((card,) for card in CARDS_21), CARDS_21)):
        yield BlackjackRoomConfig(seats=seats, total_rounds=20, **_events("chosen", chosen))


def poker_rooms() -> Iterator[PokerRoomConfig]:
    """Poker plays its chaos on or off (spec F2 §3.1, decision 16): no chosen cards, no draft."""
    for seats, mode, chips, limit, speed in itertools.product(
        SEATS, ("off", "random"), (1000, 2000), (0, 30, 50), ("slow", "normal", "turbo")
    ):
        yield PokerRoomConfig(
            seats=seats, starting_chips=chips, hand_limit=limit, blind_speed=speed, events_mode=mode
        )


def chess_rooms() -> Iterator[ChessRoomConfig]:
    """Chess plays its chaos on or off (spec F3 §3.1): no chosen cards, no draft."""
    for clock, mode, level in itertools.product(
        get_args(ClockName), ("off", "random"), get_args(AiLevel)
    ):
        yield ChessRoomConfig(clock=clock, ai_level=level, events_mode=mode)


def _check_chess(after: Any) -> None:
    """The golden rule (spec F3 §4.3): the side not to move is never in check. Views hold no
    secret, never another seat's chaos hand, and none of the other side's pieces in the Fog while
    the match is played."""
    pos = after.pos
    if after.phase is ChessPhase.PLAYING:
        assert not in_check(replace(pos, turn=1 - pos.turn)), "the chaos left a king in check"
    for seat in (0, 1):
        view = CHESS.rules.view(after, seat)
        json.dumps(view)
        mine = {k: v for k, v in view.items() if k != "you"}
        assert not _keys(mine) & CHESS_SECRETS
        assert all(s["chaos_hand"] is None for s in view["seats"])  # hands show only in "you"
        assert view["you"]["chaos_hand"] == list(after.hands[seat])
        in_fog = any(veil.seat == seat for veil in after.veils)
        if in_fog and after.phase is ChessPhase.PLAYING:  # the end lifts the Fog
            hidden = 1 - after.colors[seat]  # the other side, on its own half
            theirs = str.islower if after.colors[seat] == WHITE else str.isupper
            board = view["board"]
            assert not any(theirs(board[sq]) for sq in HALF[hidden]), "the Fog let a piece through"
        assert all(
            after.pos.board[sq] and kind_of(after.pos.board[sq]) != "k" for sq in after.pos.locked
        )
    assert after.colors in ((WHITE, BLACK), (BLACK, WHITE))


def _chess_person(state: Any, seat: int, rng: random.Random, keeps: bool, leaves: bool) -> Any:
    """A person at the board: mostly moves, now and then a chaos card, a takeback or a draw
    offer, rarely resigns; one who leaves loses by abandonment at some point. The server stamps
    each move with the time it took, which sometimes runs the clock out."""
    rules, legal = CHESS.rules, CHESS.rules.legal_actions(state, seat)
    if leaves and rng.random() < 0.01:
        return CHESS.abandon_action(seat)  # type: ignore[misc]
    roll = rng.random()
    if "choose" in legal:
        offers = rules.view(state, seat)["you"]["offers"]
        return rules.parse_action(seat, {"kind": "choose", "index": rng.randrange(len(offers))})
    saving = "play_card" in legal and "move" not in legal  # in checkmate, unless a card saves
    if "play_card" in legal and not keeps and (roll < 0.08 or saving):
        me = rules.view(state, seat)["you"]
        index = rng.choice(me["playable_cards"])
        need = me["needs"][index]
        sets, options = need["sets"], need["options"]
        picked = rng.choice(sets) if sets is not None else rng.sample(options, need["count"])
        return rules.parse_action(seat, {"kind": "play_card", "index": index, "squares": picked})
    if "end_turn" in legal and roll > 0.7:  # a Pressa's second move is left out
        return _timed(state, seat, {"kind": "end_turn"}, rng)
    for kind, chance in (
        ("accept_draw", 0.3),
        ("takeback", 0.05),
        ("offer_draw", 0.01),
        ("resign", 0.001),
    ):
        if kind in legal and rng.random() < chance:
            return rules.parse_action(seat, {"kind": kind})
    if "move" not in legal:  # a keeper in checkmate with a card that would save it
        return rules.parse_action(seat, {"kind": "resign"})
    move = rng.choice(rules.view(state, seat)["you"]["moves"])
    payload = {"kind": "move", "from": move["from"], "to": move["to"]}
    if move["promotion"]:
        payload["promotion"] = move["promotion"]
    return _timed(state, seat, payload, rng)


def _timed(state: Any, seat: int, payload: dict[str, Any], rng: random.Random) -> Any:
    left = CHESS.clock_left(state, seat)  # type: ignore[misc]
    spent = rng.uniform(0, 30) if left is None else rng.uniform(0, min(left / 1000 * 1.02, 30))
    return CHESS.stamp(CHESS.rules.parse_action(seat, payload), spent)  # type: ignore[misc]


def _chips(state: Any) -> int:
    return sum(p.chips + p.invested for p in state.players)


def _check_poker(before: Any, after: Any, seats: int) -> None:
    assert _chips(after) == _chips(before), "poker chips are never made or lost"
    assert all(p.chips >= 0 for p in after.players)
    for seat in range(seats):
        view = POKER.rules.view(after, seat)
        assert not _keys({k: v for k, v in view.items() if k != "you"}) & POKER_SECRETS
        assert view["you"]["hole"] == list(after.players[seat].hole)
        json.dumps(view)
    spectator = POKER.rules.view(after, None)
    assert spectator["you"] is None and not _keys(spectator) & POKER_SECRETS
    # Chaos cards are playable only with events on, and only by the seat to act.
    for seat in range(seats):
        view = POKER.rules.view(after, seat)
        assert all(s["chaos_hand"] is None for s in view["seats"])  # hands show only in "you"
        assert view["you"]["chaos_hand"] == list(after.players[seat].chaos_hand)
        assert len(view["you"]["needs"]) == len(after.players[seat].chaos_hand)
        if "play_card" in view["you"]["legal"]:
            assert after.config.events_mode is not EventsMode.OFF and after.to_act == seat
    # The Coringa waits for the board (wave 1 spec §11.3): no hand waits for a choice, and no
    # Coringa is playable before the flop.
    if after.phase is PokerPhase.BETTING:
        assert POKER.rules.pending_seats(after) == (after.to_act,)
    if not after.board and after.to_act is not None:
        me = after.players[after.to_act]
        assert not any(
            base_id(me.chaos_hand[i]) == WILD_CARD
            for i in POKER.rules.playable_indices(after, after.to_act)
        )


def _person(adapter: GameAdapter, state: Any, seat: int, rng: random.Random, keeps: bool) -> Any:
    """Any legal action, as a person could send it. A chaos card goes now and then (never, for a
    keeper), so hands also reach the end of a match full and (21) a won draft forces a discard.
    A poker card goes with a choice for what it needs: a board card, a seat to spy or which of
    my cards a Troca drops; a Mordaça goes now and then with a call, a raise or an all-in."""
    rules = adapter.rules
    legal = rules.legal_actions(state, seat)
    moves = [k for k in legal if k != "play_card"]
    plays = "play_card" in legal and not keeps and (not moves or rng.random() < 0.1)
    kind = "play_card" if plays else rng.choice(moves)
    data: dict[str, Any] = {"kind": kind}
    if kind == "play_card":
        data["index"] = rng.choice(rules.playable_indices(state, seat))
        if adapter is POKER:
            needs = rules.card_needs(state, seat, data["index"])
            for name in ("card", "target"):
                if name in needs:
                    data[name] = rng.choice(needs[name])
            if "card2" in needs:  # a Coringa+: another board card
                data["card2"] = rng.choice([c for c in needs["card2"] if c != data["card"]])
            if "hole" in needs:  # a Troca: which of my cards goes (the payload's ``card``)
                data["card"] = rng.choice(needs["hole"])
        elif adapter is BLACKJACK:  # a limit or a threshold, one of my hands
            asked = rules.view(state, seat)["you"]["needs"][data["index"]]
            data |= {name: rng.choice(offered) for name, offered in asked.items()}
    elif kind == "discard_card":
        data["index"] = rng.randrange(3)  # one of the three old cards
    elif kind == "raise":
        me = state.players[seat]
        data["amount"] = rng.randint(rules.min_raise_to(state), me.bet + me.chips)
    if adapter is POKER and kind in ("call", "raise", "all_in") and not keeps:
        gag = rules.gag_index(state, seat)
        if gag is not None and rng.random() < 0.3:
            data["gag"] = gag
    elif kind == "bet":
        cfg = state.config
        data["amount"] = rng.randint(cfg.min_bet, state.seats[seat].chips)  # up to the stack
    return rules.parse_action(seat, data)


def _next(
    adapter: GameAdapter,
    room: Any,
    state: Any,
    kinds: list[str],
    seed: bytes,
    step: int,
    rng: random.Random,
) -> Any:
    rules = adapter.rules
    pending = rules.pending_seats(state)
    assert pending, "someone always has to act"
    seat = rng.choice(pending)
    if adapter is CHESS:
        left = CHESS.clock_left(state, seat)  # type: ignore[misc]
        if left is not None and rng.random() < 0.01:  # the flag falls, whoever holds the seat
            return CHESS.stamp(CHESS.timeout_action(seat), left / 1000)  # type: ignore[misc]
        if kinds[seat] != "bot":
            keeps, leaves = kinds[seat] == "keeper", kinds[seat] == "leaves"
            return _chess_person(state, seat, rng, keeps, leaves)
    elif rng.random() < 0.03:  # the turn clock runs out, whoever holds the seat
        return adapter.timeout_action(seat)
    kind = kinds[seat]
    # Poker: the person a takeover plays for comes and goes, back for half of the bets.
    if kind == "takeover" and adapter is POKER and rng.random() < 0.5:
        kind = "person"
    if kind in ("person", "keeper"):
        return _person(adapter, state, seat, rng, keeps=kind == "keeper")
    style = adapter.bot_style(room, seat) if kind == "bot" else adapter.takeover_style
    bot_rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
    view = rules.view(state, seat)
    if kind == "takeover" and adapter.takeover_view is not None:
        view = adapter.takeover_view(view)  # poker: the takeover never plays the person's cards
    payload = adapter.bot_decide(view, style, bot_rng)
    if payload is None:
        # A pending poker bot always answers (a silent one would freeze the room until its clock);
        # a 21 bot with nothing to say waits for its clock.
        assert adapter is not POKER, f"a pending poker {kind} gave no answer"
        return adapter.timeout_action(seat)
    action = rules.parse_action(seat, payload)
    return adapter.stamp(action, rng.uniform(0, 2)) if adapter.stamp else action


OVER = {"blackjack": BlackjackPhase.OVER, "poker": PokerPhase.OVER, "chess": ChessPhase.OVER}
CARDS = {
    "blackjack": BLACKJACK_CARDS,
    "poker": (*POKER_CARDS, *WAVE1_POKER_CARDS),
    "chess": CHESS_DECK,
}


def play_room(
    adapter: GameAdapter,
    room: Any,
    seed: bytes,
    rng: random.Random,
    active: set[str] | None = None,
    kinds: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Plays a room to its end and returns its log; ``active`` gathers the chaos cards played on
    the way, and ``kinds`` says how each seat is played (else drawn)."""
    rules = adapter.rules
    over = OVER[adapter.game_id]
    cards = [c.id for c in CARDS[adapter.game_id]]
    # The room's carried chaos hands, from an earlier match: half the seats start full, so a
    # draft won there brings a 4th card and its discard.
    sizes = (0, 1, 2, 3, 3, 3)
    hands = tuple(tuple(rng.choices(cards, k=rng.choice(sizes))) for _ in range(room.seats))
    kinds = kinds or [
        rng.choice(CHESS_SEAT_KINDS if adapter is CHESS else SEAT_KINDS) for _ in range(room.seats)
    ]
    # A bot sits as a bot; everyone else is a person, even one a bot later plays for.
    seats = MatchSeats(
        kinds=tuple("bot" if kind == "bot" else "user" for kind in kinds),
        hands=hands,
        white=rng.choice((None, 0, 1)) if adapter is CHESS else None,  # a rematch picks white
    )
    state = rules.setup(adapter.build_config(room, seats), seed)
    if adapter is POKER:  # a poker match starts with empty hands: nothing carries from the room
        assert all(not p.chaos_hand for p in state.players)
    if adapter is CHESS:  # both sides are dealt the same, the AI too (wave 1 spec §12.1)
        first = 0 if room.events_mode == "off" else HAND_START
        assert [len(hand) for hand in state.hands] == [first, first]
    log: list[dict[str, Any]] = []
    for step in range(MAX_ACTIONS):
        if state.phase is over:
            break
        action = _next(adapter, room, state, kinds, seed, step, rng)
        before = state
        try:
            transition = rules.apply(state, action)
        except EngineError as exc:
            raise AssertionError(f"{kinds[action.seat]} sent a refused {action}: {exc}") from exc
        state = transition.state
        if adapter is POKER:
            _check_poker(before, state, room.seats)
            if active is not None:
                active.update(p.card_id for p in state.plays)
        elif adapter is CHESS:
            _check_chess(state)
            if active is not None:
                active.update(p.card_id for p in state.plays if p.seat is not None)
        else:
            check_transition(before, transition)
            check_views(state)
            if active is not None:
                active.update(base_id(p.card_id) for p in state.plays)
        # 21: at most 3 chaos cards, a 4th only while its owner picks which old one to discard.
        # Chess holds HAND_MOST, or none with the chaos off; poker holds HAND_CAP.
        if adapter is CHESS:
            most = 0 if room.events_mode == "off" else HAND_MOST
            assert all(len(hand) <= most for hand in state.hands)
        elif adapter is POKER:
            assert all(len(p.chaos_hand) <= HAND_CAP for p in state.players)
        else:
            assert all(len(p.chaos_hand) <= 3 + p.pending_discard for p in state.seats)
        stored = adapter.action_to_json(action)
        assert adapter.action_from_json(json.loads(json.dumps(stored))) == action
        log.append(stored)
    else:
        raise AssertionError(f"no end after {MAX_ACTIONS} actions with {kinds}")
    outcome = rules.outcome(state)
    assert outcome is not None and outcome.winners
    # The event store's log rebuilds the match exactly (recovery after a restart).
    again = rules.setup(adapter.build_config(room, seats), seed)
    for stored in log:
        again = rules.apply(again, adapter.action_from_json(stored)).state
    assert again == state
    return log


def _name(room: BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig) -> str:
    """A test id like ``6seats-draft-r20``, ``6seats-random-2000chips-nolimit-turbo`` or
    ``chess-random-5+3-strong``."""
    if isinstance(room, ChessRoomConfig):
        return f"chess-{room.events_mode}-{room.clock}-{room.ai_level}"
    head = f"{room.seats}seats-{room.events_mode}"
    if isinstance(room, BlackjackRoomConfig):
        return f"{head}-r{room.total_rounds}"
    limit = f"{room.hand_limit}hands" if room.hand_limit else "nolimit"
    return f"{head}-{room.starting_chips}chips-{limit}-{room.blind_speed}"


def _seed(*parts: object) -> bytes:
    """A different match seed for every setting."""
    return hashlib.sha256(repr(parts).encode()).digest()[:16]


@pytest.mark.parametrize("room", list(blackjack_rooms()), ids=_name)
def test_every_21_room_plays_to_the_end(room: BlackjackRoomConfig) -> None:
    play_room(BLACKJACK, room, _seed("21", room), random.Random(repr(room)))


@pytest.mark.parametrize("room", list(blackjack_rooms()), ids=_name)
def test_every_21_room_deals_its_first_chaos_card_in_round_2(room: BlackjackRoomConfig) -> None:
    """Everyone still playing gets one, unless the room has chaos off; none comes in round 1."""
    rules = BLACKJACK.rules
    seats = MatchSeats(kinds=("user",) * room.seats, hands=((),) * room.seats)
    state = rules.setup(BLACKJACK.build_config(room, seats), _seed("21-deal", room))
    assert all(not s.chaos_hand for s in state.seats)
    while state.round_no == 1:
        state = rules.apply(state, BLACKJACK.timeout_action(rules.pending_seats(state)[0])).state
    dealt = {len(s.chaos_hand) for s in state.seats if not s.eliminated}
    assert dealt == ({0} if room.events_mode == "off" else {1})


def _chosen_name(room: BlackjackRoomConfig) -> str:
    """``6seats-gala_round`` or ``2seats-all-ten``."""
    which = "all-ten" if len(room.chosen_events) > 1 else room.chosen_events[0].split(".")[1]
    return f"{room.seats}seats-{which}"


@pytest.mark.parametrize("room", list(chosen_21_rooms()), ids=_chosen_name)
def test_every_21_card_is_played_in_the_rooms(room: BlackjackRoomConfig) -> None:
    """Each card, chosen in a room, is dealt and played, and the match ends with the bots and the
    people answering it: a few fixed seeds, until every chosen card was played, each match played
    to its end."""
    active: set[str] = set()
    for k in range(30):
        play_room(
            BLACKJACK, room, _seed("21-chosen", room, k), random.Random(f"{room!r}{k}"), active
        )
        if set(room.chosen_events) <= active:
            break
    assert set(room.chosen_events) <= active, set(room.chosen_events) - active


def test_people_in_21_rooms_bet_over_500() -> None:
    """The bet has no ceiling but the stack (rules_version 7): the rooms above do bet over 500."""
    rooms = list(blackjack_rooms())[:6]
    logs = [play_room(BLACKJACK, r, _seed("21", r), random.Random(repr(r))) for r in rooms]
    bets = [a["amount"] for log in logs for a in log if a["kind"] == "bet"]
    assert max(bets) > 500


@pytest.mark.rooms  # 180 settings, about 3 min on one core: `pytest -m rooms -n auto`
@pytest.mark.parametrize("room", list(poker_rooms()), ids=_name)
def test_every_poker_room_plays_to_the_end(room: PokerRoomConfig) -> None:
    play_room(POKER, room, _seed("poker", room), random.Random(repr(room)))


WAVE1_POKER = frozenset(c.id for c in WAVE1_POKER_CARDS)


def test_every_wave1_poker_card_is_dealt_and_played_in_the_rooms() -> None:
    """The first wave's six poker cards are in every room with chaos on (rules_version 9): dealt
    by rarity, played by the people and the bots, each match to its end. The legendary Degrau
    comes one deal in 43 and is played in about one full table in eight: fixed seeds, until all six
    were played (the 11th match today; every seat count plays them under the ``rooms`` marker)."""
    room = PokerRoomConfig(seats=6, starting_chips=1000, hand_limit=30, events_mode="random")
    played: set[str] = set()
    for k in range(30):
        play_room(POKER, room, _seed("poker-wave1", room, k), random.Random(f"{room!r}{k}"), played)
        if WAVE1_POKER.issubset(played):
            break
    assert WAVE1_POKER.issubset(played), WAVE1_POKER - played


@pytest.fixture
def quick_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chess_bot, "LEVELS", TINY_LEVELS)
    monkeypatch.setattr(chess_cards, "CARD_BUDGET", TINY_CARDS)


@pytest.mark.rooms  # 24 settings, each against the AI and between two people
@pytest.mark.usefixtures("quick_ai")
@pytest.mark.parametrize("other", ["bot", "person"])
@pytest.mark.parametrize("room", list(chess_rooms()), ids=_name)
def test_every_chess_room_plays_to_the_end(room: ChessRoomConfig, other: str) -> None:
    kinds = random.Random(repr(room)).choice([["person", other], [other, "person"]])
    play_room(CHESS, room, _seed("chess", room), random.Random(repr(room)), kinds=kinds)


def test_every_chess_card_is_dealt_and_played_in_the_rooms() -> None:
    """The ten are in every room with chaos on (rules_version 11), and each match with them
    replays from its log: fixed seeds, until all ten were played."""
    room = ChessRoomConfig(clock="none", events_mode="random")
    ten, played = {card.id for card in CHESS_DECK}, set[str]()
    for k in range(30):
        rng = random.Random(f"{room!r}{k}")
        play_room(CHESS, room, _seed("chess-cards", k), rng, played, ["person", "person"])
        if ten <= played:
            break
    assert ten <= played, ten - played


@settings(max_examples=40, deadline=None)
@given(
    game=st.sampled_from(["21", "poker"]),
    index=st.integers(0, 10_000),
    seed=st.binary(min_size=16, max_size=16),
    choices=st.integers(0, 2**32),
)
def test_any_room_with_any_seed_plays_to_the_end(
    game: str, index: int, seed: bytes, choices: int
) -> None:
    rooms = list(blackjack_rooms() if game == "21" else poker_rooms())
    adapter = BLACKJACK if game == "21" else POKER
    play_room(adapter, rooms[index % len(rooms)], seed, random.Random(choices))


@pytest.mark.rooms
@settings(max_examples=20, deadline=None)
@given(
    index=st.integers(0, 10_000),
    seed=st.binary(min_size=16, max_size=16),
    choices=st.integers(0, 2**32),
)
def test_any_chess_room_with_any_seed_plays_to_the_end(
    index: int, seed: bytes, choices: int
) -> None:
    rooms = list(chess_rooms())
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(chess_bot, "LEVELS", TINY_LEVELS)
        patch.setattr(chess_cards, "CARD_BUDGET", TINY_CARDS)
        play_room(CHESS, rooms[index % len(rooms)], seed, random.Random(choices))
