"""21 (blackjack) rules as pure functions over ``BlackjackState``."""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine.blackjack import plays
from app.engine.blackjack.cards import JOKER, hand_total, joker_values, new_shoe, points
from app.engine.blackjack.events import CURSED_CARD
from app.engine.blackjack.state import (
    Action,
    BlackjackConfig,
    BlackjackState,
    EventsMode,
    HandOutcome,
    Phase,
    PlayerHand,
    RoundResult,
    Seat,
    SeatOutcome,
)
from app.engine.catalog import CATALOG
from app.engine.core.context import RuleContext
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.catalog import Catalog
from app.engine.events.draft import DraftState, plan_turn, reveal
from app.engine.events.hand import HAND_LIMIT, award, discard_old
from app.engine.events.scheduler import SchedulerState

GAME = "blackjack"
BASE_TARGET = 21
MAX_HANDS = 4  # Divisão livre: a seat splits again up to this many hands
_CLIENT_KINDS = frozenset(
    {
        "bet",
        "hit",
        "stand",
        "double",
        "split",
        "use_insurance",
        "accept_bust",
        "play_card",
        "discard_card",
    }
)


class BlackjackRules:
    game_id: ClassVar[str] = GAME

    def __init__(self, catalog: Catalog = CATALOG) -> None:
        self.catalog = catalog

    # ------------------------------------------------------------------ setup
    def setup(self, config: BlackjackConfig, seed: bytes) -> BlackjackState:
        deck = Rng.from_seed(seed, "deck")
        events = Rng.from_seed(seed, "events")
        draft = Rng.from_seed(seed, "draft")
        secret = Rng.from_seed(seed, "secret")
        shoe = tuple(deck.shuffled(new_shoe(config.decks)))
        hands = config.initial_hands or tuple(() for _ in range(config.seats))
        for hand in hands:
            if len(hand) > HAND_LIMIT:
                raise ValueError("a chaos hand holds at most 3 cards")
            for card_id in hand:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a 21 card")
        draft_state = (
            DraftState(turn=plan_turn(draft, config.total_rounds))
            if config.events_mode is EventsMode.DRAFT
            else DraftState()
        )
        self.room_cards(config)  # refuses a chosen card of another game
        state = BlackjackState(
            config=config,
            phase=Phase.BETTING,
            round_no=0,
            seats=tuple(
                Seat(seat=i, chips=config.starting_chips, chaos_hand=tuple(hands[i]))
                for i in range(config.seats)
            ),
            dealer=(),
            dealer_revealed=False,
            shoe=shoe,
            shoe_pos=0,
            turn=None,
            scheduler=SchedulerState(pool=()),
            draft=draft_state,
            deck_rng=deck.snapshot(),
            events_rng=events.snapshot(),
            draft_rng=draft.snapshot(),
            secret_rng=secret.snapshot(),
        )
        state, _ = self._start_round(state)
        return state

    def room_cards(self, config: BlackjackConfig) -> tuple[str, ...]:
        """The chaos cards this match may deal."""
        if config.events_mode is EventsMode.OFF:
            return ()
        if config.events_mode is EventsMode.CHOSEN:
            pool: list[str] = []
            for card_id in config.chosen_events:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a 21 card")
                if card_id not in pool:
                    pool.append(card_id)
            return tuple(pool)
        return tuple(card.id for card in self.catalog.for_game(GAME))

    # ------------------------------------------------------------ rule values
    def ctx(self, state: BlackjackState) -> RuleContext:
        return RuleContext(state.scheduler.active, self.catalog)

    def target(self, state: BlackjackState) -> int:
        return int(self.ctx(state).transform("blackjack.target", BASE_TARGET))

    def dealer_threshold(self, state: BlackjackState) -> int:
        return int(
            self.ctx(state).transform("blackjack.dealer_stand_threshold", self.target(state) - 4)
        )

    def abilities(self, state: BlackjackState, seat: SeatId) -> frozenset[str]:
        """What the seat's own Divisão livre of this round lets it do: "free_split" and, upgraded,
        "split_aces_play"."""
        me = state.seats[seat]
        own = {"free_split": me.free_split, "split_aces_play": me.split_aces_play}
        return frozenset(name for name, on in own.items() if on)

    def sees_hole(self, state: BlackjackState, seat: SeatId | None) -> bool:
        """Carta virada: the seat sees the dealer's hole card before the dealer turns it over."""
        return seat is not None and 0 <= seat < len(state.seats) and state.seats[seat].sees_hole

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _CLIENT_KINDS:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        amount = data.get("amount", 0)
        index = data.get("index", 0)
        choice = data.get("choice", 0)
        hand = data.get("hand", -1)
        for value in (amount, index, choice, hand):
            if isinstance(value, bool) or not isinstance(value, int):
                raise EngineError(
                    "ILLEGAL_ACTION", "amount, index, choice and hand must be integers"
                )
        return Action(kind, seat, amount=amount, index=index, choice=choice, hand=hand)  # type: ignore[arg-type]

    def legal_actions(self, state: BlackjackState, seat: SeatId) -> tuple[str, ...]:
        if not 0 <= seat < len(state.seats):
            return ()
        me = state.seats[seat]
        if state.phase is Phase.BETTING:
            if me.eliminated:
                return ()
            return ("bet",) if me.bet is None else ()
        if state.phase is Phase.DISCARDING:
            return ("discard_card",) if me.pending_discard else ()
        if state.phase is Phase.PLAYING and state.turn is not None and state.turn[0] == seat:
            hand = me.hands[state.turn[1]]
            if hand.bust_pending:
                return self._bust_actions(state, seat, hand)
            kinds = ["hit", "stand"]
            free = self._free_chips(me)
            abilities = self.abilities(state, seat)
            if len(hand.cards) == 2 and not hand.drew and free >= hand.bet:
                kinds.append("double")
                if self._can_split(me, hand, abilities):
                    kinds.append("split")
            if self.playable_indices(state, seat):
                kinds.append("play_card")
            return tuple(kinds)
        return ()

    def _bust_actions(
        self, state: BlackjackState, seat: SeatId, hand: PlayerHand
    ) -> tuple[str, ...]:
        kinds = ["play_card"] if self.playable_indices(state, seat) else []
        if hand.insured:
            kinds.append("use_insurance")
        return (*kinds, "accept_bust")

    def _can_split(self, me: Seat, hand: PlayerHand, abilities: frozenset[str]) -> bool:
        """A pair splits once; under Divisão livre any two cards split, up to 4 hands."""
        if "free_split" in abilities:
            return len(me.hands) < MAX_HANDS
        return len(me.hands) == 1 and hand.cards[0][0] == hand.cards[1][0]

    def can_surrender(self, state: BlackjackState, seat: SeatId, late: bool) -> bool:
        """Whether the hand in play may take the Bandeira branca: the seat's only one (never a
        split one), with its first two cards; ``late`` (its upgrade), also after drawing."""
        _, hand = self._current(state, seat)
        if len(state.seats[seat].hands) != 1 or hand.from_split or hand.stood:
            return False
        return late or (len(hand.cards) == 2 and not hand.drew)

    def can_free_split(self, state: BlackjackState, seat: SeatId) -> bool:
        """Whether the hand in play may take the Divisão livre: its first two cards, whatever they
        are, the chips for a second bet and room for one more hand."""
        me = state.seats[seat]
        _, hand = self._current(state, seat)
        return (
            len(hand.cards) == 2
            and not hand.drew
            and len(me.hands) < MAX_HANDS
            and self._free_chips(me) >= hand.bet
        )

    def decision_key(self, state: BlackjackState, seat: SeatId) -> Hashable:
        return (state.phase, state.round_no, state.turn, state.seats[seat])

    def pending_seats(self, state: BlackjackState) -> tuple[SeatId, ...]:
        if state.phase is Phase.BETTING:
            return tuple(s.seat for s in state.seats if not s.eliminated and s.bet is None)
        if state.phase is Phase.PLAYING and state.turn is not None:
            return (state.turn[0],)
        if state.phase is Phase.DISCARDING:
            return tuple(s.seat for s in state.seats if s.pending_discard)
        return ()

    def playable_indices(self, state: BlackjackState, seat: SeatId) -> tuple[int, ...]:
        return plays.playable(self, state, seat)

    def apply(self, state: BlackjackState, action: Action) -> Transition[BlackjackState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if not 0 <= action.seat < len(state.seats):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        if action.kind == "timeout":
            action = self._timeout_action(state, action.seat)
        handler = {
            "bet": self._bet,
            "play_card": self._play_card,
            "hit": self._hit,
            "stand": self._stand,
            "double": self._double,
            "split": self._split,
            "use_insurance": self._use_insurance,
            "accept_bust": self._accept_bust,
            "discard_card": self._discard,
        }.get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        new_state, facts = handler(state, action)
        if new_state.phase is Phase.ROUND_END:
            new_state, more = self._start_round(new_state)
            facts = [*facts, *more]
        return Transition(new_state, tuple(facts))

    def _timeout_action(self, state: BlackjackState, seat: SeatId) -> Action:
        me = state.seats[seat]
        if state.phase is Phase.BETTING and not me.eliminated and me.bet is None:
            return Action("bet", seat, amount=min(state.config.min_bet, me.chips))
        if state.phase is Phase.PLAYING and state.turn is not None and state.turn[0] == seat:
            hand = me.hands[state.turn[1]]
            return Action("accept_bust" if hand.bust_pending else "stand", seat)
        if state.phase is Phase.DISCARDING and me.pending_discard:
            return Action("discard_card", seat, index=0)
        raise EngineError("NOT_YOUR_TURN", "nothing is pending for this seat")

    # ---------------------------------------------------------------- betting
    def _bet(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        me = state.seats[action.seat]
        if state.phase is not Phase.BETTING or me.eliminated or me.bet is not None:
            raise EngineError("NOT_YOUR_TURN", "you cannot bet now")
        high = me.chips
        if not state.config.min_bet <= action.amount <= high:
            raise EngineError(
                "ILLEGAL_ACTION", f"bet must be between {state.config.min_bet} and {high}"
            )
        state = self.set_seat(state, replace(me, bet=action.amount))
        facts = [Fact("bet_placed", {"seat": action.seat, "amount": action.amount})]
        if all(s.eliminated or s.bet is not None for s in state.seats):
            state, dealt = self._deal(state)
            facts += dealt
        return state, facts

    def _play_card(
        self, state: BlackjackState, action: Action
    ) -> tuple[BlackjackState, list[Fact]]:
        return plays.play(self, state, action)

    # --------------------------------------------------------------- dealing
    def _draw(self, state: BlackjackState) -> tuple[BlackjackState, str, int]:
        if state.shoe_pos >= len(state.shoe):
            live = Rng.from_state(state.deck_rng)
            state = replace(
                state,
                shoe=tuple(live.shuffled(new_shoe(state.config.decks))),
                shoe_pos=0,
                deck_rng=live.snapshot(),
                curse_index=None,
            )
        pos = state.shoe_pos
        return replace(state, shoe_pos=pos + 1), state.shoe[pos], pos

    def _give(
        self, state: BlackjackState, seat: SeatId, hand_index: int
    ) -> tuple[BlackjackState, list[Fact]]:
        due = state.seats[seat].hands[hand_index]
        if due.jokers_due:  # Curinga: a joker, from no shoe
            hand = replace(due, cards=(*due.cards, JOKER), jokers_due=due.jokers_due - 1)
            state = self.set_hand(state, seat, hand_index, hand)
            return state, [Fact("joker_dealt", {"seat": seat})]
        state, card, pos = self._draw(state)
        me = state.seats[seat]
        hand = me.hands[hand_index]
        facts: list[Fact] = []
        cursed_at = hand.cursed_at
        if state.curse_index == pos:
            cursed_at = len(hand.cards)
            state = replace(state, curse_index=None)
            facts.append(Fact("cursed_card_dealt", {"seat": seat}))
        hand = replace(hand, cards=(*hand.cards, card), cursed_at=cursed_at)
        return self.set_hand(state, seat, hand_index, hand), facts

    def _give_dealer(self, state: BlackjackState) -> tuple[BlackjackState, list[Fact]]:
        state, card, pos = self._draw(state)
        facts: list[Fact] = []
        if state.curse_index == pos:
            state = self._curse_on_dealer(replace(state, curse_index=None))
            facts.append(Fact("curse_fizzled", {}, public=False))  # may be the hole card
        return replace(state, dealer=(*state.dealer, card)), facts

    def _curse_on_dealer(self, state: BlackjackState) -> BlackjackState:
        """The dealer was dealt the cursed card. An upgraded curse pays its owner one more bet
        of the round when it settles (wave 1 spec §4.1, Carta amaldiçoada+)."""
        for event in state.scheduler.active:
            if event.card_id == CURSED_CARD and event.upgraded and event.owner is not None:
                owner = state.seats[event.owner]
                state = self.set_seat(state, replace(owner, curse_bonus=owner.bet or 0))
        return state

    def _deal(self, state: BlackjackState) -> tuple[BlackjackState, list[Fact]]:
        facts: list[Fact] = []
        seats = tuple(
            s if s.eliminated else replace(s, hands=(PlayerHand(cards=(), bet=s.bet or 0),))
            for s in state.seats
        )
        state = replace(state, seats=seats, dealer=(), dealer_revealed=False, phase=Phase.PLAYING)
        for _ in range(2):
            for s in state.seats:
                if s.eliminated:
                    continue
                state, more = self._give(state, s.seat, 0)
                facts += more
            state, more = self._give_dealer(state)
            facts += more
        target = self.target(state)
        for s in state.seats:
            if not s.eliminated:
                state, more = self._resolve_dealt(state, s.seat, 0, target)
                facts += more
        dealer_total, _ = hand_total(state.dealer, target)
        if dealer_total == target:
            facts.append(Fact("dealer_natural", {}))
            state, more = self._finish_round(state)
            return state, facts + more
        state, more = self.advance(state)
        return state, facts + more

    def _resolve_dealt(
        self, state: BlackjackState, seat: SeatId, index: int, target: int
    ) -> tuple[BlackjackState, list[Fact]]:
        """Stand a freshly dealt two-card hand that already busts or reaches the target (a split
        hand under a Limite móvel of 19: two ten-value cards bust before any decision)."""
        hand = state.seats[seat].hands[index]
        total, _ = hand_total(hand.cards, target)
        if total < target:
            return state, []
        state = self.set_hand(state, seat, index, replace(hand, stood=True, busted=total > target))
        if total > target:
            return state, [Fact("player_busted", {"seat": seat})]
        if self._is_natural(hand, target):
            return state, [Fact("player_natural", {"seat": seat})]
        return state, []

    # --------------------------------------------------------------- playing
    def _current(self, state: BlackjackState, seat: SeatId) -> tuple[int, PlayerHand]:
        if state.phase is not Phase.PLAYING or state.turn is None or state.turn[0] != seat:
            raise EngineError("NOT_YOUR_TURN", "it is not your turn")
        index = state.turn[1]
        return index, state.seats[seat].hands[index]

    def _after_card(
        self, state: BlackjackState, seat: SeatId, index: int
    ) -> tuple[BlackjackState, list[Fact]]:
        """Resolve bust / auto-stand after a card lands in a hand."""
        me = state.seats[seat]
        hand = me.hands[index]
        target = self.target(state)
        total, _ = hand_total(hand.cards, target)
        facts: list[Fact] = []
        if total > target:
            hand = replace(hand, bust_pending=True)
            if not plays.can_save(self, self.set_hand(state, seat, index, hand), seat):
                hand = replace(hand, bust_pending=False, stood=True, busted=True)
                facts.append(Fact("player_busted", {"seat": seat}))
        elif total == target or hand.doubled or self._five_cards(hand, target):
            hand = replace(hand, stood=True)
        return self.set_hand(state, seat, index, hand), facts

    def _five_cards(self, hand: PlayerHand, target: int) -> bool:
        """Regra dos cinco: the hand holds 5 cards at or under the target (it wins at once)."""
        return (
            hand.five_pays > 0
            and not hand.busted
            and len(hand.cards) == 5
            and hand_total(hand.cards, target)[0] <= target
        )

    def _hit(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        index, hand = self._current(state, action.seat)
        if hand.bust_pending:
            raise EngineError("ILLEGAL_ACTION", "decide on the bust insurance first")
        state = self.set_hand(state, action.seat, index, replace(hand, drew=True))
        state, facts = self._give(state, action.seat, index)
        state, more = self._after_card(state, action.seat, index)
        state, rest = self.advance(state)
        return state, facts + more + rest

    def _stand(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        index, hand = self._current(state, action.seat)
        if hand.bust_pending:
            raise EngineError("ILLEGAL_ACTION", "decide on the bust insurance first")
        state = self.set_hand(state, action.seat, index, replace(hand, stood=True))
        return self.advance(state)

    def _double(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        index, hand = self._current(state, action.seat)
        if "double" not in self.legal_actions(state, action.seat):
            raise EngineError("ILLEGAL_ACTION", "you cannot double now")
        state = self.set_hand(
            state, action.seat, index, replace(hand, bet=hand.bet * 2, doubled=True, drew=True)
        )
        state, facts = self._give(state, action.seat, index)
        state, more = self._after_card(state, action.seat, index)
        state, rest = self.advance(state)
        return state, facts + more + rest

    def _split(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        self._current(state, action.seat)
        if "split" not in self.legal_actions(state, action.seat):
            raise EngineError("ILLEGAL_ACTION", "you cannot split now")
        return self.split_hand(state, action.seat)

    def split_hand(self, state: BlackjackState, seat: SeatId) -> tuple[BlackjackState, list[Fact]]:
        """The current hand becomes two, in its place; each gets one more card. The caller has
        checked that it may split."""
        at, hand = self._current(state, seat)
        aces_stand = "split_aces_play" not in self.abilities(state, seat)
        me = state.seats[seat]
        # the cursed card stays marked in the hand it goes to, as that hand's first card
        first, second = (
            PlayerHand(
                cards=(hand.cards[i],),
                bet=hand.bet,
                from_split=True,
                split_aces=hand.cards[i][0] == "A",
                cursed_at=0 if hand.cursed_at == i else None,
            )
            for i in (0, 1)
        )
        first = replace(
            first,
            gala=hand.gala,
            five_pays=hand.five_pays,
            jokers_due=hand.jokers_due,
            insured=hand.insured,
        )
        hands = (*me.hands[:at], first, second, *me.hands[at + 1 :])
        state = self.set_seat(state, replace(me, hands=hands))
        facts: list[Fact] = [Fact("hand_split", {"seat": seat})]
        target = self.target(state)
        for i in (at, at + 1):
            state, more = self._give(state, seat, i)
            facts += more
            split_hand = state.seats[seat].hands[i]
            if aces_stand and split_hand.split_aces:  # a split ace gets exactly one card
                state = self.set_hand(state, seat, i, replace(split_hand, stood=True))
            state, more = self._resolve_dealt(state, seat, i, target)
            facts += more
        state, rest = self.advance(state)
        return state, facts + rest

    def _use_insurance(
        self, state: BlackjackState, action: Action
    ) -> tuple[BlackjackState, list[Fact]]:
        index, hand = self._current(state, action.seat)
        if not hand.bust_pending or not hand.insured:
            raise EngineError("ILLEGAL_ACTION", "no bust insurance to use here")
        state = self.set_hand(state, action.seat, index, replace(hand, insured=hand.insured - 1))
        return self.drop_last_card(state, action.seat)

    def drop_last_card(
        self, state: BlackjackState, seat: SeatId
    ) -> tuple[BlackjackState, list[Fact]]:
        """The bust insurance: the hand in play goes back to what it was before its last card."""
        index, hand = self._current(state, seat)
        removed = len(hand.cards) - 1
        cursed_at = None if hand.cursed_at == removed else hand.cursed_at
        hand = replace(
            hand, cards=hand.cards[:-1], cursed_at=cursed_at, bust_pending=False, stood=hand.doubled
        )
        state = self.set_hand(state, seat, index, hand)
        state, rest = self.advance(state)
        return state, [Fact("bust_insurance_used", {"seat": seat}), *rest]

    def _accept_bust(
        self, state: BlackjackState, action: Action
    ) -> tuple[BlackjackState, list[Fact]]:
        index, hand = self._current(state, action.seat)
        if not hand.bust_pending:
            raise EngineError("ILLEGAL_ACTION", "nothing to accept")
        state = self.set_hand(
            state,
            action.seat,
            index,
            replace(hand, bust_pending=False, stood=True, busted=True),
        )
        state, rest = self.advance(state)
        return state, [Fact("player_busted", {"seat": action.seat}), *rest]

    def advance(self, state: BlackjackState) -> tuple[BlackjackState, list[Fact]]:
        for s in state.seats:
            if s.eliminated:
                continue
            for i, hand in enumerate(s.hands):
                if not hand.stood:
                    return replace(state, turn=(s.seat, i)), []
        return self._finish_round(state)

    # ------------------------------------------------------------ settlement
    def _finish_round(self, state: BlackjackState) -> tuple[BlackjackState, list[Fact]]:
        target = self.target(state)
        threshold = self.dealer_threshold(state)
        state = replace(state, dealer_revealed=True, turn=None)
        facts: list[Fact] = []
        live_hands = [
            h
            for s in state.seats
            if not s.eliminated
            for h in s.hands
            if not self._is_bust(h, target) and not h.surrendered
        ]
        dealer_natural = (
            len(state.dealer) == 2
            and hand_total(state.dealer, target)[0] == target
            and self._naturals_count(target)
        )
        if live_hands and not dealer_natural:
            while hand_total(state.dealer, target)[0] < threshold:
                state, more = self._give_dealer(state)
                facts += more
        dealer_total, _ = hand_total(state.dealer, target)
        dealer_bust = dealer_total > target
        if dealer_bust:
            facts.append(Fact("dealer_busted", {}))

        deltas: list[int] = []
        seats: list[Seat] = []
        outcomes: list[SeatOutcome] = []
        for s in state.seats:
            if s.eliminated:
                deltas.append(0)
                seats.append(s)
                outcomes.append(SeatOutcome(s.seat, None, 0, ()))
                continue
            delta = 0
            hands: list[HandOutcome] = []
            for hand in s.hands:
                five = self._five_cards(hand, target)
                result = self._settle_hand(hand, target, dealer_total, dealer_bust, dealer_natural)
                if five:
                    result = hand.bet * hand.five_pays * hand.gala
                toll = hand.bet if hand.cursed else 0
                hand_delta = result - toll
                delta += hand_delta
                hands.append(
                    HandOutcome(
                        cards=hand.cards,
                        bet=hand.bet,
                        total=hand_total(hand.cards, target)[0],
                        outcome="five_card" if five else self._outcome(hand, result, target),
                        cursed=hand.cursed,
                        delta=hand_delta,
                        doubled=hand.doubled,
                        cursed_at=hand.cursed_at,
                        toll=toll,
                        jokers=tuple(joker_values(hand.cards, target)),
                        multiplier=hand.gala,
                    )
                )
                if result > 0:
                    facts.append(
                        Fact(
                            "hand_won", {"seat": s.seat, "natural": self._is_natural(hand, target)}
                        )
                    )
            delta += s.curse_bonus
            delta = max(delta, -s.chips)  # a cursed loss can cost more than the stack
            deltas.append(delta)
            seats.append(replace(s, chips=s.chips + delta, curse_bonus=0))
            outcomes.append(SeatOutcome(s.seat, s.bet, delta, tuple(hands), s.curse_bonus))
            facts.append(Fact("round_settled", {"seat": s.seat, "delta": delta}))
        state = replace(
            state,
            seats=tuple(seats),
            last_round=RoundResult(
                round_no=state.round_no,
                deltas=tuple(deltas),
                dealer_cards=state.dealer,
                dealer_total=dealer_total,
                dealer_busted=dealer_bust,
                dealer_natural=dealer_natural,
                seats=tuple(outcomes),
                dealer_peeked=self._peeks(state.dealer[0] if state.dealer else None),
                plays=state.plays,
                target=target,
                dealer_threshold=threshold,
            ),
            plays=(),
        )
        return self._end_round(state, facts)

    def _peeks(self, upcard: str | None) -> bool:
        """The upcard can make a natural with some hole card (at the deal, whose limit is always
        21). It gets the upcard alone, so it can never read the hole card."""
        if upcard is None:
            return False
        value = 11 if upcard[0] == "A" else points(upcard)
        return 2 <= BASE_TARGET - value <= 11

    def _is_bust(self, hand: PlayerHand, target: int) -> bool:
        return hand.busted or hand_total(hand.cards, target)[0] > target

    def _naturals_count(self, target: int) -> bool:
        """A blackjack is decided at the deal, with 21: a Limite móvel played later makes no new
        one and leaves none standing."""
        return target == BASE_TARGET

    def _is_natural(self, hand: PlayerHand, target: int) -> bool:
        return (
            len(hand.cards) == 2
            and self._naturals_count(target)
            and not hand.from_split
            and hand_total(hand.cards, target)[0] == target
        )

    def _outcome(self, hand: PlayerHand, result: int, target: int) -> str:
        if hand.surrendered:
            return "surrender"
        if self._is_bust(hand, target):
            return "bust"
        if result > 0:
            return "blackjack" if self._is_natural(hand, target) else "win"
        return "push" if result == 0 else "lose"

    def _settle_hand(
        self,
        hand: PlayerHand,
        target: int,
        dealer_total: int,
        dealer_bust: bool,
        dealer_natural: bool,
    ) -> int:
        """The hand's result; a win pays ``hand.gala`` times over (never a natural, which has no
        turn to play a gala on)."""
        total, _ = hand_total(hand.cards, target)
        natural = self._is_natural(hand, target)
        if hand.surrendered:
            return -(hand.bet - hand.bet // 2)  # half the bet comes back, rounded for the table
        if self._is_bust(hand, target):
            return -hand.bet
        if dealer_natural:
            return 0 if natural else -hand.bet
        if natural:
            return (hand.bet * 3) // 2
        if dealer_bust or total > dealer_total:
            return hand.bet * hand.gala
        if total == dealer_total:
            return 0
        return -hand.bet

    def _end_round(
        self, state: BlackjackState, facts: list[Fact]
    ) -> tuple[BlackjackState, list[Fact]]:
        seats = []
        for s in state.seats:
            if not s.eliminated and s.chips < state.config.min_bet:
                facts.append(Fact("player_eliminated", {"seat": s.seat}))
                s = replace(s, eliminated=True)
            seats.append(s)
        state = replace(state, seats=tuple(seats))
        alive = sum(1 for s in state.seats if not s.eliminated)
        last_man = state.config.seats > 1 and alive <= 1
        if alive == 0 or last_man or state.round_no >= state.config.total_rounds:
            return self._end_match(state, facts)
        return replace(state, phase=Phase.ROUND_END), facts

    def _end_match(
        self, state: BlackjackState, facts: list[Fact]
    ) -> tuple[BlackjackState, list[Fact]]:
        winners = self._winners(state)
        facts.append(Fact("match_over", {"winners": list(winners)}))
        awards: list[tuple[SeatId, str]] = []
        stake = state.draft.stake
        if stake is not None:
            for seat in winners:
                me = state.seats[seat]
                hand, must_discard = award(me.chaos_hand, stake)
                me = replace(me, chaos_hand=hand, pending_discard=must_discard)
                state = self.set_seat(state, me)
                awards.append((seat, stake))
                facts.append(Fact("draft_awarded", {"seat": seat, "card_id": stake}))
        pending = any(s.pending_discard for s in state.seats)
        state = replace(
            state, draft_awards=tuple(awards), phase=Phase.DISCARDING if pending else Phase.OVER
        )
        return state, facts

    def _discard(self, state: BlackjackState, action: Action) -> tuple[BlackjackState, list[Fact]]:
        me = state.seats[action.seat]
        if state.phase is not Phase.DISCARDING or not me.pending_discard:
            raise EngineError("NOT_YOUR_TURN", "no discard pending")
        hand = discard_old(me.chaos_hand, action.index)
        state = self.set_seat(state, replace(me, chaos_hand=hand, pending_discard=False))
        if not any(s.pending_discard for s in state.seats):
            state = replace(state, phase=Phase.OVER)
        return state, [Fact("card_discarded", {"seat": action.seat, "index": action.index})]

    def _winners(self, state: BlackjackState) -> tuple[SeatId, ...]:
        best = max(s.chips for s in state.seats)
        return tuple(s.seat for s in state.seats if s.chips == best)

    # ---------------------------------------------------------- round start
    def _start_round(self, state: BlackjackState) -> tuple[BlackjackState, tuple[Fact, ...]]:
        facts: list[Fact] = []
        cfg = state.config
        if state.shoe_pos >= int(len(state.shoe) * cfg.reshuffle_at):
            deck = Rng.from_state(state.deck_rng)
            state = replace(
                state,
                shoe=tuple(deck.shuffled(new_shoe(cfg.decks))),
                shoe_pos=0,
                deck_rng=deck.snapshot(),
                curse_index=None,
            )
            facts.append(Fact("shoe_reshuffled", {}))

        round_no = state.round_no + 1
        state, dealt = plays.start_round(self, state, round_no)
        state, revealed = self._reveal_draft(state, round_no)
        return self._open_bets(state), tuple(facts + dealt + revealed)

    def _reveal_draft(self, state: BlackjackState, turn: int) -> tuple[BlackjackState, list[Fact]]:
        if not state.draft.turn or state.draft.stake is not None or turn != state.draft.turn:
            return state, []
        draft_rng = Rng.from_state(state.draft_rng)
        stake = reveal(draft_rng, [c.id for c in self.catalog.for_game(GAME)])
        state = replace(
            state, draft=replace(state.draft, stake=stake), draft_rng=draft_rng.snapshot()
        )
        return state, [Fact("draft_revealed", {"card_id": stake})]

    def _open_bets(self, state: BlackjackState) -> BlackjackState:
        return replace(
            state,
            round_no=state.round_no + 1,
            seats=tuple(
                replace(
                    s,
                    bet=None,
                    hands=(),
                    sees_hole=False,
                    next_seen=None,
                    free_split=False,
                    split_aces_play=False,
                )
                for s in state.seats
            ),
            dealer=(),
            dealer_revealed=False,
            turn=None,
            phase=Phase.BETTING,
        )

    # --------------------------------------------------------------- helpers
    def _free_chips(self, seat: Seat) -> int:
        return seat.chips - sum(h.bet for h in seat.hands)

    def set_seat(self, state: BlackjackState, seat: Seat) -> BlackjackState:
        seats = list(state.seats)
        seats[seat.seat] = seat
        return replace(state, seats=tuple(seats))

    def set_hand(
        self, state: BlackjackState, seat: SeatId, index: int, hand: PlayerHand
    ) -> BlackjackState:
        me = state.seats[seat]
        hands = list(me.hands)
        hands[index] = hand
        return self.set_seat(state, replace(me, hands=tuple(hands)))

    # --------------------------------------------------------------- outcome
    def outcome(self, state: BlackjackState) -> Outcome | None:
        """Final result once the match is over.

        ``data["draft_awards"]`` is public. ``data["hands"]`` (every seat's chaos hand, which
        seeds the next match of the room series) is SERVER-INTERNAL: the platform must strip it
        before sending the outcome to clients or persisting it with the match result.
        """
        if state.phase is not Phase.OVER:
            return None
        return Outcome(
            winners=self._winners(state),
            scores={s.seat: s.chips for s in state.seats},
            data={
                "draft_awards": [[seat, card] for seat, card in state.draft_awards],
                "hands": {str(s.seat): list(s.chaos_hand) for s in state.seats},
            },
        )

    # ------------------------------------------------------------------ views
    def view(self, state: BlackjackState, seat: SeatId | None) -> View:
        target = self.target(state)
        reveal_dealer = state.dealer_revealed or self.sees_hole(state, seat)
        dealer_cards = list(state.dealer) if reveal_dealer else list(state.dealer[:1])
        view: View = {
            "game": GAME,
            "phase": state.phase.value,
            "round": state.round_no,
            "total_rounds": state.config.total_rounds,
            "target": target,
            "dealer_threshold": self.dealer_threshold(state),
            "min_bet": state.config.min_bet,
            "dealer": {
                "cards": dealer_cards,
                "hidden": len(state.dealer) - len(dealer_cards),
                "total": hand_total(dealer_cards, target)[0] if dealer_cards else None,
                "peeked": self._peeks(state.dealer[0] if state.dealer else None),
                "hole_shown": "you" if self.sees_hole(state, seat) else None,
            },
            "seats": [self._render_seat(state, s, target) for s in state.seats],
            "turn": {"seat": state.turn[0], "hand": state.turn[1]} if state.turn else None,
            "events": {"active": [self._render_event(e) for e in state.scheduler.active]},
            "plays": [plays.render(p) for p in state.plays],
            "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
            "shoe_remaining": len(state.shoe) - state.shoe_pos,
            "last_round": self._render_last_round(state.last_round),
            "you": None,
        }
        if seat is not None and 0 <= seat < len(state.seats):
            me = state.seats[seat]
            view["you"] = {
                "seat": seat,
                "chaos_hand": list(me.chaos_hand),
                "legal": list(self.legal_actions(state, seat)),
                "playable_cards": list(self.playable_indices(state, seat)),
                "needs": [plays.needs(self, state, seat, i) for i in range(len(me.chaos_hand))],
                "next_card": plays.next_card(state, seat),
                "bet_limits": {
                    "min": state.config.min_bet,
                    "max": me.chips,
                },
            }
        return view

    def _render_last_round(self, last: RoundResult | None) -> dict[str, Any] | None:
        """The public outcome of the settled round. Chaos hands never appear here."""
        if last is None:
            return None
        return {
            "round": last.round_no,
            "deltas": list(last.deltas),
            "dealer_total": last.dealer_total,
            "dealer_busted": last.dealer_busted,
            "dealer": {
                "cards": list(last.dealer_cards),
                "total": last.dealer_total,
                "busted": last.dealer_busted,
                "natural": last.dealer_natural,
                "peeked": last.dealer_peeked,
            },
            "target": last.target,
            "dealer_threshold": last.dealer_threshold,
            "plays": [plays.render(p) for p in last.plays],
            "seats": [
                {
                    "seat": seat.seat,
                    "bet": seat.bet,
                    "delta": seat.delta,
                    "bonus": seat.bonus,
                    "hands": [
                        {
                            "cards": list(h.cards),
                            "bet": h.bet,
                            "total": h.total,
                            "outcome": h.outcome,
                            "cursed": h.cursed,
                            "cursed_at": h.cursed_at,
                            "delta": h.delta,
                            "doubled": h.doubled,
                            "toll": h.toll,
                            "multiplier": h.multiplier,
                            "joker_values": list(h.jokers),
                            "refund": h.bet // 2 if h.outcome == "surrender" else 0,
                        }
                        for h in seat.hands
                    ],
                }
                for seat in last.seats
            ],
        }

    def _render_seat(self, state: BlackjackState, seat: Seat, target: int) -> dict[str, Any]:
        """Public seat data. Chaos hands are never listed here: they carry over to the room's
        next match. A seat sees its own hand only under ``view()["you"]``."""
        return {
            "seat": seat.seat,
            "chips": seat.chips,
            "eliminated": seat.eliminated,
            "bet": seat.bet,
            "hands": [
                {
                    "cards": list(h.cards),
                    "bet": h.bet,
                    "total": hand_total(h.cards, target)[0],
                    "soft": hand_total(h.cards, target)[1],
                    "doubled": h.doubled,
                    "stood": h.stood,
                    "busted": self._is_bust(h, target) and not h.bust_pending,
                    "cursed": h.cursed,
                    "cursed_at": h.cursed_at,
                    "bust_pending": h.bust_pending,
                    "surrendered": h.surrendered,
                    "joker_values": joker_values(h.cards, target),
                    "five_card": h.stood and self._five_cards(h, target),
                    "refund": h.bet // 2 if h.surrendered else 0,
                    "gala": h.gala,
                    "five_pays": h.five_pays,
                    "jokers_due": h.jokers_due,
                }
                for h in seat.hands
            ],
            "chaos_hand_size": len(seat.chaos_hand),
            "chaos_hand": None,
            "pending_discard": seat.pending_discard,
        }

    def _render_event(self, event: Any) -> dict[str, Any]:
        """Public event data only: the secret values never leave the server."""
        return {
            "id": event.card_id,
            "params": dict(event.params),
            "owner": event.owner,
            "remaining": event.remaining,
        }

    def apply_all(self, state: BlackjackState, actions: Sequence[Action]) -> BlackjackState:
        """Replay helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state
