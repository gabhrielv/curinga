"""The 21's chaos cards on their owner's own turn (wave 1 spec §11.2).

Each seat is dealt cards during the match and plays them on its own turn: they act at once, spend
no turn and are never announced. The collective ones (``COLLECTIVE``) stay in the state's
``active`` events while they last and bend the table's rules through their hooks; the others mark
only their owner's hand or seat.
"""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any

from app.engine import house
from app.engine.blackjack.cards import hand_total
from app.engine.blackjack.events import (
    BLACKJACK_CARDS,
    BUST_INSURANCE,
    COLLECTIVE,
    CURSE_WINDOW,
    CURSED_CARD,
    DRUNK_DEALER,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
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
from app.engine.events.hand import HAND_LIMIT, remove_at

if TYPE_CHECKING:
    from app.engine.blackjack.rules import BlackjackRules

FIRST_ROUND = 2  # the round that deals the first chaos card
EVERY = 3  # and how many rounds after it the next one comes
HAND_CAP = 2  # a seat holding this many is dealt none

LIMITS = (19, 25)
LIMITS_UPGRADED = tuple(range(19, 26))
DRUNK_STANDS = (18, 15)  # "pede até 18", "para no 15"

FOR_A_HAND = frozenset({GALA_ROUND, FIVE_CARD_RULE, JOKER_CARD})  # they ask which of my hands

Needs = dict[str, list[int]]


# --------------------------------------------------------------------------------- the round
def start_round(
    rules: BlackjackRules, state: BlackjackState, round_no: int
) -> tuple[BlackjackState, list[Fact]]:
    """Before the bets of ``round_no``: the collective cards count down, then the deal."""
    facts: list[Fact] = []
    active: list[ActiveEvent] = []
    for event in state.active:
        if event.remaining > 1:
            active.append(replace(event, remaining=event.remaining - 1))
            continue
        facts.append(Fact("event_expired", {"card_id": event.card_id}))
        if event.card_id == CURSED_CARD:
            state = replace(state, curse_index=None)
    state = replace(state, active=tuple(active), plays=())
    state, dealt = _deal_cards(rules, state, round_no)
    return state, facts + dealt


def _deal_cards(
    rules: BlackjackRules, state: BlackjackState, round_no: int
) -> tuple[BlackjackState, list[Fact]]:
    """One card by rarity weight to each seat still in the match, from the room's cards and the
    ``draft`` stream. A seat already holding ``HAND_CAP`` gets nothing and spends no draw. In a
    duel the player's cards come from the house alone, and only a boss is dealt more."""
    if round_no < FIRST_ROUND or (round_no - FIRST_ROUND) % EVERY:
        return state, []
    duel = state.config.duel
    if duel is not None and not duel.foe_deals:
        return state, []
    cap = HAND_CAP if duel is None else HAND_LIMIT
    room = rules.room_cards(state.config)
    cards = [c.id for c in BLACKJACK_CARDS if c.id in room]
    if not cards:
        return state, []
    weights = [RARITY_WEIGHT[rules.catalog.get(card_id).rarity] for card_id in cards]
    draft = Rng.from_state(state.draft_rng)
    seats = list(state.seats)
    facts: list[Fact] = []
    for i, seat in enumerate(seats):
        if rules.owes(state, seat.seat):
            continue
        if not seat.eliminated and len(seat.chaos_hand) < cap:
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
    hand = _in_play(state, seat)
    if hand.bust_pending or card == BUST_INSURANCE:  # the insurance is for a bust, and only it
        return hand.bust_pending and card == BUST_INSURANCE
    if card in COLLECTIVE:
        return all(event.card_id != card for event in state.active)
    if card in FOR_A_HAND:
        return bool(_hands_for(state, seat, card))
    if card == WHITE_FLAG:
        return rules.can_surrender(state, seat, late=is_upgraded(card_id))
    if card == FREE_SPLIT:
        return rules.can_free_split(state, seat)
    return card == FACE_UP


def can_save(rules: BlackjackRules, state: BlackjackState, seat: SeatId) -> bool:
    """The seat's hand in play just went over: does it hold a way back?"""
    return _in_play(state, seat).insured > 0 or bool(playable(rules, state, seat))


def _hands_for(state: BlackjackState, seat: SeatId, card: str) -> list[int]:
    """Which of my hands the card may go to: the gala any live one, even stood; the joker one that
    still draws; the five one that still has its fifth card to come."""
    out = []
    for i, hand in enumerate(state.seats[seat].hands):
        if hand.busted or hand.surrendered or (card != GALA_ROUND and hand.stood):
            continue
        if card == FIVE_CARD_RULE and len(hand.cards) >= 5:
            continue
        out.append(i)
    return out


def _in_play(state: BlackjackState, seat: SeatId) -> PlayerHand:
    assert state.turn is not None
    return state.seats[seat].hands[state.turn[1]]


def needs(rules: BlackjackRules, state: BlackjackState, seat: SeatId, index: int) -> Needs:
    """What the card asks for when played now: ``choice`` (a Limite's number, the drunk dealer's
    stand), ``hand`` (when more than one of mine can take it) or nothing."""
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
    if card in FOR_A_HAND:
        hands = _hands_for(state, seat, card)
        return {"hand": hands} if len(hands) > 1 else {}
    return {}


# ------------------------------------------------------------------------------------ playing
def play(
    rules: BlackjackRules, state: BlackjackState, action: Action
) -> tuple[BlackjackState, list[Fact]]:
    """Play the card at ``action.index``: it acts at once and the turn stays its owner's."""
    seat = action.seat
    if action.index not in playable(rules, state, seat):
        raise EngineError("CARD_NOT_PLAYABLE", "that card cannot be played now")
    me = state.seats[seat]
    card_id, rest = remove_at(me.chaos_hand, action.index)
    card, plus = base_id(card_id), is_upgraded(card_id)
    target = _target_hand(rules, state, action, card)
    if state.house is not None and rules.owes(state, seat):
        account, back = house.played(state.house, card_id)
        state = replace(state, house=account)
        rest = me.chaos_hand if back else rest
    state = rules.set_seat(state, replace(me, chaos_hand=rest))
    params: dict[str, Any] = {}
    if card == MOVING_TARGET:
        params = {"target": action.choice}
    elif card == DRUNK_DEALER:
        variant = "hit_to_18" if action.choice == 18 else "stand_on_15"
        params = {"variant": variant, "threshold": action.choice}
    made = ChaosPlay(card, seat, params, hand=target, upgraded=plus)
    fact = {"seat": seat, "card_id": card, "hand": target, "upgraded": plus, **params}
    state = replace(state, plays=(*state.plays, made))
    state, facts = _resolve(rules, state, made)
    return state, [Fact("card_played", fact), *facts]


def _target_hand(
    rules: BlackjackRules, state: BlackjackState, action: Action, card: str
) -> int | None:
    """Check the player's answers against what the card asks, and name the hand it is for: the
    chosen one, the only one that can take it, or the one in play (flag, split, insurance)."""
    asked = needs(rules, state, action.seat, action.index)
    offered = asked.get("choice")
    if (action.choice not in offered) if offered is not None else action.choice != 0:
        raise EngineError("ILLEGAL_ACTION", "that card does not offer that choice")
    if card in FOR_A_HAND:
        hands = _hands_for(state, action.seat, card)
        if action.hand == -1 and len(hands) == 1:
            return hands[0]
        if action.hand not in hands:
            raise EngineError("ILLEGAL_ACTION", "choose one of your hands that can take the card")
        return action.hand
    if action.hand != -1:
        raise EngineError("ILLEGAL_ACTION", "that card is not for one hand")
    if card in COLLECTIVE or card == FACE_UP:
        return None
    assert state.turn is not None
    return state.turn[1]


def _resolve(
    rules: BlackjackRules, state: BlackjackState, made: ChaosPlay
) -> tuple[BlackjackState, list[Fact]]:
    card, seat, plus = made.card_id, made.seat, made.upgraded
    if card in COLLECTIVE:
        state = _collective(rules, state, made)
        if card != MOVING_TARGET:
            return state, []
        state, busted = _recount(rules, state)
        state, more = rules.advance(state)
        return state, busted + more
    me = state.seats[seat]
    if card == FACE_UP:
        seen = state.shoe_pos if plus else None
        return rules.set_seat(state, replace(me, sees_hole=True, next_seen=seen)), []
    if card == FREE_SPLIT:
        state = rules.set_seat(state, replace(me, free_split=True, split_aces_play=plus))
        return rules.split_hand(state, seat)
    assert made.hand is not None
    hand = me.hands[made.hand]
    if card == BUST_INSURANCE:
        state = rules.set_hand(state, seat, made.hand, replace(hand, insured=1 if plus else 0))
        return rules.drop_last_card(state, seat)
    if card == WHITE_FLAG:
        state = rules.set_hand(state, seat, made.hand, replace(hand, surrendered=True, stood=True))
        state, rest = rules.advance(state)
        return state, [Fact("hand_surrendered", {"seat": seat}), *rest]
    if card == GALA_ROUND:
        hand = replace(hand, gala=3 if plus else 2)
    elif card == FIVE_CARD_RULE:
        hand = replace(hand, five_pays=2 if plus else 1)
    else:  # Curinga
        hand = replace(hand, jokers_due=2 if plus else 1)
    return rules.set_hand(state, seat, made.hand, hand), []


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
    state = replace(state, active=(*state.active, event))
    if made.card_id == CURSED_CARD:
        at = state.shoe_pos + secret["offset"]  # counted from the next card dealt
        if at < len(state.shoe):  # with fewer cards left the curse misses
            state = replace(state, curse_index=at)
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


def next_card(state: BlackjackState, seat: SeatId) -> str | None:
    """Carta virada+: the shoe card the seat was shown, while it is still the next one."""
    seen = state.seats[seat].next_seen
    return state.shoe[seen] if seen == state.shoe_pos and seen < len(state.shoe) else None


def render(play_: ChaosPlay) -> dict[str, Any]:
    """A play as every seat sees it."""
    return {
        "id": play_.card_id,
        "owner": play_.seat,
        "hand": play_.hand,
        "params": dict(play_.params),
        "upgraded": play_.upgraded,
    }
