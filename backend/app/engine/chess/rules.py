"""Chess rules as pure functions over ``ChessState`` (spec F3 §3, §5; wave 1 spec §12).

Two seats; the seat that plays white is drawn from the seed in the first match and alternates in
rematches (the service passes it). The server measures each move's time and writes it into the
action; the engine only subtracts it and adds the increment. The turn that runs the chaos cards is
``turns.py``, and what each seat sees of a match is ``view.py``.
"""

from __future__ import annotations

from collections.abc import Callable, Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine import house
from app.engine.chess.board import (
    AMAZON_PROMOTIONS,
    BLACK,
    VALUES,
    WHITE,
    Position,
    color_of,
    kind_of,
    shape_of,
    square,
    square_name,
    start,
)
from app.engine.chess.cards import CHESS_DECK, ChessCard
from app.engine.chess.endings import can_mate, insufficient
from app.engine.chess.movegen import (
    CAPTURE,
    CASTLE,
    EN_PASSANT,
    KNOCK,
    Move,
    attacks_from,
    in_check,
    legal_moves,
    make,
)
from app.engine.chess.openings import opening_at
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase, Ply, Result
from app.engine.chess.turns import HAND_START, Turns
from app.engine.chess.view import view
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.modes import EventsMode

GAME = "chess"
Step = tuple[ChessState, list[Fact]]
Handler = Callable[[ChessState, Action], Step]
FIFTY_MOVES = 100  # plies without a capture or a pawn move
_CLIENT_KINDS = frozenset(
    {
        "move",
        "play_card",
        "choose",
        "end_turn",
        "resign",
        "offer_draw",
        "accept_draw",
        "takeback",
        *house.HOUSE_ACTIONS,
    }
)
STEP_POINTS = 4  # captured points that make a step of a run's ruler


def fork_targets(pos: Position, sq: int) -> tuple[int, ...]:
    """The squares the piece on ``sq`` forks: two or more enemy pieces worth more than it, or
    the king and one more piece (spec F3 §6.5). Empty when it is no fork. A shielded piece cannot
    be taken, so it is no target."""
    board = pos.board
    me = board[sq]
    value = VALUES[kind_of(me)]
    targets = sorted(
        t
        for t in {*attacks_from(pos, sq)} - pos.shielded
        if board[t] and color_of(board[t]) != color_of(me)
    )
    king = any(kind_of(board[t]) == "k" for t in targets)
    greater = [t for t in targets if kind_of(board[t]) != "k" and VALUES[kind_of(board[t])] > value]
    if len(greater) >= 2 or (king and len(targets) >= 2):
        return tuple(targets)
    return ()


def disambiguation(pos: Position, move: Move, legal: Sequence[Move]) -> str:
    """The file, rank or both that tell this piece apart from another of the same kind that
    could also play to the same square (standard algebraic notation)."""
    me = pos.board[move.frm]
    if kind_of(me) in "pk":
        return ""
    rivals = [
        m.frm
        for m in legal
        if m.to == move.to and m.frm != move.frm and shape_of(pos.board[m.frm]) == shape_of(me)
    ]
    if not rivals:
        return ""
    name = square_name(move.frm)
    if all(r % 8 != move.frm % 8 for r in rivals):
        return name[0]
    if all(r // 8 != move.frm // 8 for r in rivals):
        return name[1]
    return name


class ChessRules:
    game_id: ClassVar[str] = GAME
    client_kinds: ClassVar[frozenset[str]] = _CLIENT_KINDS

    def __init__(self, deck: Sequence[ChessCard] = CHESS_DECK) -> None:
        self.turns = Turns(deck)

    # ------------------------------------------------------------------ setup
    def setup(self, config: ChessConfig, seed: bytes) -> ChessState:
        drawn = Rng.from_seed(seed, "deck").randbelow(2)
        white = drawn if config.white is None else config.white
        account = None
        hands: tuple[tuple[str, ...], tuple[str, ...]] = ((), ())
        if config.duel is not None:
            duel, rarities = config.duel, {card.id: card.rarity for card in self.turns.deck}
            account, gifts = house.open_account(duel.terms, seed, rarities)
            theirs = house.foe_hand(duel, rarities, Rng.from_seed(seed, "foes"))
            hands = (gifts, theirs) if duel.seat == 0 else (theirs, gifts)
        state = ChessState(
            config=config,
            phase=Phase.PLAYING,
            pos=start(),
            colors=(WHITE, BLACK) if white == 0 else (BLACK, WHITE),
            clocks=(config.clock_ms, config.clock_ms),
            history=(),
            seen=(),
            hands=hands,
            events_rng=Rng.from_seed(seed, "events").snapshot(),
            deal_rng=Rng.from_seed(seed, "draft").snapshot(),
            house=account,
            boss_at=config.boss_card.every if config.boss_card else 0,
        )
        if config.events_mode is not EventsMode.OFF:
            state, _ = self.turns.deal(state, HAND_START, foes=config.duel is None)
        return self._mark_turn(replace(state, seen=(self._key(state),)))

    def _mark_turn(self, state: ChessState) -> ChessState:
        """A takeback goes back to the start of the player's turn, before its cards."""
        if self.seat_to_move(state) not in state.config.takeback_seats:
            return replace(state, began=None)
        return replace(state, began=replace(state, began=None, undo=None))

    def _key(self, state: ChessState) -> tuple[object, ...]:
        """What makes two positions "the same" for repetition: the pieces (with their kind, not
        their ids), the side to move and its second move, castling, en passant, the ground, the
        pieces the Ice holds or a shield covers, the promotions, and the cards with their turns."""
        pos = state.pos
        return (
            tuple(shape_of(p) for p in pos.board),
            pos.turn,
            pos.second,
            pos.castling,
            pos.ep,
            tuple(sorted(pos.ice)),
            tuple(sorted(pos.lava)),
            tuple(sorted(pos.locked)),
            tuple(sorted(pos.walls)),
            tuple(sorted(pos.shielded)),
            pos.promo_rows,
            pos.early,
            pos.promotions,
            tuple((e.card_id, e.owner, self.turns.turns_left(state, e)) for e in state.effects),
        )

    # ------------------------------------------------------------- questions
    def seat_to_move(self, state: ChessState) -> SeatId:
        return state.colors.index(state.pos.turn)

    def saving(self, state: ChessState) -> bool:
        """The side to move is in checkmate, and only a card of its hand takes it out."""
        return state.phase is Phase.PLAYING and self.turns.mated(state)

    def legal_moves(self, state: ChessState, seat: SeatId) -> list[Move]:
        """My moves now: none off turn, nor while an offer waits (first the choice)."""
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            return []
        if self.turns.offers(state) or self.offered(state, seat):
            return []
        return legal_moves(state.pos)

    def can_take_back(self, state: ChessState, seat: SeatId) -> bool:
        return (
            state.phase is Phase.PLAYING
            and seat in state.config.takeback_seats
            and seat not in state.takebacks_used
            and state.undo is not None
            and self.seat_to_move(state) == seat
        )

    def playable_indices(self, state: ChessState, seat: SeatId) -> tuple[int, ...]:
        if state.phase is not Phase.PLAYING:
            return ()
        hand = range(len(state.hands[seat]))
        return tuple(i for i in hand if self.blocked(state, seat, i) is None)

    def blocked(self, state: ChessState, seat: SeatId, index: int) -> str | None:
        """Why the seat's card cannot be played now, by code; None when it can."""
        return "choosing" if self.offered(state, seat) else self.turns.blocked(state, seat, index)

    # ------------------------------------------------------- the house (a run's fight)
    def owes(self, state: ChessState, seat: SeatId | None) -> bool:
        """Is this the seat of the run's player, the one with an account?"""
        duel = state.config.duel
        return duel is not None and seat == duel.seat

    def offered(self, state: ChessState, seat: SeatId) -> bool:
        """The house shows the seat its cards, and one of them must be taken first."""
        return state.house is not None and bool(state.house.offer) and self.owes(state, seat)

    def may_ask(self, state: ChessState, seat: SeatId) -> bool:
        """The house lends to the duel's player alone, before a move: not between the two of a
        Pressa, nor while another choice waits, nor in a checkmate, which only a card already in
        hand may leave."""
        return (
            self.owes(state, seat)
            and state.phase is Phase.PLAYING
            and self.seat_to_move(state) == seat
            and not state.pos.second
            and not self.turns.offers(state)
            and not self.turns.mated(state)
        )

    def playable_now(self, state: ChessState, seat: SeatId) -> house.Playable:
        return lambda card_id: self.turns.refusal(state, seat, card_id) is None

    def _house_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if state.house is None or not self.may_ask(state, seat):
            return ()
        return house.legal(state.house, state.hands[seat], self.playable_now(state, seat))

    def _use_house(self, state: ChessState, action: Action) -> Step:
        seat = action.seat
        if state.house is None or not self.owes(state, seat):
            raise EngineError("ILLEGAL_ACTION", "the house lends nothing here")
        self._my_turn(state, seat)
        if not self.may_ask(state, seat):
            raise EngineError("ILLEGAL_ACTION", "cards are asked for before a move")
        account, hand, facts = house.act(
            state.house,
            action.kind,
            state.hands[seat],
            self.playable_now(state, seat),
            index=action.index,
            pay=action.pay,
        )
        if action.kind == "take_card":
            state = _lent(state, seat, hand[-1])
        return replace(state, house=account), list(facts)

    def _account_for_captures(self, state: ChessState, seat: SeatId) -> Step:
        """Every four points of the pieces the run's player took are a step of the ruler. What
        the Lava burns is nobody's."""
        if state.house is None or not self.owes(state, seat):
            return state, []
        points = sum(
            VALUES[taken]
            for ply in state.history
            if ply.color == state.colors[seat]
            for taken in (ply.capture, ply.knocked)
            if taken
        )
        account, facts = house.advance(state.house, points // STEP_POINTS)
        return replace(state, house=account), list(facts)

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in self.client_kinds:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        index = data.get("index", 0)
        if isinstance(index, bool) or not isinstance(index, int):
            raise EngineError("ILLEGAL_ACTION", "index must be an integer")
        frm = to = -1
        promotion = ""
        if kind == "move":
            try:
                frm, to = square(str(data.get("from"))), square(str(data.get("to")))
            except ValueError as exc:
                raise EngineError("ILLEGAL_ACTION", "from and to must be squares") from exc
            promotion = data.get("promotion") or ""
            if not isinstance(promotion, str) or (promotion and promotion not in AMAZON_PROMOTIONS):
                raise EngineError("ILLEGAL_ACTION", "unknown promotion")
        names = data.get("squares", [])
        if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
            raise EngineError("ILLEGAL_ACTION", "squares must be a list of squares")
        try:
            squares = tuple(square(name) for name in names)
        except ValueError as exc:
            raise EngineError("ILLEGAL_ACTION", "squares must be a list of squares") from exc
        pay = data.get("pay", "debt")
        if not isinstance(pay, str):
            raise EngineError("ILLEGAL_ACTION", "pay must be a string")
        return Action(kind, seat, frm, to, promotion, index, squares, pay)  # type: ignore[arg-type]

    def legal_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if seat not in (0, 1) or state.phase is not Phase.PLAYING:
            return ()
        mine = self.seat_to_move(state) == seat
        if self.saving(state):
            return ("play_card", "resign") if mine else ("resign",)
        if mine and self.turns.offers(state):  # first the choice
            return ("choose", "resign")
        asks = self._house_actions(state, seat)
        if self.offered(state, seat):
            return (*asks, "resign")
        kinds: list[str] = []
        if mine and self.legal_moves(state, seat):
            kinds.append("move")
        if mine and state.pos.second:
            kinds.append("end_turn")
        if self.playable_indices(state, seat):
            kinds.append("play_card")
        if self.can_take_back(state, seat):
            kinds.append("takeback")
        if state.config.draw_offers:
            if mine and state.draw_offer is None:
                kinds.append("offer_draw")
            if state.draw_offer == 1 - seat:
                kinds.append("accept_draw")
        return (*kinds, *asks, "resign")

    def decision_key(self, state: ChessState, seat: SeatId) -> Hashable:
        return (
            state.phase,
            len(state.history),
            state.draw_offer,
            state.hands[seat],
            state.takebacks_used,
            state.turns,
            len(state.plays),
            self.turns.offers(state),
            state.house if self.owes(state, seat) else None,
        )

    def pending_seats(self, state: ChessState) -> tuple[SeatId, ...]:
        if state.phase is Phase.PLAYING:
            return (self.seat_to_move(state),)
        return ()

    def apply(self, state: ChessState, action: Action) -> Transition[ChessState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if action.seat not in (0, 1):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        free = action.kind == "resign" or action.kind in house.HOUSE_ACTIONS
        if self.offered(state, action.seat) and action.kind in _CLIENT_KINDS and not free:
            raise EngineError("ILLEGAL_ACTION", "take one of the cards on offer first")
        handler = self._handlers().get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        state, facts = handler(state, action)
        return Transition(state, tuple(facts))

    def _handlers(self) -> dict[str, Handler]:
        return {
            "move": self._move,
            "play_card": self._play_card,
            "choose": self._choose,
            "end_turn": self._end_turn,
            "resign": self._resign,
            "offer_draw": self._offer_draw,
            "accept_draw": self._accept_draw,
            "takeback": self._takeback,
            "flag": self._flag,
            "forfeit": self._forfeit,
            **dict.fromkeys(house.HOUSE_ACTIONS, self._use_house),
        }

    def _my_turn(self, state: ChessState, seat: SeatId) -> None:
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            raise EngineError("NOT_YOUR_TURN", "it is not your turn")

    def _not_choosing(self, state: ChessState) -> None:
        if self.turns.offers(state):
            raise EngineError("ILLEGAL_ACTION", "choose one of the offers first")

    def _not_saving(self, state: ChessState) -> None:
        if self.saving(state):
            raise EngineError("ILLEGAL_ACTION", "only a card that saves, or resigning")

    # ------------------------------------------------------------------ moves
    def _move(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        self._not_choosing(state)
        legal = self.legal_moves(state, action.seat)
        options = [m for m in legal if m.frm == action.frm and m.to == action.to]
        if not options:
            raise EngineError("ILLEGAL_ACTION", "that move is not legal")
        if any(m.promotion for m in options):
            options = [m for m in options if m.promotion == action.promotion]
            if not options:
                raise EngineError("ILLEGAL_ACTION", "choose a legal promotion")
        move = options[0]
        seat, cfg = action.seat, state.config
        clocks = state.clocks
        if cfg.clock_ms:
            if action.elapsed_ms < 0:
                raise EngineError("ILLEGAL_ACTION", "elapsed time cannot be negative")
            left = state.clocks[seat] - action.elapsed_ms
            if left < 0:  # the move came after the flag fell: it does not count
                return self._time_out(state, seat)
            clocks = self._set_clock(state, seat, left + cfg.increment_ms)
        pos = state.pos
        mover = pos.board[move.frm]
        captured = pos.board[move.to]
        if move.flags & EN_PASSANT:
            captured = pos.board[move.to + (8 if pos.turn == WHITE else -8)]
        knocked = pos.board[move.lands] if move.flags & KNOCK else 0
        nxt = make(pos, move)
        check = in_check(nxt)
        replies = legal_moves(nxt)
        castle = ""
        if move.flags & CASTLE:
            castle = "O-O" if move.to % 8 == 6 else "O-O-O"
        ply = Ply(
            color=pos.turn,
            piece=kind_of(mover),
            frm=move.frm,
            to=move.to,
            lands=move.lands,
            board=nxt.board,
            capture=self.turns.own_kind(state, captured)
            if move.flags & CAPTURE and captured
            else "",
            promotion=move.promotion,
            castle=castle,
            hint=disambiguation(pos, move, legal),
            check=check,
            mate=check and not replies,
            fork=fork_targets(nxt, move.lands),
            knocked=self.turns.own_kind(state, knocked) if knocked else "",
        )
        facts: list[Fact] = [
            Fact(
                "piece_moved",
                {
                    "seat": seat,
                    "piece": ply.piece,
                    "from": square_name(move.frm),
                    "to": square_name(move.lands),
                },
            )
        ]
        for taken in (ply.capture, ply.knocked):
            if taken:
                facts.append(Fact("piece_captured", {"seat": seat, "piece": taken}))
        if check:
            facts.append(Fact("check", {"seat": seat}))
        named = opening_at(nxt)
        state = replace(
            state,
            pos=nxt,
            clocks=clocks,
            history=(*state.history, ply),
            draw_offer=state.draw_offer if state.draw_offer == seat else None,
            opening=named if named is not None else state.opening,
        )
        state, steps = self._account_for_captures(state, seat)
        state, more, result = self._after_move(state, seat, move)
        facts += [*steps, *more]
        if result is not None:
            state, more = self._end_match(state, result)
            facts += more
        return state, facts

    def _after_move(
        self, state: ChessState, seat: SeatId, move: Move
    ) -> tuple[ChessState, list[Fact], Result | None]:
        """What the chaos makes of the move, and how the match stands when the other side's turn
        begins."""
        state, moved = self.turns.after_move(state, seat, move)
        if self.seat_to_move(state) == seat:  # a second move: nothing begins yet
            state = replace(
                state, undo=self._undo(state, seat), seen=(*state.seen, self._key(state))
            )
            return state, list(moved), None
        state, begun, result = self._begin_turn(state, seat)
        return state, [*moved, *begun], result

    def _undo(self, state: ChessState, seat: SeatId) -> ChessState | None:
        return state.began if seat in state.config.takeback_seats else state.undo

    def _begin_turn(
        self, state: ChessState, seat: SeatId
    ) -> tuple[ChessState, list[Fact], Result | None]:
        """``seat`` is done. The match is judged once the other side's turn has begun: the turn
        may lift a wall that held a mate back, or burn the piece that was to answer it."""
        if state.house is not None and self.owes(state, seat):
            state = replace(state, house=house.beat(state.house))
        state, facts = self.turns.begin_turn(replace(state, undo=self._undo(state, seat)))
        state = replace(state, seen=(*state.seen, self._key(state)))
        result = self._status(state)
        last = replace(state.history[-1], mate=result is not None and result.reason == "checkmate")
        state = self._mark_turn(replace(state, history=(*state.history[:-1], last)))
        return state, list(facts), result

    def _end_turn(self, state: ChessState, action: Action) -> Step:
        """The second move of a Pressa is left out. The clock paid its increment at the first."""
        self._my_turn(state, action.seat)
        pos, seat = state.pos, action.seat
        if not pos.second:
            raise EngineError("ILLEGAL_ACTION", "there is no second move to leave out")
        if state.config.clock_ms:
            left = state.clocks[seat] - max(0, action.elapsed_ms)
            if left < 0:
                return self._time_out(state, seat)
            state = replace(state, clocks=self._set_clock(state, seat, left))
        pos = replace(
            pos,
            turn=1 - pos.turn,
            ep=_passed_over(state.history[-1]),
            fullmove=pos.fullmove + (pos.turn == BLACK),
            second=0,
        )
        state, facts, result = self._begin_turn(replace(state, pos=pos), seat)
        if result is not None:
            state, more = self._end_match(state, result)
            facts += more
        return state, facts

    def _set_clock(self, state: ChessState, seat: SeatId, value: int) -> tuple[int, int]:
        return (value, state.clocks[1]) if seat == 0 else (state.clocks[0], value)

    def _status(self, state: ChessState) -> Result | None:
        """How the position ends the match, judged for the side to move."""
        pos = state.pos
        if not legal_moves(pos):
            if in_check(pos):
                if self.turns.rescue(state):  # a card of its hand may still save it
                    return None
                return Result((1 - self.seat_to_move(state),), "checkmate")
            return Result((0, 1), "stalemate")
        if insufficient(pos.board):
            return Result((0, 1), "material")
        if pos.halfmove >= FIFTY_MOVES:
            return Result((0, 1), "fifty")
        if state.seen.count(state.seen[-1]) >= 3:
            return Result((0, 1), "repetition")
        return None

    # ------------------------------------------------------------- the end
    def _end_match(self, state: ChessState, result: Result) -> Step:
        facts = [Fact("match_over", {"winners": list(result.winners), "reason": result.reason})]
        state = replace(state, result=result, draw_offer=None, undo=None, phase=Phase.OVER)
        return state, facts

    def _time_out(self, state: ChessState, seat: SeatId) -> Step:
        other = 1 - seat
        if can_mate(state.pos.board, state.colors[other]):
            result = Result((other,), "time")
        else:
            result = Result((0, 1), "time_vs_material")
        clocks = self._set_clock(state, seat, 0)
        return self._end_match(replace(state, clocks=clocks), result)

    def _resign(self, state: ChessState, action: Action) -> Step:
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "resign"))

    def _forfeit(self, state: ChessState, action: Action) -> Step:
        """A system action: the seat stayed away past the reconnection grace (spec F3 §3.4)."""
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "forfeit"))

    def _flag(self, state: ChessState, action: Action) -> Step:
        """A system action at the instant the clock of the seat to move reaches zero. It carries
        the time measured since that turn began, so a flag sent early is refused."""
        self._my_turn(state, action.seat)
        if not state.config.clock_ms:
            raise EngineError("ILLEGAL_ACTION", "this match has no clock")
        if action.elapsed_ms < state.clocks[action.seat]:
            raise EngineError("ILLEGAL_ACTION", "the clock has not run out")
        return self._time_out(state, action.seat)

    def _offer_draw(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        self._not_saving(state)
        self._not_choosing(state)
        if not state.config.draw_offers or state.draw_offer is not None:
            raise EngineError("ILLEGAL_ACTION", "no draw offer here")
        return replace(state, draw_offer=action.seat), [Fact("draw_offered", {"seat": action.seat})]

    def _accept_draw(self, state: ChessState, action: Action) -> Step:
        self._not_saving(state)
        if state.phase is not Phase.PLAYING or state.draw_offer != 1 - action.seat:
            raise EngineError("ILLEGAL_ACTION", "no draw offer to accept")
        return self._end_match(state, Result((0, 1), "agreement"))

    def _takeback(self, state: ChessState, action: Action) -> Step:
        """Undo my last move and the reply (spec F3 §3.2). Everything comes back, the chaos draws
        included, except the time I already spent and, in a run, what the house is owed and lent."""
        self._not_saving(state)
        if not self.can_take_back(state, action.seat):
            raise EngineError("ILLEGAL_ACTION", "no takeback now")
        assert state.undo is not None
        account = state.undo.house
        if state.house is not None and account is not None:
            account = house.taken_back(state.house, account)
        restored = replace(
            state.undo,
            clocks=state.clocks,
            takebacks_used=(*state.takebacks_used, action.seat),
            undo=None,
            draw_offer=None,
            house=account,
        )
        return restored, [Fact("takeback", {"seat": action.seat})]

    # ------------------------------------------------------------ chaos cards
    def _play_card(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        if state.config.events_mode is EventsMode.OFF:
            raise EngineError("CARD_NOT_PLAYABLE", "chaos cards are off in this room")
        held = state.hands
        state, facts = self.turns.play(state, action.seat, action.index, action.squares)
        if state.house is not None and self.owes(state, action.seat):
            account, back = house.played(state.house, held[action.seat][action.index])
            state = replace(state, house=account, hands=held if back else state.hands)
        # what the card changed is the position the next repetition is counted from
        return replace(state, seen=(*state.seen[:-1], self._key(state))), list(facts)

    def _choose(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        state, facts = self.turns.choose(state, action.index)
        return replace(state, seen=(*state.seen[:-1], self._key(state))), list(facts)

    # --------------------------------------------------------------- outcome
    def outcome(self, state: ChessState) -> Outcome | None:
        """Winners get 1, the others 0 (on a draw both seats are winners). Chess hands never carry
        into the rematch, so the outcome has none."""
        if state.phase is not Phase.OVER or state.result is None:
            return None
        winners = state.result.winners
        return Outcome(
            winners=winners,
            scores={seat: 1 if seat in winners else 0 for seat in (0, 1)},
            data={"reason": state.result.reason, "moves": len(state.history)},
        )

    # ------------------------------------------------------------------ views
    def view(self, state: ChessState, seat: SeatId | None) -> View:
        return view(self, state, seat)

    def apply_all(self, state: ChessState, actions: Sequence[Action]) -> ChessState:
        """Re-simulation helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state


def _lent(state: ChessState, seat: SeatId, card_id: str) -> ChessState:
    """The card is in the seat's hand, and in the turns a takeback may go back to: what the house
    lent is never taken back."""

    def holding(then: ChessState) -> ChessState:
        hands = list(then.hands)
        hands[seat] = (*hands[seat], card_id)
        return replace(then, hands=(hands[0], hands[1]))

    began = None if state.began is None else holding(state.began)
    undo = None if state.undo is None else holding(state.undo)
    return replace(holding(state), began=began, undo=undo)


def _passed_over(ply: Ply) -> int:
    """The square a pawn skipped in this move, where it may still be taken in passing."""
    ran = ply.piece == "p" and abs(ply.to - ply.frm) == 16 and ply.lands == ply.to
    return (ply.frm + ply.to) // 2 if ran else -1
