"""Poker (No-Limit Texas Hold'em, 2-6 seats) rules as pure functions over ``PokerState``.

Tournament-standard hands with two simplifications (spec F2 §3.3): no dead button, and every hand
that reaches the showdown is shown. One event turn is one hand; the boundary runs when the next
hand starts, after the eliminations of the last one.
"""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine.catalog import CATALOG
from app.engine.core.context import RuleContext
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.catalog import ActiveEvent, Catalog
from app.engine.events.draft import DraftState, plan_turn, reveal
from app.engine.events.hand import HAND_LIMIT, award, discard_old
from app.engine.events.modes import EventsMode
from app.engine.events.play import play_from_hand, playable_indices
from app.engine.events.scheduler import SchedulerState, boundary
from app.engine.poker.hands import Category, best_five, hand_key, new_deck
from app.engine.poker.pots import side_pots, split, uncalled
from app.engine.poker.state import (
    BOARD_SIZE,
    NEXT_STREET,
    RECENT_HANDS,
    Action,
    ActionKind,
    HandResult,
    Phase,
    Player,
    PokerConfig,
    PokerState,
    PotResult,
    PublicAction,
    ShownHand,
    Street,
    blinds_at,
)

GAME = "poker"
_CATEGORY_LABELS = {category.value: category.label for category in Category}
# Without a hand limit the draft card goes on stake in one of these hands (spec F2 §3.5).
OPEN_DRAFT_HANDS = (10, 20)
_CLIENT_KINDS = frozenset({"fold", "check", "call", "raise", "all_in", "play_card", "discard_card"})


class PokerRules:
    game_id: ClassVar[str] = GAME

    def __init__(self, catalog: Catalog = CATALOG) -> None:
        self.catalog = catalog

    # ------------------------------------------------------------------ setup
    def setup(self, config: PokerConfig, seed: bytes) -> PokerState:
        deck = Rng.from_seed(seed, "deck")
        events = Rng.from_seed(seed, "events")
        draft = Rng.from_seed(seed, "draft")
        secret = Rng.from_seed(seed, "secret")
        button = deck.randbelow(config.seats)  # drawn before the first shuffle
        hands = config.initial_hands or tuple(() for _ in range(config.seats))
        for hand in hands:
            if len(hand) > HAND_LIMIT:
                raise ValueError("a chaos hand holds at most 3 cards")
            for card_id in hand:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a poker card")
        draft_state = DraftState()
        if config.events_mode is EventsMode.DRAFT:
            if config.hand_limit:
                draft_state = DraftState(turn=plan_turn(draft, config.hand_limit))
            else:
                low, high = OPEN_DRAFT_HANDS
                draft_state = DraftState(turn=low + draft.randbelow(high - low + 1))
        state = PokerState(
            config=config,
            phase=Phase.HAND_END,
            hand_no=0,
            button=button,
            players=tuple(
                Player(seat=i, chips=config.starting_chips, chaos_hand=tuple(hands[i]))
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
            scheduler=SchedulerState(pool=self._pool(config)),
            draft=draft_state,
            deck_rng=deck.snapshot(),
            events_rng=events.snapshot(),
            draft_rng=draft.snapshot(),
            secret_rng=secret.snapshot(),
        )
        state, _ = self._run(state)
        return state

    def _pool(self, config: PokerConfig) -> tuple[str, ...]:
        if config.events_mode is EventsMode.OFF:
            return ()
        if config.events_mode is EventsMode.CHOSEN:
            pool: list[str] = []
            for card_id in config.chosen_events:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a poker card")
                if card_id not in pool:
                    pool.append(card_id)
            return tuple(pool)
        return tuple(card.id for card in self.catalog.for_game(GAME))

    # ------------------------------------------------------------ rule values
    def ctx(self, state: PokerState) -> RuleContext:
        return RuleContext(state.scheduler.active, self.catalog)

    def wild_card(self, state: PokerState) -> str | None:
        """The wild board card, once it is on the table."""
        index = state.wild_index
        return state.board[index] if index is not None and index < len(state.board) else None

    def min_raise_to(self, state: PokerState) -> int:
        return state.current_bet + state.min_raise

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _CLIENT_KINDS:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        amount = data.get("amount", 0)
        index = data.get("index", 0)
        for value in (amount, index):
            if isinstance(value, bool) or not isinstance(value, int):
                raise EngineError("ILLEGAL_ACTION", "amount and index must be integers")
        return Action(kind=kind, seat=seat, amount=amount, index=index)  # type: ignore[arg-type]

    def legal_actions(self, state: PokerState, seat: SeatId) -> tuple[str, ...]:
        if not 0 <= seat < len(state.players):
            return ()
        me = state.players[seat]
        if state.phase is Phase.DISCARDING:
            return ("discard_card",) if me.pending_discard else ()
        if state.phase is not Phase.BETTING:
            return ()
        kinds: list[str] = []
        if state.to_act == seat:
            kinds += ["fold", "call" if state.current_bet > me.bet else "check"]
            if self._can_raise(state, me):
                if me.bet + me.chips >= self.min_raise_to(state):
                    kinds.append("raise")
                kinds.append("all_in")
        if self.playable_indices(state, seat):
            kinds.append("play_card")
        return tuple(kinds)

    def decision_key(self, state: PokerState, seat: SeatId) -> Hashable:
        if state.phase is Phase.BETTING and state.to_act != seat:
            # Off turn I can only play a chaos card: another seat acting must not make it stale.
            return (state.phase, state.hand_no, state.players[seat])
        return (
            state.phase,
            state.hand_no,
            state.street,
            state.to_act,
            state.current_bet,
            state.min_raise,
            state.players[seat],
        )

    def pending_seats(self, state: PokerState) -> tuple[SeatId, ...]:
        if state.phase is Phase.BETTING and state.to_act is not None:
            return (state.to_act,)
        if state.phase is Phase.DISCARDING:
            return tuple(p.seat for p in state.players if p.pending_discard)
        return ()

    def _can_raise(self, state: PokerState, me: Player) -> bool:
        """Raising needs chips beyond the call, someone left to answer, and an open action.
        Tournament rule (TDA): a seat that already acted may raise again only when what it faces
        since it acted (its bet is the level it matched) adds up to at least a full raise, so one
        short all-in does not reopen the action but several that add up to a full raise do."""
        others = any(p.seat != me.seat and p.in_hand and p.chips > 0 for p in state.players)
        open_action = not me.acted or state.current_bet - me.bet >= state.min_raise
        return open_action and others and me.bet + me.chips > state.current_bet

    def _cards_playable_now(self, state: PokerState, seat: SeatId) -> bool:
        """Poker timing for chaos cards: any time during a hand (spec F2 §3.5), except in the
        last hand of a limited match, where a played card would never activate."""
        cfg = state.config
        return (
            state.phase is Phase.BETTING
            and not state.players[seat].eliminated
            and cfg.events_mode is not EventsMode.OFF
            and not (cfg.hand_limit and state.hand_no >= cfg.hand_limit)
        )

    def playable_indices(self, state: PokerState, seat: SeatId) -> tuple[int, ...]:
        if not self._cards_playable_now(state, seat):
            return ()
        return playable_indices(
            state.players[seat].chaos_hand,
            game=GAME,
            owner=seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
        )

    def apply(self, state: PokerState, action: Action) -> Transition[PokerState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if not 0 <= action.seat < len(state.players):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        if action.kind == "timeout":
            action = self._timeout_action(state, action.seat)
        handler = {
            "fold": self._fold,
            "check": self._check,
            "call": self._call,
            "raise": self._raise,
            "all_in": self._all_in,
            "play_card": self._play_card,
            "discard_card": self._discard,
        }.get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        new_state, facts = handler(state, action)
        public = (f.name for f in facts if f.public)  # triggers only ever see public facts
        new_state = replace(new_state, hand_facts=(*new_state.hand_facts, *public))
        if new_state.phase is Phase.HAND_END:
            new_state, more = self._run(new_state)
            facts = [*facts, *more]
        return Transition(new_state, tuple(facts))

    def _timeout_action(self, state: PokerState, seat: SeatId) -> Action:
        me = state.players[seat]
        if state.phase is Phase.BETTING and state.to_act == seat:
            kind: ActionKind = "check" if state.current_bet == me.bet else "fold"
            return Action(kind, seat, timed_out=True)
        if state.phase is Phase.DISCARDING and me.pending_discard:
            return Action("discard_card", seat, index=0)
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
        state = self._put(state, me.seat, total, voluntary=True)
        state = self._log(state, me.seat, "call")
        fact = Fact("poker_action", {"seat": me.seat, "kind": "call", "amount": total})
        return self._advance(state, me.seat, fact)

    def _raise(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if "raise" not in self.legal_actions(state, me.seat):
            raise EngineError("ILLEGAL_ACTION", "you cannot raise now")
        low, high = self.min_raise_to(state), me.bet + me.chips
        if not low <= action.amount <= high:
            raise EngineError("ILLEGAL_ACTION", f"raise to between {low} and {high}")
        return self._raise_to(state, me, action.amount)

    def _all_in(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = self._actor(state, action.seat)
        if "all_in" not in self.legal_actions(state, me.seat):
            raise EngineError("ILLEGAL_ACTION", "going all-in would not raise: call instead")
        return self._raise_to(state, me, me.bet + me.chips)

    def _raise_to(self, state: PokerState, me: Player, total: int) -> tuple[PokerState, list[Fact]]:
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
        return self._advance(state, me.seat, fact)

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
        wild = self.wild_card(state)
        live = [p for p in state.players if p.in_hand]
        values = {p.seat: best_five((*p.hole, *state.board), wild) for p in live}
        awards = {p.seat: 0 for p in state.players}
        results: list[PotResult] = []
        facts: list[Fact] = [Fact("showdown", {"seats": [p.seat for p in live]})]
        invested = {p.seat: p.invested for p in state.players}
        for amount, eligible in side_pots(invested, [p.seat for p in live]):
            keys = {seat: values[seat].key for seat in eligible}
            target = min(keys.values()) if state.inverted else max(keys.values())
            winners = tuple(seat for seat in eligible if keys[seat] == target)
            paid = split(amount, winners, state.button, len(state.players))
            for seat, chips in paid.items():
                awards[seat] += chips
            results.append(PotResult(amount, winners, eligible, tuple(paid[w] for w in winners)))
            for seat in winners:
                facts.append(Fact("pot_won", {"seat": seat, "amount": amount, "showdown": True}))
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
            ShownHand(p.seat, p.hole, values[p.seat].category.label, values[p.seat].best)
            for p in live
        )
        state, more = self._end_hand(state, tuple(results), shown)
        return state, facts + more

    def _end_hand(
        self, state: PokerState, pots: tuple[PotResult, ...], shown: tuple[ShownHand, ...]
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
        wild = state.wild_index if self.wild_card(state) is not None else None
        result = HandResult(
            hand_no=state.hand_no,
            board=state.board,
            wild_index=wild,
            inverted=state.inverted,
            shown=shown,
            pots=pots,
            deltas=deltas,
            eliminated=tuple(out),
        )
        state = replace(
            state,
            players=tuple(players),
            to_act=None,
            last_hand=result,
            recent_hands=(*state.recent_hands, result)[-RECENT_HANDS:],
        )
        facts.append(Fact("hand_over", {"hand": state.hand_no, "deltas": list(deltas)}))
        alive = sum(1 for p in state.players if not p.eliminated)
        limit = state.config.hand_limit
        if alive <= 1 or (limit and state.hand_no >= limit):
            return self._end_match(state, facts)
        return replace(state, phase=Phase.HAND_END), facts

    def _end_match(self, state: PokerState, facts: list[Fact]) -> tuple[PokerState, list[Fact]]:
        winners = self._winners(state)
        facts.append(Fact("match_over", {"winners": list(winners)}))
        awards: list[tuple[SeatId, str]] = []
        stake = state.draft.stake
        if stake is not None:
            for seat in winners:
                me = state.players[seat]
                hand, must_discard = award(me.chaos_hand, stake)
                state = self._set(state, replace(me, chaos_hand=hand, pending_discard=must_discard))
                awards.append((seat, stake))
                facts.append(Fact("draft_awarded", {"seat": seat, "card_id": stake}))
        pending = any(p.pending_discard for p in state.players)
        state = replace(
            state, draft_awards=tuple(awards), phase=Phase.DISCARDING if pending else Phase.OVER
        )
        return state, facts

    def _winners(self, state: PokerState) -> tuple[SeatId, ...]:
        best = max(p.chips for p in state.players)
        return tuple(p.seat for p in state.players if p.chips == best)

    # ------------------------------------------------------------ chaos cards
    def _play_card(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = state.players[action.seat]
        if not self._cards_playable_now(state, action.seat):
            raise EngineError("CARD_NOT_PLAYABLE", "chaos cards cannot be played now")
        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        scheduler, rest, facts = play_from_hand(
            me.chaos_hand,
            action.index,
            game=GAME,
            owner=action.seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
            rng=live,
            secret_rng=secret,
        )
        state = replace(
            self._set(state, replace(me, chaos_hand=rest)),
            scheduler=scheduler,
            events_rng=live.snapshot(),
            secret_rng=secret.snapshot(),
        )
        return state, list(facts)

    def _discard(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
        me = state.players[action.seat]
        if state.phase is not Phase.DISCARDING or not me.pending_discard:
            raise EngineError("NOT_YOUR_TURN", "no discard pending")
        hand = discard_old(me.chaos_hand, action.index)
        state = self._set(state, replace(me, chaos_hand=hand, pending_discard=False))
        if not any(p.pending_discard for p in state.players):
            state = replace(state, phase=Phase.OVER)
        return state, [Fact("card_discarded", {"seat": action.seat, "index": action.index})]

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

        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        last = bool(cfg.hand_limit) and hand_no >= cfg.hand_limit
        result = boundary(
            state.scheduler,
            [Fact(name) for name in state.hand_facts],
            self.catalog,
            live,
            secret,
            draw=not last,  # an announcement in the last hand could never activate
        )
        state = replace(state, scheduler=result.state, secret_rng=secret.snapshot())
        for event in result.expired:
            card = self.catalog.get(event.card_id)
            if card.on_expire is not None:
                state = card.on_expire(state, event)
        for event in result.activated:
            card = self.catalog.get(event.card_id)
            if card.on_activate is not None:
                state = card.on_activate(state, event)
        facts += result.facts
        if state.draft.turn and state.draft.stake is None and result.state.turn == state.draft.turn:
            draft_rng = Rng.from_state(state.draft_rng)
            stake = reveal(draft_rng, [c.id for c in self.catalog.for_game(GAME)])
            state = replace(
                state, draft=replace(state.draft, stake=stake), draft_rng=draft_rng.snapshot()
            )
            facts.append(Fact("draft_revealed", {"card_id": stake}))
        state = replace(state, events_rng=live.snapshot())

        alive = [p.seat for p in state.players if not p.eliminated]
        button = state.button if hand_no == 1 else self._next_alive(state, state.button)
        # Heads-up the button posts the small blind; otherwise the next seat does.
        sb = button if len(alive) == 2 else self._next_alive(state, button)
        bb = self._next_alive(state, sb)

        deck_rng = Rng.from_state(state.deck_rng)
        deck = tuple(deck_rng.shuffled(new_deck()))
        level = (hand_no - 1) // cfg.hands_per_level
        ctx = self.ctx(state)
        small, big = ctx.transform("poker.blinds", blinds_at(level))
        wild_index = ctx.transform("poker.wild_board_index", None)
        inverted = ctx.transform("poker.showdown_order", "high") == "low"

        order = [(button + step) % cfg.seats for step in range(1, cfg.seats + 1)]
        order = [seat for seat in order if seat in alive]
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
            wild_index=wild_index,
            inverted=inverted,
            hand_start_chips=tuple(p.chips for p in players),
            history=(),
            hand_facts=(),
            deck_rng=deck_rng.snapshot(),
        )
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
        """Final result once the match is over. ``data["hands"]`` is SERVER-INTERNAL (the
        platform strips it, as for the 21)."""
        if state.phase is not Phase.OVER:
            return None
        return Outcome(
            winners=self._winners(state),
            scores={p.seat: p.chips for p in state.players},
            data={
                "draft_awards": [[seat, card] for seat, card in state.draft_awards],
                "hands": {str(p.seat): list(p.chaos_hand) for p in state.players},
            },
        )

    # ------------------------------------------------------------------ views
    def view(self, state: PokerState, seat: SeatId | None) -> View:
        return self._render(state, seat, full=False)

    def replay_view(self, state: PokerState) -> View:
        return self._render(state, None, full=True)

    def _render(self, state: PokerState, seat: SeatId | None, *, full: bool) -> View:
        cfg = state.config
        level = (max(state.hand_no, 1) - 1) // cfg.hands_per_level
        wild = self.wild_card(state)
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
                "doubled": state.blinds != blinds_at(level),
                "next_level_in": cfg.hands_per_level
                - (max(state.hand_no, 1) - 1) % cfg.hands_per_level,
            },
            "button": state.button,
            "small_blind": state.sb_seat,
            "big_blind": state.bb_seat,
            "street": state.street.value,
            "board": list(state.board),
            "wild_index": state.wild_index if (full or wild is not None) else None,
            "inverted": state.inverted,
            "pot": sum(p.invested for p in state.players),
            "pots": [
                {"amount": amount, "eligible": list(eligible)}
                for amount, eligible in side_pots(collected, live)
            ],
            "to_act": state.to_act,
            "current_bet": state.current_bet,
            "min_raise_to": self.min_raise_to(state),
            "seats": [self._render_seat(p, full) for p in state.players],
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
            "events": {
                "active": [self._render_event(e, full) for e in state.scheduler.active],
                "pending": [self._render_event(e, full) for e in state.scheduler.pending],
            },
            "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
            "spy": None
            if state.spy is None
            else {"spy": state.spy.spy, "target": state.spy.target}
            | ({"card": state.spy.card} if full else {}),
            "last_hand": self._render_last_hand(state.last_hand),
            "recent_hands": [self._render_hand(h) for h in state.recent_hands],
            "you": None,
        }
        if seat is not None and 0 <= seat < len(state.players):
            view["you"] = self._render_you(state, state.players[seat], wild)
        return view

    def _render_you(self, state: PokerState, me: Player, wild: str | None) -> dict[str, Any]:
        spied = None
        spy = state.spy
        if spy is not None and spy.spy == me.seat and state.players[spy.target].hole:
            spied = {"seat": spy.target, "card": state.players[spy.target].hole[spy.card]}
        rank = hand_key((*me.hole, *state.board), wild)[0] if me.hole else None
        return {
            "seat": me.seat,
            "hole": list(me.hole),
            "hand_rank": None if rank is None else _CATEGORY_LABELS[rank],
            "chaos_hand": list(me.chaos_hand),
            "legal": list(self.legal_actions(state, me.seat)),
            "playable_cards": list(self.playable_indices(state, me.seat)),
            "to_call": max(0, min(state.current_bet - me.bet, me.chips)),
            "raise": {
                "min": min(self.min_raise_to(state), me.bet + me.chips),
                "max": me.bet + me.chips,
            },
            "spied": spied,
        }

    def _render_seat(self, p: Player, full: bool) -> dict[str, Any]:
        """Public seat data: never the hole cards (only their count) nor the chaos hand."""
        out: dict[str, Any] = {
            "seat": p.seat,
            "chips": p.chips,
            "eliminated": p.eliminated,
            "in_hand": p.in_hand,
            "folded": p.folded,
            "all_in": p.all_in,
            "bet": p.bet,
            "cards": len(p.hole) if p.in_hand else 0,
            "stats": {
                "hands": p.stats.hands,
                "vpip": p.stats.vpip,
                "pfr": p.stats.pfr,
                "showdowns": p.stats.showdowns,
            },
            "chaos_hand_size": len(p.chaos_hand),
            "chaos_hand": None,
            "pending_discard": p.pending_discard,
        }
        if full:
            out["hole"] = list(p.hole)
        return out

    def _render_last_hand(self, last: HandResult | None) -> dict[str, Any] | None:
        return None if last is None else self._render_hand(last)

    def _render_hand(self, last: HandResult) -> dict[str, Any]:
        return {
            "hand": last.hand_no,
            "board": list(last.board),
            "wild_index": last.wild_index,
            "inverted": last.inverted,
            "shown": [
                {"seat": s.seat, "cards": list(s.cards), "rank": s.category, "best": list(s.best)}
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
        }

    def _render_event(self, event: ActiveEvent, full: bool) -> dict[str, Any]:
        out = {
            "id": event.card_id,
            "params": dict(event.params),
            "owner": event.owner,
            "remaining": event.remaining,
        }
        if full:
            out["secret"] = dict(event.secret)
        return out

    def apply_all(self, state: PokerState, actions: Sequence[Action]) -> PokerState:
        """Replay helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state
