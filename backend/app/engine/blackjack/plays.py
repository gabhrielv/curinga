"""The 21's chaos cards on their owner's own turn (wave 1 spec §11.2, rules version 10).

Each seat is dealt cards during the match and plays them on its own turn: they act at once, spend
no turn and are never announced. The collective ones (``COLLECTIVE``) stay in the scheduler's
``active`` events while they last and bend the table's rules through their hooks; the others mark
only their owner's hand or seat. ``rules.py`` calls in here only under ``own_turn``.
"""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any

from app.engine.blackjack.cards import hand_total
from app.engine.blackjack.events import (
    COLLECTIVE,
    CURSE_WINDOW,
    CURSED_CARD,
    DRUNK_DEALER,
    MOVING_TARGET,
    OWN_TURN_CARDS,
    drunk_params,
    mark_curse,
    target_params,
)
from app.engine.blackjack.state import (
    Action,
    BlackjackState,
    ChaosPlay,
    EventsMode,
    Phase,
    PlayerHand,
)
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, SeatId
from app.engine.events.catalog import RARITY_WEIGHT, ActiveEvent, base_id, is_upgraded
from app.engine.events.hand import remove_at

if TYPE_CHECKING:
    from app.engine.blackjack.rules import BlackjackRules

FIRST_ROUND = 2  # the round that deals the first chaos card
EVERY = 3  # and how many rounds after it the next one comes
HAND_CAP = 2  # a seat holding this many is dealt none

LIMITS = (19, 25)
LIMITS_UPGRADED = tuple(range(19, 26))
DRUNK_STANDS = (18, 15)  # "pede até 18", "para no 15"

Needs = dict[str, list[int]]


# --------------------------------------------------------------------------------- the round
def start_round(
    rules: BlackjackRules, state: BlackjackState, round_no: int
) -> tuple[BlackjackState, list[Fact]]:
    """Before the bets of ``round_no``: the collective cards count down, then the deal."""
    facts: list[Fact] = []
    active: list[ActiveEvent] = []
    for event in state.scheduler.active:
        if event.remaining > 1:
            active.append(replace(event, remaining=event.remaining - 1))
            continue
        facts.append(Fact("event_expired", {"card_id": event.card_id}))
        if event.card_id == CURSED_CARD:
            state = replace(state, curse_index=None)
    state = replace(state, scheduler=replace(state.scheduler, active=tuple(active)), plays=())
    state, dealt = _deal_cards(rules, state, round_no)
    return state, facts + dealt


def _deal_cards(
    rules: BlackjackRules, state: BlackjackState, round_no: int
) -> tuple[BlackjackState, list[Fact]]:
    """One card by rarity weight to each seat still in the match, from the room's cards and the
    ``draft`` stream. A seat already holding ``HAND_CAP`` gets nothing and spends no draw."""
    if round_no < FIRST_ROUND or (round_no - FIRST_ROUND) % EVERY:
        return state, []
    room = rules.room_cards(state.config)
    cards = [c.id for c in OWN_TURN_CARDS if c.id in room]
    if not cards:
        return state, []
    weights = [RARITY_WEIGHT[rules.catalog.get(card_id).rarity] for card_id in cards]
    draft = Rng.from_state(state.draft_rng)
    seats = list(state.seats)
    facts: list[Fact] = []
    for i, seat in enumerate(seats):
        if not seat.eliminated and len(seat.chaos_hand) < HAND_CAP:
            card_id = cards[draft.weighted_index(weights)]
            seats[i] = replace(seat, chaos_hand=(*seat.chaos_hand, card_id))
            facts.append(Fact("chaos_card_dealt", {"seat": seat.seat}))  # never which one
    return replace(state, seats=tuple(seats), draft_rng=draft.snapshot()), facts


# ------------------------------------------------------------------------- what can be played
def playable(rules: BlackjackRules, state: BlackjackState, seat: SeatId) -> tuple[int, ...]:
    """Indexes of the seat's cards it may play now: only on its own turn, in any round, with
    chaos on."""
    if (
        state.phase is not Phase.PLAYING
        or state.turn is None
        or state.turn[0] != seat
        or state.config.events_mode is EventsMode.OFF
    ):
        return ()
    hand = state.seats[seat].chaos_hand
    return tuple(i for i, card_id in enumerate(hand) if _allowed(rules, state, seat, card_id))


def _allowed(rules: BlackjackRules, state: BlackjackState, seat: SeatId, card_id: str) -> bool:
    """Never two of a type from one seat in a round, nor a collective card while one of its type
    holds for the table."""
    if not rules.catalog.has(card_id):
        return False
    card = base_id(card_id)
    if any(p.card_id == card and p.seat == seat for p in state.plays):
        return False
    if _in_play(state, seat).bust_pending:
        return False
    if card in COLLECTIVE:
        return all(event.card_id != card for event in state.scheduler.active)
    return False


def _in_play(state: BlackjackState, seat: SeatId) -> PlayerHand:
    assert state.turn is not None
    return state.seats[seat].hands[state.turn[1]]


def needs(rules: BlackjackRules, state: BlackjackState, seat: SeatId, index: int) -> Needs:
    """What the card asks for when played now: ``choice`` (a Limite's number, the drunk dealer's
    stand) or nothing."""
    if index not in playable(rules, state, seat):
        return {}
    card_id = state.seats[seat].chaos_hand[index]
    card = base_id(card_id)
    if card == MOVING_TARGET:
        # a limit my hand in play survives, counted with it (Ace + 9 counts 10 under 19)
        cards = _in_play(state, seat).cards
        limits = LIMITS_UPGRADED if is_upgraded(card_id) else LIMITS
        return {"choice": [n for n in limits if hand_total(cards, n)[0] <= n]}
    if card == DRUNK_DEALER:
        return {"choice": list(DRUNK_STANDS)}
    return {}


# ------------------------------------------------------------------------------------ playing
def play(
    rules: BlackjackRules, state: BlackjackState, action: Action
) -> tuple[BlackjackState, list[Fact]]:
    """Play the card at ``action.index``: it acts at once and the turn stays its owner's."""
    seat = action.seat
    if action.index not in playable(rules, state, seat):
        raise EngineError("CARD_NOT_PLAYABLE", "that card cannot be played now")
    _check_answers(needs(rules, state, seat, action.index), action)
    me = state.seats[seat]
    card_id, rest = remove_at(me.chaos_hand, action.index)
    card, plus = base_id(card_id), is_upgraded(card_id)
    state = rules.set_seat(state, replace(me, chaos_hand=rest))
    params: dict[str, Any] = {}
    if card == MOVING_TARGET:
        params = dict(target_params(action.choice))
    elif card == DRUNK_DEALER:
        params = dict(drunk_params(action.choice))
    made = ChaosPlay(card, seat, params, upgraded=plus)
    facts = [Fact("card_played", {"seat": seat, "card_id": card, "upgraded": plus, **params})]
    state = replace(state, plays=(*state.plays, made))
    state = _collective(rules, state, made)
    if card == MOVING_TARGET:
        state, busted = _recount(rules, state)
        facts += busted
        state, more = rules.advance(state)
        facts += more
    return state, facts


def _check_answers(asked: Needs, action: Action) -> None:
    offered = asked.get("choice")
    if (action.choice not in offered) if offered is not None else action.choice != 0:
        raise EngineError("ILLEGAL_ACTION", "that card does not offer that choice")
    if action.hand != -1:
        raise EngineError("ILLEGAL_ACTION", "that card is not for one hand")


def _collective(rules: BlackjackRules, state: BlackjackState, made: ChaosPlay) -> BlackjackState:
    """The card enters the table's active events now, this round its first."""
    secret: dict[str, Any] = {}
    if made.card_id == CURSED_CARD:
        live = Rng.from_state(state.secret_rng)
        secret = {"offset": live.randbelow(CURSE_WINDOW)}
        state = replace(state, secret_rng=live.snapshot())
    event = ActiveEvent(
        card_id=made.card_id,
        params=made.params,
        owner=made.seat,
        remaining=rules.catalog.get(made.card_id).duration_for(made.upgraded),
        secret=secret,
        upgraded=made.upgraded,
    )
    active = (*state.scheduler.active, event)
    state = replace(state, scheduler=replace(state.scheduler, active=active))
    if made.card_id == CURSED_CARD:
        marked: BlackjackState = mark_curse(state, event)
        return marked
    return state


def _recount(rules: BlackjackRules, state: BlackjackState) -> tuple[BlackjackState, list[Fact]]:
    """The table's limit just changed: every hand still in the round counts by it at once. One
    over it busts, also a stood one, one still to play and a made blackjack that no longer fits;
    one still to play that reaches it stands."""
    target = rules.target(state)
    facts: list[Fact] = []
    for seat in state.seats:
        for index, hand in enumerate(seat.hands):
            if hand.busted or hand.surrendered:
                continue
            total, _ = hand_total(hand.cards, target)
            if total > target:
                hand = replace(hand, busted=True, stood=True)
                facts.append(Fact("player_busted", {"seat": seat.seat}))
            elif total == target:
                hand = replace(hand, stood=True)
            state = rules.set_hand(state, seat.seat, index, hand)
    return state, facts


def render(play_: ChaosPlay) -> dict[str, Any]:
    """A play as every seat sees it."""
    return {
        "id": play_.card_id,
        "owner": play_.seat,
        "hand": play_.hand,
        "params": dict(play_.params),
        "upgraded": play_.upgraded,
    }
