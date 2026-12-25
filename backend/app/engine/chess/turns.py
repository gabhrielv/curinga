"""The turn that runs the chess cards (wave 1 spec §12): when a card may be played, what happens
when a turn begins, and how cards reach the hands and the table. It knows cards only by their
hooks (``cards/base.py``) and never names one."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from app.engine.chess.board import BLACK, KINDS, WHITE, color_of, kind_of, square_name, uid_of
from app.engine.chess.cards import CHESS_DECK, ChessCard, Need, Step
from app.engine.chess.cards.base import Glance, drop, update
from app.engine.chess.cards.ground import near, open_squares
from app.engine.chess.movegen import Move, burn, exposed, in_check, keep_shields, legal_moves
from app.engine.chess.state import FOREVER, CardPlay, ChessState, Effect, Offer
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, SeatId
from app.engine.events.catalog import RARITY_WEIGHT, base_id, is_upgraded
from app.engine.events.modes import EventsMode

HAND_START = 2  # cards each side starts with
HAND_EVERY = 5  # and one more at the start of every fifth full move
HAND_MOST = 3  # a card past this is lost
TABLE_STEPS = 50  # the table's chance to draw grows by 1/50 per quiet full move
TABLE_QUIET = 5  # and the first five full moves are always quiet

# Why a card of a hand cannot be played now, by code: the table has words for each.
BLOCKS = (
    "not_your_turn",
    "choosing",
    "second_move",
    "only_a_save",
    "same_card",
    "announced",
    "terrain",
    "already_on",
    "no_choice",
    "over",
)


class Turns:
    def __init__(self, deck: Sequence[ChessCard] = CHESS_DECK) -> None:
        self.deck = tuple(deck)
        self._cards = {card.id: card for card in deck}

    def card(self, card_id: str) -> ChessCard:
        return self._cards[base_id(card_id)]

    # ------------------------------------------------------------------------ questions
    def seat_to_move(self, state: ChessState) -> SeatId:
        return state.colors.index(state.pos.turn)

    def live(self, state: ChessState) -> tuple[Effect, ...]:
        return tuple(e for e in state.effects if e.at <= state.turns)

    def announced(self, state: ChessState) -> tuple[Effect, ...]:
        return tuple(e for e in state.effects if e.at > state.turns)

    def turns_left(self, state: ChessState, effect: Effect) -> int:
        """How many turns of its side the card still lasts; 0 when no turn ends it."""
        if effect.until >= FOREVER:
            return 0
        return (effect.until - max(state.turns, effect.at) + 1) // 2

    def own_kind(self, state: ChessState, piece: int) -> str:
        """What a piece is for good: one a card changed for a time counts as what it was."""
        uid = uid_of(piece)
        for effect in state.effects:
            if uid in effect.uids and effect.data:
                return KINDS[effect.data[effect.uids.index(uid)]]
        return kind_of(piece)

    def mated(self, state: ChessState) -> bool:
        return in_check(state.pos) and not legal_moves(state.pos)

    def needs(self, state: ChessState, seat: SeatId) -> tuple[Need, ...]:
        """What each card of the seat's hand asks for now."""
        return tuple(self._need(state, seat, card_id) for card_id in state.hands[seat])

    def _need(self, state: ChessState, seat: SeatId, card_id: str) -> Need:
        return self.card(card_id).need(state, seat, is_upgraded(card_id))

    def blocked(self, state: ChessState, seat: SeatId, index: int) -> str | None:
        """Why the seat's card cannot be played now, by code; None when it can."""
        return self.refusal(state, seat, state.hands[seat][index])

    def refusal(self, state: ChessState, seat: SeatId, card_id: str) -> str | None:
        """The same for any card, held or not."""
        card = self.card(card_id)
        if self.seat_to_move(state) != seat:
            return "not_your_turn"
        if self.offers(state):
            return "choosing"
        if state.pos.second:
            return "second_move"
        if self.mated(state) and not card.saves:
            return "only_a_save"
        if card.id in state.played:
            return "same_card"
        taken = self._taken(state, card, seat)
        if taken is not None:
            return taken
        if not self._need(state, seat, card_id).possible:
            return "no_choice"
        return card.blocked(state, seat)

    def _taken(self, state: ChessState, card: ChessCard, seat: SeatId) -> str | None:
        """What is on the table already that this card cannot join, by code."""
        if not card.at_once and self.announced(state):
            return "announced"
        live = self.live(state)
        if card.terrain and any(self.card(e.card_id).terrain for e in live):
            return "terrain"
        # a card both sides feel is on for both; the others count by player
        if any(e.card_id == card.id and (not card.at_once or e.owner == seat) for e in live):
            return "already_on"
        return None

    def rescue(self, state: ChessState) -> bool:
        """Can the side to move still leave its checkmate with a card of its hand?"""
        seat = self.seat_to_move(state)
        return any(
            self.card(card_id).saves and self.blocked(state, seat, i) is None
            for i, card_id in enumerate(state.hands[seat])
        )

    # -------------------------------------------------------------------- playing a card
    def play(
        self, state: ChessState, seat: SeatId, index: int, squares: tuple[int, ...] = ()
    ) -> Step:
        hand = state.hands[seat]
        if not 0 <= index < len(hand):
            raise EngineError("CARD_NOT_PLAYABLE", "no such card in this hand")
        reason = self.blocked(state, seat, index)
        if reason is not None:
            raise EngineError("CARD_NOT_PLAYABLE", reason)
        card_id = hand[index]
        card, up = self.card(card_id), is_upgraded(card_id)
        if not card.need(state, seat, up).allows(squares):
            raise EngineError("CARD_NOT_PLAYABLE", "the card does not take those squares")
        rest = (*hand[:index], *hand[index + 1 :])
        hands = (rest, state.hands[1]) if seat == 0 else (state.hands[0], rest)
        state = replace(state, hands=hands, played=(*state.played, card.id))
        at = state.turns if card.at_once else state.turns + 2
        state, facts = self._enter(state, card, seat, at, squares, up)
        return state, (Fact("card_played", {"seat": seat, "card_id": card.id}), *facts)

    def _enter(
        self,
        state: ChessState,
        card: ChessCard,
        owner: SeatId | None,
        at: int,
        squares: tuple[int, ...],
        up: bool = False,
    ) -> Step:
        """The card is on the table: announced, or acting now when its turn is this one."""
        board = state.pos.board
        effect = Effect(
            card_id=card.id,
            owner=owner,
            at=at,
            until=card.until(at, up),
            upgraded=up,
            squares=tuple(sorted(squares)),
            uids=tuple(uid for sq in sorted(squares) if (uid := board[sq] >> 6)),
        )
        play = CardPlay(
            card.id, owner, len(state.history), effect.squares, up, pieces=bool(effect.uids)
        )
        state = replace(state, effects=(*state.effects, effect), plays=(*state.plays, play))
        if at > state.turns:
            where = [square_name(sq) for sq in effect.squares]
            return state, (Fact("card_announced", {"card_id": card.id, "squares": where}),)
        return self._start(state, effect)

    def _start(self, state: ChessState, effect: Effect) -> Step:
        """A card that would give check by itself waits for its side's next turn."""
        rng = Rng.from_state(state.events_rng)
        after, facts = self.card(effect.card_id).start(state, effect, rng)
        if exposed(after.pos) or (in_check(after.pos) and not in_check(state.pos)):
            state, _ = update(state, effect, at=effect.at + 2, until=effect.until + 2)
            return state, ()
        after = replace(after, events_rng=rng.snapshot())
        return after, (Fact("card_started", {"card_id": effect.card_id}), *facts)

    def after_move(self, state: ChessState, seat: SeatId, move: Move) -> Step:
        """What the live cards make of a move that was just played."""
        facts: list[Fact] = []
        for effect in self.live(state):
            if effect in state.effects:
                state, more = self.card(effect.card_id).moved(state, effect, move, seat)
                facts += more
        return self._settle(state), tuple(facts)

    def _settle(self, state: ChessState) -> ChessState:
        """Shields break on pieces that now give check, and the cards that are done leave."""
        if state.pos.shielded:
            state = replace(state, pos=keep_shields(state.pos))
        for effect in self.live(state):
            if self.card(effect.card_id).over(state, effect):
                state = drop(state, effect)
        return state

    # ------------------------------------------------------------------- picking an offer
    def offers(self, state: ChessState) -> tuple[Offer, ...]:
        """What the side to move has to pick from before it moves."""
        return next((e.offers for e in state.effects if e.offers), ())

    def choose(self, state: ChessState, index: int) -> Step:
        effect = next((e for e in state.effects if e.offers), None)
        if effect is None or not 0 <= index < len(effect.offers):
            raise EngineError("ILLEGAL_ACTION", "no such offer")
        return self.card(effect.card_id).chosen(state, effect, index)

    # ------------------------------------------------------------------- the turn begins
    def begin_turn(self, state: ChessState) -> Step:
        """The other side takes its turn, in this order (wave 1 spec §12.3): what has run out
        ends, the live Lava burns this side's pieces, what this side announced starts; a boss's own
        card comes on its turn; and on white's turn the table may draw a card and both hands may
        get one."""
        state = replace(state, turns=state.turns + 1, played=())
        facts: list[Fact] = []
        for effect in state.effects:
            if effect.until <= state.turns:
                state, more = self._end(state, effect)
                facts += more
        state, more = self._burn(state)
        facts += more
        for effect in state.effects:
            if effect.at == state.turns:
                state, more = self._start(state, effect)
                facts += more
        state = self._settle(state)
        state, more = self._boss_rule(state)
        facts += more
        if state.pos.turn == WHITE and state.config.events_mode is not EventsMode.OFF:
            state, more = self._draw(state)
            facts += more
            if state.pos.fullmove % HAND_EVERY == 0:
                state, more = self.deal(state)
                facts += more
        return state, tuple(facts)

    def _end(self, state: ChessState, effect: Effect) -> Step:
        """An end that would put the side that just moved in check waits for the next turn of
        its side, and so does one that gives a check by itself, but for what a wall held back."""
        card = self.card(effect.card_id)
        after, facts = card.end(state, effect)
        new_check = in_check(after.pos) and not in_check(state.pos)
        if exposed(after.pos) or (new_check and not card.uncovers):
            state, _ = update(state, effect, until=effect.until + 2)
            return state, ()
        return drop(after, effect), (Fact("card_ended", {"card_id": effect.card_id}), *facts)

    def _burn(self, state: ChessState) -> Step:
        if not state.pos.lava:
            return state, ()
        board = state.pos.board
        pos, gone = burn(state.pos)
        lost = tuple((color_of(board[sq]), self.own_kind(state, board[sq])) for sq in gone)
        facts = tuple(
            Fact("piece_burned", {"color": color, "piece": kind, "square": sq})
            for sq, (color, kind) in zip(gone, lost, strict=True)
        )
        return replace(state, pos=pos, burned=(*state.burned, *lost)), facts

    # --------------------------------------------------------------- where cards come from
    def deal(self, state: ChessState, count: int = 1, *, foes: bool = True) -> Step:
        """``count`` cards to each side, white's first, by rarity and never one the hand already
        holds; a card past the most a hand holds is lost. A duel says who gets them: its player
        and a boss, which starts with cards of its own instead (``foes`` False)."""
        duel = state.config.duel
        rng = Rng.from_state(state.deal_rng)
        hands = list(state.hands)
        facts: list[Fact] = []
        for _ in range(count):
            for color in (WHITE, BLACK):
                seat = state.colors.index(color)
                if duel is not None and not (seat == duel.seat or (foes and duel.foe_deals)):
                    continue
                most = HAND_MOST if duel is None else duel.most(seat)
                held = {base_id(card_id) for card_id in hands[seat]}
                choices = [card for card in self.deck if card.id not in held]
                kept = len(hands[seat]) < most and bool(choices)
                if kept:
                    hands[seat] = (*hands[seat], pick(rng, choices).id)
                facts.append(Fact("card_dealt", {"seat": seat, "kept": kept}))
        return replace(state, hands=(hands[0], hands[1]), deal_rng=rng.snapshot()), tuple(facts)

    def _draw(self, state: ChessState) -> Step:
        """The table's own card: only one that changes the board for both, with one move of
        warning for each side, none while another is on, and never the same twice running. It
        waits for the Fog too: it draws near the fight, which would tell where the hidden
        pieces are. In a duel it draws nothing."""
        on = any(self.card(e.card_id).board for e in state.effects)
        quiet = state.pos.fullmove <= TABLE_QUIET or state.config.duel is not None
        if quiet or on or state.veils:
            return state, ()
        rng = Rng.from_state(state.events_rng)
        steps = state.chaos_steps + 1
        choices = [c for c in self.deck if c.board and c.id != state.last_drawn]
        found: tuple[ChessCard, tuple[int, ...]] | None = None
        if rng.randbelow(TABLE_STEPS) < steps:
            while choices and found is None:
                card = pick(rng, choices)
                choices.remove(card)
                squares = card.draw(state, rng)
                found = None if squares is None else (card, squares)
        state = replace(state, events_rng=rng.snapshot(), chaos_steps=steps)
        if found is None:
            return state, ()
        card, squares = found
        state = replace(state, chaos_steps=0, last_drawn=card.id)
        return self._enter(state, card, None, state.turns + 2, squares)

    # ------------------------------------------------------------- a boss's own card
    def _boss_rule(self, state: ChessState) -> Step:
        """The card a boss brings every so many moves, at the start of its turn (F4 spec §7). It
        obeys the table like any other and waits for the boss's next turn while it cannot come;
        one that covers squares waits for the Fog too, as the table's own do."""
        rule, duel = state.config.boss_card, state.config.duel
        if rule is None or duel is None or state.pos.fullmove < state.boss_at:
            return state, ()
        boss, card = 1 - duel.seat, self.card(rule.card_id)
        if self.seat_to_move(state) != boss or self._taken(state, card, boss) is not None:
            return state, ()
        if (card.board and state.veils) or not legal_moves(state.pos):
            return state, ()
        rng = Rng.from_state(state.events_rng)
        squares = self._boss_squares(state, card, boss, rng)
        if squares is None:
            return state, ()
        coming = (state.pos.fullmove // rule.every + 1) * rule.every
        state = replace(state, boss_at=coming, events_rng=rng.snapshot())
        at = state.turns if card.at_once else state.turns + 2
        return self._enter(state, card, boss, at, squares)

    def _boss_squares(
        self, state: ChessState, card: ChessCard, boss: SeatId, rng: Rng
    ) -> tuple[int, ...] | None:
        rule, mine = state.config.boss_card, state.colors[1 - boss]
        assert rule is not None
        if rule.where == "king":
            king = state.pos.kings[mine]
            beside = [sq for sq in open_squares(state, beside=mine) if near(sq, king)]
            return (beside[rng.randbelow(len(beside))],) if beside else None
        if rule.where == "best":
            need = card.need(state, boss, False)
            wish = card.reads(Glance(state.pos, state.colors[boss]), need)
            return wish.squares if need.possible and wish is not None else None
        return card.draw(state, rng)


def pick(rng: Rng, cards: Sequence[ChessCard]) -> ChessCard:
    """One card by rarity: 60 for a common, 30 for a rare, 10 for a legendary."""
    left = rng.randbelow(sum(RARITY_WEIGHT[card.rarity] for card in cards))
    for card in cards:
        left -= RARITY_WEIGHT[card.rarity]
        if left < 0:
            return card
    raise ValueError("no card to pick")
