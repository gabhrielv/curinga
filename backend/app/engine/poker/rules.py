"""Poker (No-Limit Texas Hold'em, 2-6 seats) rules as pure functions over ``PokerState``.

Tournament-standard hands with two simplifications (spec F2 §3.3): no dead button, and every hand
that reaches the showdown is shown.

Chaos is personal (spec F2 §3.5, §4): each player still in the match is dealt cards into their own
hand (at hand 3, then every 4 hands, at most 2) and plays them on their own turn, before betting,
without spending the turn. A card acts at once, on this hand, and only for whoever played it; the
inverted hand turns the whole table. Nothing is drawn or announced by the table.

The Coringa is played only from the flop on, choosing its board card at once (wave 1 spec
§11.3): no hand ever waits for a choice.
"""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine import house
from app.engine.catalog import CATALOG
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.catalog import RARITY_WEIGHT, Catalog, base_id, is_upgraded
from app.engine.events.hand import HAND_LIMIT
from app.engine.events.modes import EventsMode
from app.engine.poker.events import (
    BURN,
    GAG,
    INVERTED_HAND,
    POKER_CARDS,
    SAFETY_NET,
    SPY_CARD,
    STEP_UP,
    SWAP,
    THREE_CARDS,
    WILD_CARD,
    XRAY,
)
from app.engine.poker.hands import (
    Category,
    HandValue,
    Key,
    best_five,
    hand_key,
    new_deck,
    showdown_key,
    stepped_key,
)
from app.engine.poker.pots import side_pots, split, uncalled
from app.engine.poker.state import (
    BOARD_SIZE,
    CARD_EVERY,
    CARD_FIRST_HAND,
    HAND_CAP,
    MAX_SEATS,
    NEXT_STREET,
    RECENT_HANDS,
    Action,
    ActionKind,
    Cap,
    ChaosPlay,
    HandResult,
    Phase,
    Player,
    PokerConfig,
    PokerState,
    PotResult,
    PublicAction,
    ShownHand,
    SpyMark,
    Street,
    blinds_at,
)

GAME = "poker"
_CATEGORY_LABELS = {category.value: category.label for category in Category}
_CLIENT_KINDS = frozenset(
    {
        "fold",
        "check",
        "call",
        "raise",
        "all_in",
        "play_card",
        "pick_card",
        *house.HOUSE_ACTIONS,
    }
)
# A choice goes into the action log as sent, so only these may get there: no card ("") or one of
# the 52 codes, and no seat (-1) or a seat a table can have.
_CARD_CHOICES = frozenset({"", *new_deck()})
_TARGET_CHOICES = range(-1, MAX_SEATS)
# The Mordaça goes with these (wave 1 spec §11.3), never with a check or a fold, never alone.
_GAG_KINDS = frozenset({"call", "raise", "all_in"})
Needs = dict[str, list[str] | list[int]]


def _deal_cards(catalog: Catalog) -> tuple[tuple[str, ...], tuple[int, ...]]:
    """The chaos hand's deal: one card by rarity weight (common 60, rare 30, legendary 10) over
    the catalog's poker cards: ``POKER_CARDS`` first, in their order, then any other by id (the
    first wave's, in ``CATALOG`` since rules_version 9). Never an upgraded card."""
    first = [card for card in POKER_CARDS if catalog.has(card.id)]
    known = {card.id for card in first}
    rest = [card for card in catalog.for_game(GAME) if card.id not in known]
    cards = (*first, *rest)
    return tuple(card.id for card in cards), tuple(RARITY_WEIGHT[card.rarity] for card in cards)


class PokerRules:
    game_id: ClassVar[str] = GAME

    def __init__(self, catalog: Catalog = CATALOG) -> None:
        self.catalog = catalog
        self._deal, self._deal_weights = _deal_cards(catalog)
        self._rarities = {card_id: catalog.get(card_id).rarity for card_id in self._deal}

    # ------------------------------------------------------------------ setup
    def setup(self, config: PokerConfig, seed: bytes) -> PokerState:
        deck = Rng.from_seed(seed, "deck")
        draft = Rng.from_seed(seed, "draft")
        secret = Rng.from_seed(seed, "secret")
        button = deck.randbelow(config.seats)  # drawn before the first shuffle
        account = None
        hands: tuple[tuple[str, ...], ...] = ((),) * config.seats
        if config.duel is not None:
            duel = config.duel
            account, gifts = house.open_account(duel.terms, seed, self._rarities)
            foes = Rng.from_seed(seed, "foes")
            hands = tuple(
                gifts if i == duel.seat else house.foe_hand(duel, self._rarities, foes)
                for i in range(config.seats)
            )
        state = PokerState(
            config=config,
            phase=Phase.HAND_END,
            hand_no=0,
            button=button,
            players=tuple(
                Player(seat=i, chips=self._starting(config, i), chaos_hand=hands[i])
                for i in range(config.seats)
            ),
            deck=(),
            deck_pos=0,
            board=(),
            street=Street.PREFLOP,
            to_act=None,
            current_bet=0,
            min_raise=0,
            blinds=(0, 0),
            sb_seat=None,
            bb_seat=None,
            hand_start_chips=(),
            history=(),
            deck_rng=deck.snapshot(),
            draft_rng=draft.snapshot(),
            secret_rng=secret.snapshot(),
            house=account,
        )
        state, _ = self._run(state)
        return state

    # ------------------------------------------------------------ rule values
    @staticmethod
    def _starting(config: PokerConfig, seat: SeatId) -> int:
        return config.seat_chips[seat] if config.seat_chips else config.starting_chips

    def min_raise_to(self, state: PokerState) -> int:
        return state.current_bet + state.min_raise

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _CLIENT_KINDS:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        amount = data.get("amount", 0)
        index = data.get("index", 0)
        target = data.get("target", -1)
        gag = data.get("gag", -1)
        for value in (amount, index, target, gag):
            if isinstance(value, bool) or not isinstance(value, int):
                raise EngineError(
                    "ILLEGAL_ACTION", "amount, index, target and gag must be integers"
                )
        if gag != -1 and kind not in _GAG_KINDS:
            raise EngineError("ILLEGAL_ACTION", "the Mordaça goes with a call, a raise or all-in")
        if target not in _TARGET_CHOICES:
            raise EngineError("ILLEGAL_ACTION", "target must be a seat")
        card = data.get("card", "")
        card2 = data.get("card2", "")
        for value in (card, card2):
            if not isinstance(value, str) or value not in _CARD_CHOICES:
                raise EngineError("ILLEGAL_ACTION", "card must be a card code")
        pay = data.get("pay", "debt")
        if not isinstance(pay, str):
            raise EngineError("ILLEGAL_ACTION", "pay must be a string")
        return Action(
            kind=kind,  # type: ignore[arg-type]
            seat=seat,
            amount=amount,
            index=index,
            card=card,
            card2=card2,
            target=target,
            gag=gag,
            pay=pay,
        )

    def legal_actions(self, state: PokerState, seat: SeatId) -> tuple[str, ...]:
        if not 0 <= seat < len(state.players):
            return ()
        me = state.players[seat]
        if state.phase is not Phase.BETTING:
            return ()
        if me.pick and state.to_act == seat:  # Três cartas+: keep one of the two first
            return ("pick_card",)
        asks = self._house_actions(state, seat)
        if self._offered(state) and asks:
            return asks  # one of the cards on offer must be taken first
        kinds = self._bets(state, me) if state.to_act == seat else []
        if self.playable_indices(state, seat):
            kinds.append("play_card")
        return (*kinds, *asks)

    def _bets(self, state: PokerState, me: Player) -> list[str]:
        """The betting actions of the seat to act."""
        kinds = ["fold", "call" if state.current_bet > me.bet else "check"]
        if self._can_raise(state, me):
            cap = self.cap_amount(state)
            top = me.bet + me.chips
            if (top if cap is None else min(top, cap)) >= self.min_raise_to(state):
                kinds.append("raise")
            if cap is None or top <= cap:
                kinds.append("all_in")
        return kinds

    # ------------------------------------------------------- the house (a run's fight)
    def owes(self, state: PokerState, seat: SeatId | None) -> bool:
        """Is this the seat of the run's player, the one with an account?"""
        duel = state.config.duel
        return duel is not None and seat == duel.seat

    @staticmethod
    def _offered(state: PokerState) -> bool:
        return state.house is not None and bool(state.house.offer)

    def _may_ask(self, state: PokerState, seat: SeatId) -> bool:
        """The house lends to the duel's player alone, on the turn cards are played on."""
        return self.owes(state, seat) and self._cards_playable_now(state, seat)

    def _playable_now(self, state: PokerState, seat: SeatId) -> house.Playable:
        """A card could be played now: on its own, or, a Mordaça, with a bet."""
        me = state.players[seat]

        def playable(card_id: str) -> bool:
            alone = self._set(state, replace(me, chaos_hand=(card_id,)))
            on_its_own = bool(self.playable_indices(alone, seat))
            return on_its_own or self.gag_index(alone, seat) is not None

        return playable

    def _house_actions(self, state: PokerState, seat: SeatId) -> tuple[str, ...]:
        if state.house is None or not self._may_ask(state, seat):
            return ()
        hand = state.players[seat].chaos_hand
        return house.legal(state.house, hand, self._playable_now(state, seat))

    def _use_house(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        seat = action.seat
        if state.house is None or not self.owes(state, seat):
            raise EngineError("ILLEGAL_ACTION", "the house lends nothing here")
        me = self._actor(state, seat)
        account, hand, facts = house.act(
            state.house,
            action.kind,
            me.chaos_hand,
            self._playable_now(state, seat),
            index=action.index,
            pay=action.pay,
        )
        state = self._set(replace(state, house=account), replace(me, chaos_hand=hand))
        if action.kind == "ask_card" and state.config.gift_on_ask:
            state = self._gift_foes(state)
        return state, list(facts)

    def _gift_foes(self, state: PokerState) -> PokerState:
        """O Barão: what I ask for gives him a card too, one he does not hold."""
        draft = Rng.from_state(state.draft_rng)
        for foe in state.players:
            if foe.eliminated or self.owes(state, foe.seat) or len(foe.chaos_hand) >= HAND_LIMIT:
                continue
            held = {base_id(card) for card in foe.chaos_hand}
            pool = [
                (card, weight)
                for card, weight in zip(self._deal, self._deal_weights, strict=True)
                if card not in held
            ]
            card = house.draw(draft, pool, 1)
            state = self._set(state, replace(foe, chaos_hand=(*foe.chaos_hand, *card)))
        return replace(state, draft_rng=draft.snapshot())

    def _account_for_hand(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        """Each tenth of the foes' chips that passed to me is a step of the ruler. Judged when a
        hand is over: chips in play are nobody's yet."""
        duel, account = state.config.duel, state.house
        if duel is None or account is None:
            return state, []
        starts = [self._starting(state.config, p.seat) for p in state.players]
        won = state.players[duel.seat].chips - starts[duel.seat]
        theirs = sum(starts) - starts[duel.seat]
        account, facts = house.advance(account, max(0, won) * house.STEPS // theirs)
        return replace(state, house=house.beat(account)), list(facts)

    def _card_spent(self, state: PokerState, seat: SeatId, index: int) -> PokerState:
        """The seat's card at ``index`` is played: it leaves the hand, unless a deal returns it."""
        me = state.players[seat]
        if state.house is not None and self.owes(state, seat):
            account, back = house.played(state.house, me.chaos_hand[index])
            state = replace(state, house=account)
            if back:
                return state
        rest = me.chaos_hand[:index] + me.chaos_hand[index + 1 :]
        return self._set(state, replace(me, chaos_hand=rest))

    def decision_key(self, state: PokerState, seat: SeatId) -> Hashable:
        if state.phase is Phase.BETTING and state.to_act != seat:
            # Off turn there is nothing to decide: another seat acting must not make it stale.
            return (state.phase, state.hand_no, state.players[seat])
        return (
            state.phase,
            state.hand_no,
            state.street,
            state.to_act,
            state.current_bet,
            state.min_raise,
            state.players[seat],
            state.house if self.owes(state, seat) else None,
        )

    def pending_seats(self, state: PokerState) -> tuple[SeatId, ...]:
        if state.phase is Phase.BETTING and state.to_act is not None:
            return (state.to_act,)
        return ()

    def _can_raise(self, state: PokerState, me: Player) -> bool:
        """Raising needs chips beyond the call, someone left to answer, and an open action.
        Tournament rule (TDA): a seat that already acted may raise again only when what it faces
        since it acted (its bet is the level it matched) adds up to at least a full raise, so one
        short all-in does not reopen the action but several that add up to a full raise do."""
        others = any(p.seat != me.seat and p.in_hand and p.chips > 0 for p in state.players)
        open_action = not me.acted or state.current_bet - me.bet >= state.min_raise
        cap = self.cap_amount(state)
        return (
            open_action
            and others
            and me.bet + me.chips > state.current_bet
            and (cap is None or state.current_bet < cap)
        )

    def cap_amount(self, state: PokerState) -> int | None:
        """Mordaça: the most anyone (its owner too) may bet while its cap holds: until the street
        it went with ends, or the hand for a Mordaça+."""
        cap = state.cap
        if cap is None or not (cap.hand or cap.street is state.street):
            return None
        return cap.amount

    def gag_index(self, state: PokerState, seat: SeatId) -> int | None:
        """The first Mordaça of the seat's chaos hand that may go with its call, raise or all-in
        now: its cards are playable now, it played no Mordaça this hand, no cap holds, and one of
        those actions is legal."""
        if not self._cards_playable_now(state, seat) or self.cap_amount(state) is not None:
            return None
        if any(p.card_id == GAG and p.owner == seat for p in state.plays):
            return None
        if not _GAG_KINDS & set(self._bets(state, state.players[seat])):
            return None
        hand = state.players[seat].chaos_hand
        return next(
            (i for i, card in enumerate(hand) if base_id(card) == GAG and self.catalog.has(card)),
            None,
        )

    # ------------------------------------------------------------ chaos cards
    def _cards_playable_now(self, state: PokerState, seat: SeatId) -> bool:
        """Poker timing for chaos cards (spec F2 §3.5): on my own turn, while I am in the hand with
        chips, with events on. The last hand of a limited match plays them too: they act at once."""
        if not 0 <= seat < len(state.players):
            return False
        me = state.players[seat]
        return (
            state.phase is Phase.BETTING
            and state.to_act == seat
            and me.in_hand
            and me.chips > 0
            and not me.pick
            and state.config.events_mode is not EventsMode.OFF
        )

    def _card_allowed(self, state: PokerState, seat: SeatId, card_id: str) -> bool:
        """Not two of the same type per seat and hand (an upgraded card is of its base's type);
        the inverted hand once per hand for the table; never a Coringa together with the
        inverted hand, whoever played them (a Coringa played by a seat that folded still
        counts), nor in a hand a Mão invertida+ turned from the hand before."""
        if not self.catalog.has(card_id):
            return False
        card_id = base_id(card_id)
        played = {play.card_id for play in state.plays}
        mine = {play.card_id for play in state.plays if play.owner == seat}
        if card_id in mine:
            return False
        if card_id == INVERTED_HAND:
            return not state.inverted and WILD_CARD not in played
        if card_id == WILD_CARD:  # only from the flop on: it chooses a board card at once
            return bool(state.board) and not state.inverted
        if card_id in (BURN, XRAY):  # they act on the next board card: none comes after the river
            return state.street is not Street.RIVER
        return card_id in (SPY_CARD, THREE_CARDS, SWAP, SAFETY_NET, STEP_UP)  # never a Mordaça

    def playable_indices(self, state: PokerState, seat: SeatId) -> tuple[int, ...]:
        if not self._cards_playable_now(state, seat):
            return ()
        hand = state.players[seat].chaos_hand
        return tuple(
            i for i, card_id in enumerate(hand) if self._card_allowed(state, seat, card_id)
        )

    def _spy_targets(self, state: PokerState, seat: SeatId) -> list[SeatId]:
        return [p.seat for p in state.players if p.in_hand and p.seat != seat]

    def card_needs(self, state: PokerState, seat: SeatId, index: int) -> Needs:
        """What the card at ``index`` of the seat's chaos hand asks for when played now: a Coringa
        asks which board card (``card``; it is played only from the flop on); a Troca, which of
        my cards goes (``hole``); an Espiã facing two or more opponents in the hand asks whom to
        spy (``target``); anything else asks nothing."""
        card_id = state.players[seat].chaos_hand[index]
        if base_id(card_id) == WILD_CARD and state.board:
            if is_upgraded(card_id):  # Coringa+: two different board cards
                return {"card": list(state.board), "card2": list(state.board)}
            return {"card": list(state.board)}
        if card_id == SWAP:  # Troca: which hole card goes (Troca+ swaps them all)
            return {"hole": list(state.players[seat].hole)}
        card_id = base_id(card_id)
        if card_id == SPY_CARD:
            targets = self._spy_targets(state, seat)
            if len(targets) >= 2:
                return {"target": targets}
        return {}

    def apply(self, state: PokerState, action: Action) -> Transition[PokerState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if not 0 <= action.seat < len(state.players):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        if action.kind == "timeout":
            action = self._timeout_action(state, action.seat)
        if state.players[action.seat].pick and action.kind != "pick_card":
            raise EngineError("ILLEGAL_ACTION", "keep one of the two cards first")
        if self._offered(state) and action.kind not in house.HOUSE_ACTIONS:
            raise EngineError("ILLEGAL_ACTION", "take one of the cards on offer first")
        handler = {
            "fold": self._fold,
            "check": self._check,
            "call": self._call,
            "raise": self._raise,
            "all_in": self._all_in,
            "play_card": self._play_card,
            "pick_card": self._pick_card,
            **dict.fromkeys(house.HOUSE_ACTIONS, self._use_house),
        }.get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        new_state, facts = handler(state, action)
        if new_state.phase is Phase.HAND_END:
            new_state, more = self._run(new_state)
            facts = [*facts, *more]
        return Transition(new_state, tuple(facts))

    def _timeout_action(self, state: PokerState, seat: SeatId) -> Action:
        me = state.players[seat]
        if me.pick and state.phase is Phase.BETTING and state.to_act == seat:
            return Action("pick_card", seat, index=0, timed_out=True)  # the first card
        if self._offered(state) and state.to_act == seat:
            return Action("take_card", seat, index=0, timed_out=True)
        if state.phase is Phase.BETTING and state.to_act == seat:
            kind: ActionKind = "check" if state.current_bet == me.bet else "fold"
            return Action(kind, seat, timed_out=True)
        raise EngineError("NOT_YOUR_TURN", "nothing is pending for this seat")

    # ---------------------------------------------------------------- betting
    def _actor(self, state: PokerState, seat: SeatId) -> Player:
        if state.phase is not Phase.BETTING or state.to_act != seat:
            raise EngineError("NOT_YOUR_TURN", "it is not your turn")
        return state.players[seat]

    def _fold(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        state = self._set(state, replace(me, folded=True))
        state = self._log(state, me.seat, "fold", timed_out=action.timed_out)
        return self._advance(
            state, me.seat, Fact("poker_action", {"seat": me.seat, "kind": "fold"})
        )

    def _check(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if state.current_bet > me.bet:
            raise EngineError("ILLEGAL_ACTION", "there is a bet to call")
        state = self._set(state, replace(me, acted=True))
        state = self._log(state, me.seat, "check", timed_out=action.timed_out)
        return self._advance(
            state, me.seat, Fact("poker_action", {"seat": me.seat, "kind": "check"})
        )

    def _call(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if state.current_bet <= me.bet:
            raise EngineError("ILLEGAL_ACTION", "there is nothing to call")
        total = min(state.current_bet, me.bet + me.chips)
        gag = self._gag_card(state, action)
        state = self._put(state, me.seat, total, voluntary=True)
        state = self._log(state, me.seat, "call")
        fact = Fact("poker_action", {"seat": me.seat, "kind": "call", "amount": total})
        state, gagged = self._gag(state, me.seat, gag)
        return self._advance(state, me.seat, fact, *gagged)

    def _raise(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if "raise" not in self.legal_actions(state, me.seat):
            raise EngineError("ILLEGAL_ACTION", "you cannot raise now")
        low, high = self.min_raise_to(state), me.bet + me.chips
        cap = self.cap_amount(state)
        if cap is not None:
            high = min(high, cap)
        if not low <= action.amount <= high:
            raise EngineError("ILLEGAL_ACTION", f"raise to between {low} and {high}")
        return self._raise_to(state, me, action.amount, self._gag_card(state, action))

    def _all_in(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if "all_in" not in self.legal_actions(state, me.seat):
            raise EngineError("ILLEGAL_ACTION", "going all-in would not raise: call instead")
        return self._raise_to(state, me, me.bet + me.chips, self._gag_card(state, action))

    def _raise_to(
        self, state: PokerState, me: Player, total: int, gag: int = -1
    ) -> tuple[PokerState, list[Fact]]:
        """A bet or raise to ``total``. Only a full raise reopens the action for everyone else."""
        size = total - state.current_bet
        full = size >= state.min_raise
        state = self._put(state, me.seat, total, voluntary=True, raised=True)
        if full:
            state = replace(
                state,
                players=tuple(
                    replace(p, acted=False) if p.seat != me.seat else p for p in state.players
                ),
                min_raise=size,
            )
        state = replace(state, current_bet=total)
        kind = "all_in" if state.players[me.seat].chips == 0 else "raise"
        state = self._log(state, me.seat, kind)
        fact = Fact("poker_action", {"seat": me.seat, "kind": kind, "amount": total})
        state, gagged = self._gag(state, me.seat, gag)
        return self._advance(state, me.seat, fact, *gagged)

    def _gag_card(self, state: PokerState, action: Action) -> int:
        """The Mordaça the action carries (-1: none), checked before anything moves: a Mordaça at
        that index that may go now, else CARD_NOT_PLAYABLE."""
        if action.gag == -1:
            return -1
        hand = state.players[action.seat].chaos_hand
        allowed = self.gag_index(state, action.seat) is not None
        if not (allowed and 0 <= action.gag < len(hand) and base_id(hand[action.gag]) == GAG):
            raise EngineError("CARD_NOT_PLAYABLE", "the Mordaça cannot go with this now")
        return action.gag

    def _gag(self, state: PokerState, seat: SeatId, index: int) -> tuple[PokerState, list[Fact]]:
        """Mordaça: after the chips went in and the action was logged, and before the action
        moves on, the table's bet becomes the cap; the card is played with the action."""
        if index == -1:
            return state, []
        plus = is_upgraded(state.players[seat].chaos_hand[index])
        state = self._card_spent(state, seat, index)
        play = ChaosPlay(GAG, seat, state.street, len(state.history), upgraded=plus)
        cap = Cap(seat, state.current_bet, state.street, hand=plus)
        state = replace(state, plays=(*state.plays, play), cap=cap)
        public = {"seat": seat, "card_id": GAG, "upgraded": plus, "cap": cap.amount}
        return state, [Fact("card_played", public)]

    def _put(
        self,
        state: PokerState,
        seat: SeatId,
        total: int,
        *,
        voluntary: bool = False,
        raised: bool = False,
    ) -> PokerState:
        """Move chips into the seat's street bet, up to ``total``; count VPIP and PFR."""
        me = state.players[seat]
        added = total - me.bet
        stats = me.stats
        preflop = state.street is Street.PREFLOP
        counts_vpip = voluntary and preflop and not me.voluntary
        counts_pfr = raised and preflop and not me.raised_pre
        if counts_vpip:
            stats = replace(stats, vpip=stats.vpip + 1)
        if counts_pfr:
            stats = replace(stats, pfr=stats.pfr + 1)
        me = replace(
            me,
            chips=me.chips - added,
            bet=total,
            invested=me.invested + added,
            acted=me.acted or voluntary,
            voluntary=me.voluntary or counts_vpip,
            raised_pre=me.raised_pre or counts_pfr,
            stats=stats,
        )
        return self._set(state, me)

    def _log(
        self, state: PokerState, seat: SeatId, kind: str, timed_out: bool = False
    ) -> PokerState:
        line = PublicAction(seat, kind, state.players[seat].bet, state.street, timed_out)
        return replace(state, history=(*state.history, line))

    def _needs_action(self, state: PokerState, me: Player) -> bool:
        if not me.in_hand or me.chips == 0:
            return False
        others = [p for p in state.players if p.seat != me.seat and p.in_hand]
        if all(p.chips == 0 and p.bet <= me.bet for p in others):
            return False  # nobody can put in more than I already have; my excess comes back
        if me.bet < state.current_bet:
            return True
        if me.acted:
            return False
        return any(p.chips > 0 for p in others)

    def _advance(
        self, state: PokerState, last: SeatId, *facts: Fact
    ) -> tuple[PokerState, list[Fact]]:
        """After a seat acted (or the blinds went in): next seat, next street or the end."""
        out = list(facts)
        if sum(1 for p in state.players if p.in_hand) == 1:
            state, more = self._win_uncontested(state)
            return state, out + more
        seats = len(state.players)
        for step in range(1, seats + 1):
            seat = (last + step) % seats
            if self._needs_action(state, state.players[seat]):
                return replace(state, to_act=seat), out
        state, more = self._end_street(state)
        return state, out + more

    # ----------------------------------------------------------------- streets
    def _deal_board(self, state: PokerState, size: int) -> PokerState:
        missing = size - len(state.board)
        if missing <= 0:
            return state
        cards = state.deck[state.deck_pos : state.deck_pos + missing]
        return replace(state, board=(*state.board, *cards), deck_pos=state.deck_pos + missing)

    def _end_street(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        """Deal the next street, or run the board out when at most one seat can still bet."""
        state = self._return_uncalled(state)
        if state.street is Street.RIVER:
            return self._showdown(state)
        if sum(1 for p in state.players if p.in_hand and p.chips > 0) <= 1:
            state = self._deal_board(state, BOARD_SIZE[Street.RIVER])  # run it out
            return self._showdown(state)
        street = NEXT_STREET[state.street]
        state = self._deal_board(state, BOARD_SIZE[street])
        state = replace(
            state,
            street=street,
            current_bet=0,
            min_raise=state.blinds[1],
            players=tuple(replace(p, bet=0, acted=False) for p in state.players),
        )
        fact = Fact("street_dealt", {"street": street.value, "board": list(state.board)})
        state, more = self._advance(state, state.button)
        return state, [fact, *more]

    def _return_uncalled(self, state: PokerState) -> PokerState:
        found = uncalled({p.seat: p.bet for p in state.players if p.bet > 0})
        if found is None:
            return state
        seat, chips = found
        me = state.players[seat]
        return self._set(
            state,
            replace(me, chips=me.chips + chips, bet=me.bet - chips, invested=me.invested - chips),
        )

    # ------------------------------------------------------------- settlement
    def _win_uncontested(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        state = self._return_uncalled(state)
        winner = next(p for p in state.players if p.in_hand)
        pot = sum(p.invested for p in state.players)
        state = self._set(state, replace(winner, chips=winner.chips + pot))
        result = PotResult(pot, (winner.seat,), (winner.seat,), (pot,))
        fact = Fact("pot_won", {"seat": winner.seat, "amount": pot, "showdown": False})
        state, facts = self._end_hand(state, (result,), ())
        return state, [fact, *facts]

    def _showdown(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        live = [p for p in state.players if p.in_hand]
        # Each seat is evaluated with its own wild (or none) and all its hole cards (3 with Três
        # cartas); the inverted hand turns the order for everyone.
        values = {p.seat: best_five((*p.hole, *state.board), p.wild, p.wild2) for p in live}
        # Degrau: a stepped hand counts one category up; every key carries the flag that ranks it
        steps = dict(state.steps)
        keys = {
            p.seat: stepped_key(values[p.seat].key, steps[p.seat])
            if p.seat in steps
            else showdown_key(values[p.seat].key)
            for p in live
        }
        facts: list[Fact] = [Fact("showdown", {"seats": [p.seat for p in live]})]
        invested = {p.seat: p.invested for p in state.players}
        awards, results, paid_facts = self._pay(state, invested, keys)
        # Rede: a seat that won nothing gets back its quarters of what it put in, before the
        # split: the pots are paid again as if it had put in only the rest
        in_showdown = set(keys)
        refunds = {
            seat: invested[seat] * quarters // 4
            for seat, quarters in state.nets
            if seat in in_showdown and awards[seat] == 0 and invested[seat] * quarters // 4 > 0
        }
        if refunds:
            lowered = {seat: chips - refunds.get(seat, 0) for seat, chips in invested.items()}
            awards, results, paid_facts = self._pay(state, lowered, keys)
            for seat, refund in refunds.items():
                awards[seat] += refund
                paid_facts.append(Fact("net_refund", {"seat": seat, "amount": refund}))
        facts += paid_facts
        state = replace(
            state,
            players=tuple(
                replace(
                    p,
                    chips=p.chips + awards[p.seat],
                    stats=replace(p.stats, showdowns=p.stats.showdowns + 1)
                    if p.in_hand
                    else p.stats,
                )
                for p in state.players
            ),
        )
        shown = tuple(
            ShownHand(
                p.seat,
                p.hole,
                values[p.seat].category.label,
                values[p.seat].best,
                p.wild,
                values[p.seat].wild_as,
                p.wild2,
                values[p.seat].wild2_as,
                p.seat in steps,
                *self._step(p.seat, steps, values),
            )
            for p in live
        )
        state, more = self._end_hand(state, tuple(results), shown, tuple(refunds.items()))
        return state, facts + more

    @staticmethod
    def _step(
        seat: SeatId, steps: Mapping[SeatId, bool], values: Mapping[SeatId, HandValue]
    ) -> tuple[str | None, bool]:
        """Degrau: the category a stepped hand counted as (none above five of a kind), and whether
        it sank: not upgraded, and another shown hand holds that category for real."""
        real = values[seat].category
        if seat not in steps or real >= Category.FIVE_OF_A_KIND:
            return None, False
        up = Category(real + 1)
        sank = not steps[seat] and any(
            v.category == up for other, v in values.items() if other != seat
        )
        return up.label, sank

    def _pay(
        self, state: PokerState, invested: Mapping[SeatId, int], keys: Mapping[SeatId, Key]
    ) -> tuple[dict[SeatId, int], list[PotResult], list[Fact]]:
        """Each pot to the best key among its eligible seats (the weakest, inverted)."""
        awards = {p.seat: 0 for p in state.players}
        results: list[PotResult] = []
        facts: list[Fact] = []
        for amount, eligible in side_pots(invested, list(keys)):
            mine = {seat: keys[seat] for seat in eligible}
            target = min(mine.values()) if state.inverted else max(mine.values())
            winners = tuple(seat for seat in eligible if mine[seat] == target)
            paid = split(amount, winners, state.button, len(state.players))
            for seat, chips in paid.items():
                awards[seat] += chips
            results.append(PotResult(amount, winners, eligible, tuple(paid[w] for w in winners)))
            for seat in winners:
                facts.append(Fact("pot_won", {"seat": seat, "amount": amount, "showdown": True}))
        return awards, results, facts

    def _end_hand(
        self,
        state: PokerState,
        pots: tuple[PotResult, ...],
        shown: tuple[ShownHand, ...],
        refunds: tuple[tuple[SeatId, int], ...] = (),
    ) -> tuple[PokerState, list[Fact]]:
        facts: list[Fact] = []
        out: list[SeatId] = []
        players: list[Player] = []
        for p in state.players:
            p = replace(p, bet=0, invested=0)  # the pots are paid out
            if not p.eliminated and p.chips == 0:
                out.append(p.seat)
                facts.append(Fact("player_eliminated", {"seat": p.seat}))
                p = replace(p, eliminated=True)
            players.append(p)
        deltas = tuple(
            p.chips - start for p, start in zip(players, state.hand_start_chips, strict=True)
        )
        result = HandResult(
            hand_no=state.hand_no,
            board=state.board,
            inverted=state.inverted,
            shown=shown,
            pots=pots,
            deltas=deltas,
            eliminated=tuple(out),
            refunds=refunds,
        )
        state = replace(
            state,
            players=tuple(players),
            to_act=None,
            last_hand=result,
            recent_hands=(*state.recent_hands, result)[-RECENT_HANDS:],
        )
        facts.append(Fact("hand_over", {"hand": state.hand_no, "deltas": list(deltas)}))
        state, steps = self._account_for_hand(state)
        facts += steps
        lost = any(p.eliminated and self.owes(state, p.seat) for p in state.players)
        alive = sum(1 for p in state.players if not p.eliminated)
        limit = state.config.hand_limit
        if alive <= 1 or lost or (limit and state.hand_no >= limit):
            return self._end_match(state, facts)
        return replace(state, phase=Phase.HAND_END), facts

    def _end_match(self, state: PokerState, facts: list[Fact]) -> tuple[PokerState, list[Fact]]:
        """No Draft in poker and nothing carries to a rematch (spec F2 §3.5)."""
        facts.append(Fact("match_over", {"winners": list(self._winners(state))}))
        return replace(state, phase=Phase.OVER), facts

    def _winners(self, state: PokerState) -> tuple[SeatId, ...]:
        best = max(p.chips for p in state.players)
        return tuple(p.seat for p in state.players if p.chips == best)

    # ----------------------------------------------------------- playing a card
    def _play_card(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        """Play a card of my chaos hand on my turn: it acts at once and the turn stays mine.
        A card that cannot be played now is CARD_NOT_PLAYABLE; a choice that is missing or not
        valid (a card off the board, a seat out of the hand), or one the card does not take (a
        ``card`` on anything but a Coringa or a Troca, a ``target`` on anything but an Espiã), is
        ILLEGAL_ACTION."""
        seat = action.seat
        if action.index not in self.playable_indices(state, seat):
            raise EngineError("CARD_NOT_PLAYABLE", "that card cannot be played now")
        played_id = state.players[seat].chaos_hand[action.index]
        card_id, plus = base_id(played_id), is_upgraded(played_id)
        state = self._card_spent(state, seat, action.index)
        me = state.players[seat]
        if (
            (action.card and card_id != WILD_CARD and not (card_id == SWAP and not plus))
            or (action.card2 and not (card_id == WILD_CARD and plus))
            or (action.target != -1 and card_id != SPY_CARD)
        ):
            raise EngineError("ILLEGAL_ACTION", "this card takes no such choice")
        play = ChaosPlay(card_id, seat, state.street, len(state.history), upgraded=plus)
        changes: dict[str, Any] = {"plays": (*state.plays, play)}
        public: dict[str, Any] = {"seat": seat, "card_id": card_id, "upgraded": plus}
        if card_id == WILD_CARD:
            if action.card not in state.board:
                raise EngineError("ILLEGAL_ACTION", "choose one of the board's cards")
            if plus and (action.card2 not in state.board or action.card2 == action.card):
                raise EngineError("ILLEGAL_ACTION", "choose two different board cards")
            me = replace(me, wild=action.card, wild2=action.card2 if plus else None)
            public["card"] = action.card
            if plus:
                public["card2"] = action.card2
        elif card_id == INVERTED_HAND:
            changes["inverted"] = True
            if plus:  # Mão invertida+: the next hand starts inverted too
                changes["inverted_next"] = True
        elif card_id == SPY_CARD:
            targets = self._spy_targets(state, seat)
            # With one opponent left the Espiã goes straight to it; otherwise the choice is due.
            target = targets[0] if len(targets) == 1 and action.target == -1 else action.target
            if target not in targets:
                raise EngineError("ILLEGAL_ACTION", "choose an opponent still in the hand")
            secret = Rng.from_state(state.secret_rng)
            # the draw is spent for Espiã+ too, which sees both cards
            card = secret.randbelow(len(state.players[target].hole))
            hole = state.players[target].hole
            seen = hole if plus else (hole[card],)
            mark = SpyMark(seat, target, card, both=plus, seen=seen)
            changes |= {"spies": (*state.spies, mark), "secret_rng": secret.snapshot()}
            public["target"] = target
        elif card_id == SWAP:
            # Troca: the named hole card goes for the next card of the deck; Troca+: all of them
            out = me.hole if plus else (action.card,)
            if not plus and action.card not in me.hole:
                raise EngineError("ILLEGAL_ACTION", "choose one of your own cards")
            if self.owes(state, seat) and state.peek is not None and me.hole[state.peek] in out:
                changes["peek"] = None  # the card she saw is gone
            fresh = iter(state.deck[state.deck_pos : state.deck_pos + len(out)])
            me = replace(me, hole=tuple(next(fresh) if c in out else c for c in me.hole))
            changes["deck_pos"] = state.deck_pos + len(out)
            public["count"] = len(out)
        elif card_id == BURN:  # Queima: the next board card (two upgraded) is burned, face down
            changes["deck_pos"] = state.deck_pos + (2 if plus else 1)
        elif card_id == SAFETY_NET:  # Rede: settled at the showdown, if it loses
            changes["nets"] = (*state.nets, (seat, 3 if plus else 2))
        elif card_id == STEP_UP:  # Degrau: counted at the showdown
            changes["steps"] = (*state.steps, (seat, plus))
        elif card_id == XRAY:  # Raio-X: the owner sees the next board card (two upgraded)
            shown = range(state.deck_pos, state.deck_pos + (2 if plus else 1))
            me = replace(me, xray=(*me.xray, *((i, state.deck[i]) for i in shown)))
        elif plus:  # Três cartas+: the next two cards, closed; the owner keeps one (pick_card)
            me = replace(me, pick=state.deck[state.deck_pos : state.deck_pos + 2])
            changes["deck_pos"] = state.deck_pos + 2
        else:  # THREE_CARDS: the next card of the deck, closed, for the owner only
            me = replace(me, hole=(*me.hole, state.deck[state.deck_pos]))
            changes["deck_pos"] = state.deck_pos + 1
        return replace(self._set(state, me), **changes), [Fact("card_played", public)]

    def _pick_card(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        """Três cartas+: the owner keeps one of its two cards as a third hole card; the other is
        lost. Its turn goes on."""
        me = state.players[action.seat]
        if not me.pick or state.to_act != action.seat or state.phase is not Phase.BETTING:
            raise EngineError("ILLEGAL_ACTION", "there is no card to keep")
        if action.index not in (0, 1):
            raise EngineError("ILLEGAL_ACTION", "keep the first or the second card")
        me = replace(me, hole=(*me.hole, me.pick[action.index]), pick=())
        return self._set(state, me), [Fact("card_picked", {"seat": action.seat})]

    # -------------------------------------------------------------- new hand
    def _run(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        """Start hands until one waits for a decision (a hand can end with nobody to act, e.g.
        when the blinds put everyone all-in) or the match ends."""
        facts: list[Fact] = []
        while state.phase is Phase.HAND_END:
            state, more = self._start_hand(state)
            facts += more
        return state, facts

    def _start_hand(self, state: PokerState) -> tuple[PokerState, list[Fact]]:
        cfg = state.config
        hand_no = state.hand_no + 1
        facts: list[Fact] = []

        alive = [p.seat for p in state.players if not p.eliminated]
        button = state.button if hand_no == 1 else self._next_alive(state, state.button)
        # Heads-up the button posts the small blind; otherwise the next seat does.
        sb = button if len(alive) == 2 else self._next_alive(state, button)
        bb = self._next_alive(state, sb)
        order = [(button + step) % cfg.seats for step in range(1, cfg.seats + 1)]
        order = [seat for seat in order if seat in alive]
        state = self._deal_chaos(state, hand_no, order)

        deck_rng = Rng.from_state(state.deck_rng)
        deck = tuple(deck_rng.shuffled(new_deck()))
        level = (hand_no - 1) // cfg.hands_per_level
        small, big = blinds_at(level)
        holes: dict[SeatId, list[str]] = {seat: [] for seat in alive}
        pos = 0
        for _ in range(2):
            for seat in order:
                holes[seat].append(deck[pos])
                pos += 1
        players = tuple(
            replace(
                p,
                hole=tuple(holes.get(p.seat, ())),
                folded=False,
                bet=0,
                invested=0,
                acted=False,
                voluntary=False,
                raised_pre=False,
                wild=None,
                wild2=None,
                pick=(),
                xray=(),
                stats=replace(p.stats, hands=p.stats.hands + 1) if p.seat in holes else p.stats,
            )
            for p in state.players
        )
        state = replace(
            state,
            phase=Phase.BETTING,
            hand_no=hand_no,
            button=button,
            players=players,
            deck=deck,
            deck_pos=pos,
            board=(),
            street=Street.PREFLOP,
            to_act=None,
            current_bet=0,
            min_raise=big,
            blinds=(small, big),
            sb_seat=sb,
            bb_seat=bb,
            plays=(),
            spies=(),
            inverted=state.inverted_next,  # Mão invertida+ turns this hand too
            inverted_next=False,
            cap=None,
            nets=(),
            steps=(),
            hand_start_chips=tuple(p.chips for p in players),
            history=(),
            deck_rng=deck_rng.snapshot(),
            peek=None,
        )
        if cfg.peek_every and hand_no % cfg.peek_every == 0:  # A Cartomante
            secret = Rng.from_state(state.secret_rng)
            state = replace(state, peek=secret.randbelow(2), secret_rng=secret.snapshot())
        for seat, amount, kind in ((sb, small, "small_blind"), (bb, big, "big_blind")):
            me = state.players[seat]
            state = self._put(state, seat, min(amount, me.chips))
            state = self._log(state, seat, kind)
        # Tournament standard (spec F2 §3.3): a short big blind goes all in with what it has, but
        # the others still call the full big blind; the uncalled part comes back at the end.
        state = replace(state, current_bet=max(big, *(p.bet for p in state.players)))
        facts.append(
            Fact("hand_started", {"hand": hand_no, "button": button, "blinds": [small, big]})
        )
        state, more = self._advance(state, bb)
        return state, facts + more

    def _deal_chaos(self, state: PokerState, hand_no: int, order: Sequence[SeatId]) -> PokerState:
        """At hand 3 and every 4 hands after it, before the blinds, each seat still in the match
        gets one card by rarity weight from the ``draft`` stream, first the seat after this
        hand's button. A seat already holding HAND_CAP gets nothing and spends no draw. In a duel
        the player's cards come from the house alone, and only a boss is dealt more."""
        if state.config.events_mode is EventsMode.OFF:
            return state
        if hand_no < CARD_FIRST_HAND or (hand_no - CARD_FIRST_HAND) % CARD_EVERY:
            return state
        duel = state.config.duel
        if duel is not None and not duel.foe_deals:
            return state
        cap = HAND_CAP if duel is None else HAND_LIMIT
        draft = Rng.from_state(state.draft_rng)
        for seat in order:
            me = state.players[seat]
            if len(me.chaos_hand) < cap and not self.owes(state, seat):
                card_id = self._deal[draft.weighted_index(self._deal_weights)]
                state = self._set(state, replace(me, chaos_hand=(*me.chaos_hand, card_id)))
        return replace(state, draft_rng=draft.snapshot())

    def _next_alive(self, state: PokerState, seat: SeatId) -> SeatId:
        seats = len(state.players)
        for step in range(1, seats + 1):
            candidate = (seat + step) % seats
            if not state.players[candidate].eliminated:
                return candidate
        raise AssertionError("unreachable: a hand starts with at least two players")

    # --------------------------------------------------------------- helpers
    def _set(self, state: PokerState, player: Player) -> PokerState:
        players = list(state.players)
        players[player.seat] = player
        return replace(state, players=tuple(players))

    # --------------------------------------------------------------- outcome
    def outcome(self, state: PokerState) -> Outcome | None:
        """Final result once the match is over. ``data`` is empty: no chaos card carries to the
        next match (spec F2 §3.5)."""
        if state.phase is not Phase.OVER:
            return None
        return Outcome(
            winners=self._winners(state), scores={p.seat: p.chips for p in state.players}
        )

    # ------------------------------------------------------------------ views
    def view(self, state: PokerState, seat: SeatId | None) -> View:
        cfg = state.config
        level = (max(state.hand_no, 1) - 1) // cfg.hands_per_level
        collected = {p.seat: p.invested - p.bet for p in state.players}
        live = [p.seat for p in state.players if p.in_hand]
        view: View = {
            "game": GAME,
            "phase": state.phase.value,
            "hand": state.hand_no,
            "hand_limit": cfg.hand_limit,
            "blinds": {
                "small": state.blinds[0],
                "big": state.blinds[1],
                "level": level + 1,
                "next_level_in": cfg.hands_per_level
                - (max(state.hand_no, 1) - 1) % cfg.hands_per_level,
            },
            "button": state.button,
            "small_blind": state.sb_seat,
            "big_blind": state.bb_seat,
            "street": state.street.value,
            "board": list(state.board),
            "inverted": state.inverted,
            "inverted_next": state.inverted_next,
            "pot": sum(p.invested for p in state.players),
            "pots": [
                {"amount": amount, "eligible": list(eligible)}
                for amount, eligible in side_pots(collected, live)
            ],
            "to_act": state.to_act,
            "current_bet": state.current_bet,
            "min_raise_to": self.min_raise_to(state),
            "seats": [self._render_seat(p) for p in state.players],
            "history": [
                {
                    "seat": a.seat,
                    "kind": a.kind,
                    "amount": a.amount,
                    "street": a.street.value,
                    "timed_out": a.timed_out,
                }
                for a in state.history
            ],
            "events": {"active": [self._render_play(play) for play in state.plays]},
            # Mordaça: the cap while it holds (the table ties its ribbon and locks the raises)
            "cap": None
            if (cap_amount := self.cap_amount(state)) is None or state.cap is None
            else {"owner": state.cap.owner, "amount": cap_amount, "hand": state.cap.hand},
            "spies": [
                {"spy": mark.spy, "target": mark.target, "both": mark.both} for mark in state.spies
            ],
            "last_hand": self._render_last_hand(state.last_hand),
            "recent_hands": [self._render_hand(h) for h in state.recent_hands],
            "you": None,
        }
        if seat is not None and 0 <= seat < len(state.players):
            view["you"] = self._render_you(state, state.players[seat])
            if self.owes(state, seat):
                self._show_house(state, state.players[seat], view["you"])
            elif state.config.duel is not None and state.peek is not None:
                mine = state.players[state.config.duel.seat]
                if mine.in_hand:  # the boss sees one of my cards, and which one it is
                    view["seats"][mine.seat]["hole"] = [
                        card if i == state.peek else None for i, card in enumerate(mine.hole)
                    ]
        return view

    def _show_house(self, state: PokerState, me: Player, you: dict[str, Any]) -> None:
        """What only the run's player sees: their account, and which card the foe sees."""
        assert state.house is not None
        you["house"] = house.render(
            state.house,
            me.chaos_hand,
            self._playable_now(state, me.seat),
            mine=self._may_ask(state, me.seat),
        )
        you["peeked"] = state.peek
        if self._offered(state):  # one of them is taken before anything else
            you["playable_cards"], you["gag"] = [], None

    def _render_you(self, state: PokerState, me: Player) -> dict[str, Any]:
        spied = None
        mark = next((m for m in state.spies if m.spy == me.seat), None)
        if mark is not None and state.players[mark.target].hole:
            hole = state.players[mark.target].hole
            # ``index``: which of the target's face-down cards it was (the table slides that one).
            # Espiã+ sees them all (``cards``).
            seen = mark.seen or ((*hole,) if mark.both else (hole[mark.card],))
            spied = {
                "seat": mark.target,
                "card": seen[mark.card] if mark.both else seen[0],
                "index": mark.card,
                "both": mark.both,
                "cards": list(seen),
            }
        rank = hand_key((*me.hole, *state.board), me.wild, me.wild2)[0] if me.hole else None
        return {
            "seat": me.seat,
            "hole": list(me.hole),
            "hand_rank": None if rank is None else _CATEGORY_LABELS[rank],
            "chaos_hand": list(me.chaos_hand),
            "needs": [self.card_needs(state, me.seat, i) for i in range(len(me.chaos_hand))],
            "legal": list(self.legal_actions(state, me.seat)),
            "playable_cards": list(self.playable_indices(state, me.seat)),
            "to_call": max(0, min(state.current_bet - me.bet, me.chips)),
            "raise": {
                "min": min(self.min_raise_to(state), me.bet + me.chips),
                "max": me.bet + me.chips
                if (cap := self.cap_amount(state)) is None
                else min(cap, me.bet + me.chips),
            },
            # a Mordaça that may go with my call, raise or all-in now
            "gag": self.gag_index(state, me.seat),
            "spied": spied,
            # Rede: what it gives back if I lose the showdown now (0 without one)
            "net": sum(me.invested * q // 4 for seat, q in state.nets if seat == me.seat),
            "pick": list(me.pick),  # Três cartas+: the two cards to keep one of
            # Raio-X: each card seen, and whether it is still to come (not dealt, burned or drawn)
            "xray": [{"card": code, "coming": i >= state.deck_pos} for i, code in me.xray],
        }

    def _render_seat(self, p: Player) -> dict[str, Any]:
        """Public seat data: never the hole cards (only their count, 3 with Três cartas) nor the
        chaos hand (only its size). The seat's own wild is public."""
        return {
            "seat": p.seat,
            "chips": p.chips,
            "eliminated": p.eliminated,
            "in_hand": p.in_hand,
            "folded": p.folded,
            "all_in": p.all_in,
            "bet": p.bet,
            "invested": p.invested,
            "wild": p.wild,
            "wild2": p.wild2,
            "cards": len(p.hole) if p.in_hand else 0,
            "stats": {
                "hands": p.stats.hands,
                "vpip": p.stats.vpip,
                "pfr": p.stats.pfr,
                "showdowns": p.stats.showdowns,
            },
            "chaos_hand_size": len(p.chaos_hand),
            "chaos_hand": None,
        }

    def _render_last_hand(self, last: HandResult | None) -> dict[str, Any] | None:
        return None if last is None else self._render_hand(last)

    def _render_hand(self, last: HandResult) -> dict[str, Any]:
        return {
            "hand": last.hand_no,
            "board": list(last.board),
            "inverted": last.inverted,
            "shown": [
                {
                    "seat": s.seat,
                    "cards": list(s.cards),
                    "rank": s.category,
                    "best": list(s.best),
                    "wild": s.wild,
                    "wild_as": s.wild_as,
                    "wild2": s.wild2,
                    "wild2_as": s.wild2_as,
                    "stepped": s.stepped,
                    "stepped_rank": s.stepped_rank,
                    "step_sank": s.step_sank,
                }
                for s in last.shown
            ],
            "pots": [
                {
                    "amount": p.amount,
                    "winners": list(p.winners),
                    "eligible": list(p.eligible),
                    "shares": list(p.shares),
                }
                for p in last.pots
            ],
            "deltas": list(last.deltas),
            "eliminated": list(last.eliminated),
            "refunds": [{"seat": seat, "amount": amount} for seat, amount in last.refunds],
        }

    def _render_play(self, play: ChaosPlay) -> dict[str, Any]:
        """A card played this hand, in the shape the table's cartouche reads."""
        return {
            "id": play.card_id,
            "params": {},
            "owner": play.owner,
            "remaining": 1,
            "street": play.street.value,
            "at": play.at,
        }

    def apply_all(self, state: PokerState, actions: Sequence[Action]) -> PokerState:
        """Replay helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state
