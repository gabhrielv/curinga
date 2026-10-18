"""Chess rules as pure functions over ``ChessState`` (spec F3 §3, §5).

Two seats; the seat that plays white is drawn from the seed in the first match and alternates in
rematches (the service passes it). The server measures each move's time and writes it into the
action; the engine only subtracts it and adds the increment. One event turn is one full move: the
boundary runs after black's move.
"""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine.catalog import CATALOG
from app.engine.chess import chaos
from app.engine.chess.board import (
    BISHOP,
    BK,
    BLACK,
    BQ,
    KINDS,
    KNIGHT,
    ROOK,
    VALUES,
    WHITE,
    WK,
    WQ,
    Position,
    color_of,
    extra_of,
    kind_of,
    shape_of,
    square,
    square_name,
    start,
    uid_of,
)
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
from app.engine.chess.openings import family, in_book, opening_at
from app.engine.chess.state import (
    CHESS_CLOCK_GRACE,
    CHESS_CLOCK_STEPS,
    DRAFT_MOVES,
    Action,
    ChessConfig,
    ChessState,
    Phase,
    Ply,
    Result,
)
from app.engine.core.context import RuleContext
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.catalog import ActiveEvent, Catalog
from app.engine.events.draft import DraftState, reveal
from app.engine.events.hand import HAND_LIMIT, award, discard_old
from app.engine.events.modes import EventsMode
from app.engine.events.play import play_from_hand, playable_indices
from app.engine.events.scheduler import SchedulerState, boundary

GAME = "chess"
FIFTY_MOVES = 100  # plies without a capture or a pawn move
_CLIENT_KINDS = frozenset(
    {
        "move",
        "metamorph",
        "play_card",
        "discard_card",
        "resign",
        "offer_draw",
        "accept_draw",
        "takeback",
    }
)
COLOR_NAMES = ("white", "black")
_RIGHTS = (WK | WQ, BK | BQ)  # each colour's castling rights
# Each colour's half of the board: what the Fog hides of that colour (spec F3 §4.7).
HALF = (frozenset(range(32, 64)), frozenset(range(0, 32)))  # white: ranks 1-4; black: 5-8


def position_key(pos: Position, scheduler: SchedulerState) -> tuple[object, ...]:
    """What makes two positions "the same" for repetition: the pieces (with their kind and
    grafts, not their ids), the side to move, castling, en passant, terrain, the pieces the Ice
    holds and active events."""
    return (
        tuple(shape_of(p) for p in pos.board),
        pos.turn,
        pos.castling,
        pos.ep,
        tuple(sorted(pos.ice)),
        tuple(sorted(pos.lava)),
        tuple(sorted(pos.locked)),
        tuple((e.card_id, e.remaining) for e in scheduler.active),
    )


def castling_text(rights: int) -> str:
    letters = ((WK, "K"), (WQ, "Q"), (BK, "k"), (BQ, "q"))
    return "".join(letter for bit, letter in letters if rights & bit)


def board_text(board: Sequence[int]) -> str:
    """64 characters, a8 first: '.' for an empty square, a kind letter (upper case for white)."""
    out = []
    for p in board:
        if not p:
            out.append(".")
        else:
            kind = kind_of(p)
            out.append(kind.upper() if color_of(p) == WHITE else kind)
    return "".join(out)


def _atom_letters(extra: int) -> str:
    """Grafted atoms as letters: 'n' knight, 'b' bishop, 'r' rook."""
    return "".join(
        letter for atom, letter in ((KNIGHT, "n"), (BISHOP, "b"), (ROOK, "r")) if extra & atom
    )


def fork_targets(board: tuple[int, ...], sq: int) -> tuple[int, ...]:
    """The squares the piece on ``sq`` forks: two or more enemy pieces worth more than it, or
    the king and one more piece (spec F3 §6.5). Empty when it is no fork."""
    me = board[sq]
    value = VALUES[kind_of(me)]
    targets = sorted(
        {t for t in attacks_from(board, sq) if board[t] and color_of(board[t]) != color_of(me)}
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

    def __init__(self, catalog: Catalog = CATALOG) -> None:
        self.catalog = catalog

    # ------------------------------------------------------------------ setup
    def setup(self, config: ChessConfig, seed: bytes) -> ChessState:
        deck = Rng.from_seed(seed, "deck")
        events = Rng.from_seed(seed, "events")
        draft = Rng.from_seed(seed, "draft")
        secret = Rng.from_seed(seed, "secret")
        white = config.white if config.white is not None else deck.randbelow(2)
        hands = config.initial_hands or ((), ())
        for hand in hands:
            if len(hand) > HAND_LIMIT:
                raise ValueError("a chaos hand holds at most 3 cards")
            for card_id in hand:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a chess card")
        draft_state = DraftState()
        if config.events_mode is EventsMode.DRAFT:
            low, high = DRAFT_MOVES
            draft_state = DraftState(turn=low + draft.randbelow(high - low + 1))
        scheduler = SchedulerState(
            pool=self._pool(config), clock_steps=CHESS_CLOCK_STEPS, grace=CHESS_CLOCK_GRACE
        )
        pos = start()
        return ChessState(
            config=config,
            phase=Phase.PLAYING,
            pos=pos,
            colors=(WHITE, BLACK) if white == 0 else (BLACK, WHITE),
            clocks=(config.clock_ms, config.clock_ms),
            history=(),
            seen=(position_key(pos, scheduler),),
            scheduler=scheduler,
            draft=draft_state,
            hands=(tuple(hands[0]), tuple(hands[1])),
            pending_discard=(False, False),
            events_rng=events.snapshot(),
            draft_rng=draft.snapshot(),
            secret_rng=secret.snapshot(),
        )

    def _pool(self, config: ChessConfig) -> tuple[str, ...]:
        if config.events_mode is EventsMode.OFF:
            return ()
        if config.events_mode is EventsMode.CHOSEN:
            pool: list[str] = []
            for card_id in config.chosen_events:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a chess card")
                if card_id not in pool:
                    pool.append(card_id)
            return tuple(pool)
        return tuple(card.id for card in self.catalog.for_game(GAME))

    # ------------------------------------------------------------- questions
    def ctx(self, state: ChessState) -> RuleContext:
        return RuleContext(state.scheduler.active, self.catalog)

    def seat_to_move(self, state: ChessState) -> SeatId:
        return state.colors.index(state.pos.turn)

    def legal_moves(self, state: ChessState, seat: SeatId) -> list[Move]:
        """My moves now: none off turn, and none while a Metamorfose offer waits for my choice."""
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            return []
        if state.offers[seat]:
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
        """Chess timing for chaos cards: on my turn, before I move (spec F3 §4.1)."""
        if (
            state.phase is not Phase.PLAYING
            or state.config.events_mode is EventsMode.OFF
            or self.seat_to_move(state) != seat
        ):
            return ()
        return playable_indices(
            state.hands[seat],
            game=GAME,
            owner=seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
        )

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _CLIENT_KINDS:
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
            if not isinstance(promotion, str) or (promotion and promotion not in KINDS[1:5] + "ca"):
                raise EngineError("ILLEGAL_ACTION", "unknown promotion")
        return Action(kind=kind, seat=seat, frm=frm, to=to, promotion=promotion, index=index)  # type: ignore[arg-type]

    def legal_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if seat not in (0, 1):
            return ()
        if state.phase is Phase.DISCARDING:
            return ("discard_card",) if state.pending_discard[seat] else ()
        if state.phase is not Phase.PLAYING:
            return ()
        kinds: list[str] = []
        mine = self.seat_to_move(state) == seat
        if mine and state.offers[seat]:
            return ("metamorph", "resign")
        if mine and self.legal_moves(state, seat):
            kinds.append("move")
        if self.playable_indices(state, seat):
            kinds.append("play_card")
        if self.can_take_back(state, seat):
            kinds.append("takeback")
        if state.config.draw_offers:
            if mine and state.draw_offer is None:
                kinds.append("offer_draw")
            if state.draw_offer == 1 - seat:
                kinds.append("accept_draw")
        kinds.append("resign")
        return tuple(kinds)

    def decision_key(self, state: ChessState, seat: SeatId) -> Hashable:
        return (
            state.phase,
            len(state.history),
            state.draw_offer,
            state.hands[seat],
            state.pending_discard[seat],
            state.takebacks_used,
            state.offers[seat],
        )

    def pending_seats(self, state: ChessState) -> tuple[SeatId, ...]:
        if state.phase is Phase.PLAYING:
            return (self.seat_to_move(state),)
        if state.phase is Phase.DISCARDING:
            return tuple(seat for seat in (0, 1) if state.pending_discard[seat])
        return ()

    def apply(self, state: ChessState, action: Action) -> Transition[ChessState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if action.seat not in (0, 1):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        if state.phase is Phase.DISCARDING and action.kind in ("flag", "forfeit"):
            # Out of time or gone while a won draft waits for the discard: the oldest card
            # goes, as a timeout does in 21 and poker, so the match always ends.
            action = replace(action, kind="discard_card", index=0)
        handler = {
            "move": self._move,
            "play_card": self._play_card,
            "discard_card": self._discard,
            "resign": self._resign,
            "offer_draw": self._offer_draw,
            "accept_draw": self._accept_draw,
            "takeback": self._takeback,
            "metamorph": self._metamorph,
            "flag": self._flag,
            "forfeit": self._forfeit,
        }.get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        if state.phase is Phase.DISCARDING and action.kind != "discard_card":
            raise EngineError("NOT_YOUR_TURN", "only discards are pending")
        new_state, facts = handler(state, action)
        public = tuple(f.name for f in facts if f.public)  # triggers only ever see public facts
        return Transition(
            replace(new_state, turn_facts=(*new_state.turn_facts, *public)), tuple(facts)
        )

    def _my_turn(self, state: ChessState, seat: SeatId) -> None:
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            raise EngineError("NOT_YOUR_TURN", "it is not your turn")

    # ------------------------------------------------------------------ moves
    def _move(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        if state.offers[action.seat]:
            raise EngineError("ILLEGAL_ACTION", "choose a Metamorfose offer first")
        legal = legal_moves(state.pos)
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
        before = state
        pos = state.pos
        mover = pos.board[move.frm]
        captured = pos.board[move.to]
        if move.flags & EN_PASSANT:
            captured = pos.board[move.to + (8 if pos.turn == WHITE else -8)]
        knocked = pos.board[move.lands] if move.flags & KNOCK else 0
        nxt = make(pos, move)
        replies = legal_moves(nxt)
        check = in_check(nxt)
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
            capture=kind_of(captured) if move.flags & CAPTURE and captured else "",
            promotion=move.promotion,
            castle=castle,
            hint=disambiguation(pos, move, legal),
            check=check,
            mate=check and not replies,
            fork=fork_targets(nxt.board, move.lands),
            knocked=kind_of(knocked) if knocked else "",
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
        undo = replace(before, undo=None) if seat in cfg.takeback_seats else state.undo
        named = opening_at(nxt)
        uid = uid_of(mover)
        state = replace(
            state,
            pos=nxt,
            clocks=clocks,
            history=(*state.history, ply),
            seen=(*state.seen, position_key(nxt, state.scheduler)),
            draw_offer=state.draw_offer if state.draw_offer == seat else None,
            undo=undo,
            opening=named if named is not None else state.opening,
            burning=tuple(b for b in state.burning if b[0] != uid),
            # a temporary pawn that promotes keeps its promotion for good
            temps=tuple(t for t in state.temps if not (t.uid == uid and move.promotion)),
        )
        if move.lands in nxt.lava:
            state = chaos.mark_burning(state, move.lands)
        result = self._status(state)
        if result is None:
            if pos.turn == BLACK:  # a full move ends: the event-turn boundary
                state, more = self._boundary(state)
                facts += more
            state, more = self._turn_start(state)
            facts += more
            key = position_key(state.pos, state.scheduler)
            state = replace(state, seen=(*state.seen[:-1], key))
            result = self._status(state)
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
                return Result((1 - self.seat_to_move(state),), "checkmate")
            return Result((0, 1), "stalemate")
        if insufficient(pos.board):
            return Result((0, 1), "material")
        if pos.halfmove >= FIFTY_MOVES:
            return Result((0, 1), "fifty")
        if state.seen.count(state.seen[-1]) >= 3:
            return Result((0, 1), "repetition")
        return None

    # ------------------------------------------------------------- boundary
    def _boundary(self, state: ChessState) -> tuple[ChessState, list[Fact]]:
        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        result = boundary(
            state.scheduler,
            [Fact(name) for name in state.turn_facts],
            self.catalog,
            live,
            secret,
            game_state=state,
        )
        state = replace(state, scheduler=result.state, secret_rng=secret.snapshot(), turn_facts=())
        for event in result.expired:
            card = self.catalog.get(event.card_id)
            if card.on_expire is not None:
                state = card.on_expire(state, event)
        for event in result.activated:
            card = self.catalog.get(event.card_id)
            if card.on_activate is not None:
                state = card.on_activate(state, event)
        facts = list(result.facts)
        cards = [c.id for c in self.catalog.for_game(GAME)]
        if (
            state.draft.turn
            and state.draft.stake is None
            and result.state.turn == state.draft.turn
            and cards
        ):
            draft_rng = Rng.from_state(state.draft_rng)
            stake = reveal(draft_rng, cards)
            state = replace(
                state, draft=replace(state.draft, stake=stake), draft_rng=draft_rng.snapshot()
            )
            facts.append(Fact("draft_revealed", {"card_id": stake}))
        return replace(state, events_rng=live.snapshot()), facts

    def _turn_start(self, state: ChessState) -> tuple[ChessState, list[Fact]]:
        """What the chaos does when a turn begins (spec F3 §4.3): temporary pieces whose time ran
        out go back, a waiting role swap happens, the Lava takes what stayed, and the seat to
        move receives its Metamorfose offers."""
        now = chaos.plies(state)
        facts: list[Fact] = []
        for temp in [t for t in state.temps if t.at == now]:
            state, more = chaos.revert(state, temp)
            facts += more
        for swap in [s for s in state.swaps if s.at == now]:
            state = replace(state, swaps=tuple(s for s in state.swaps if s is not swap))
            state, more = chaos.apply_swap(state, swap.color, swap.rolls)
            facts += more
        for uid, _ in [b for b in state.burning if b[1] == now]:
            state, more = chaos.burn(state, uid)
            facts += more
        seat = self.seat_to_move(state)
        if state.offer_at[seat] == now:
            rolls = state.offer_rolls[3 * seat : 3 * seat + 3]
            picked = chaos.pick_offers(chaos.offers_for(state, state.colors[seat]), rolls)
            offers = (picked, state.offers[1]) if seat == 0 else (state.offers[0], picked)
            dealt = (-1, state.offer_at[1]) if seat == 0 else (state.offer_at[0], -1)
            state = replace(state, offers=offers, offer_at=dealt)
            if picked:
                facts.append(Fact("offers_dealt", {"seat": seat, "count": len(picked)}))
        return state, facts

    def _metamorph(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        offers = state.offers[action.seat]
        if not 0 <= action.index < len(offers):
            raise EngineError("ILLEGAL_ACTION", "no such offer")
        state, facts = chaos.transform(state, offers[action.index])
        cleared = ((), state.offers[1]) if action.seat == 0 else (state.offers[0], ())
        return replace(state, offers=cleared), facts

    # ------------------------------------------------------------- the end
    def _end_match(self, state: ChessState, result: Result) -> tuple[ChessState, list[Fact]]:
        facts = [Fact("match_over", {"winners": list(result.winners), "reason": result.reason})]
        awards: list[tuple[SeatId, str]] = []
        hands = list(state.hands)
        pending = [False, False]
        stake = state.draft.stake
        if stake is not None:
            for seat in result.winners:
                hands[seat], pending[seat] = award(hands[seat], stake)
                awards.append((seat, stake))
                facts.append(Fact("draft_awarded", {"seat": seat, "card_id": stake}))
        state = replace(
            state,
            result=result,
            hands=(hands[0], hands[1]),
            pending_discard=(pending[0], pending[1]),
            draft_awards=tuple(awards),
            draw_offer=None,
            undo=None,
            phase=Phase.DISCARDING if any(pending) else Phase.OVER,
        )
        return state, facts

    def _time_out(self, state: ChessState, seat: SeatId) -> tuple[ChessState, list[Fact]]:
        other = 1 - seat
        if can_mate(state.pos.board, state.colors[other]):
            result = Result((other,), "time")
        else:
            result = Result((0, 1), "time_vs_material")
        clocks = self._set_clock(state, seat, 0)
        return self._end_match(replace(state, clocks=clocks), result)

    def _resign(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "resign"))

    def _forfeit(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """A system action: the seat stayed away past the reconnection grace (spec F3 §3.4)."""
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "forfeit"))

    def _flag(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """A system action at the instant the clock of the seat to move reaches zero. It carries
        the time measured since that turn began, so a flag sent early is refused."""
        self._my_turn(state, action.seat)
        if not state.config.clock_ms:
            raise EngineError("ILLEGAL_ACTION", "this match has no clock")
        if action.elapsed_ms < state.clocks[action.seat]:
            raise EngineError("ILLEGAL_ACTION", "the clock has not run out")
        return self._time_out(state, action.seat)

    def _offer_draw(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        if not state.config.draw_offers or state.draw_offer is not None:
            raise EngineError("ILLEGAL_ACTION", "no draw offer here")
        return replace(state, draw_offer=action.seat), [Fact("draw_offered", {"seat": action.seat})]

    def _accept_draw(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        if state.phase is not Phase.PLAYING or state.draw_offer != 1 - action.seat:
            raise EngineError("ILLEGAL_ACTION", "no draw offer to accept")
        return self._end_match(state, Result((0, 1), "agreement"))

    def _takeback(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """Undo my last move and the reply (spec F3 §3.2). Everything comes back, the chaos draws
        included, except the time I already spent."""
        if not self.can_take_back(state, action.seat):
            raise EngineError("ILLEGAL_ACTION", "no takeback now")
        assert state.undo is not None
        restored = replace(
            state.undo,
            clocks=state.clocks,
            takebacks_used=(*state.takebacks_used, action.seat),
            undo=None,
            draw_offer=None,
        )
        return restored, [Fact("takeback", {"seat": action.seat})]

    # ------------------------------------------------------------ chaos cards
    def _play_card(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        if state.config.events_mode is EventsMode.OFF:
            raise EngineError("CARD_NOT_PLAYABLE", "chaos cards are off in this room")
        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        scheduler, rest, facts = play_from_hand(
            state.hands[action.seat],
            action.index,
            game=GAME,
            owner=action.seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
            rng=live,
            secret_rng=secret,
        )
        hands = (rest, state.hands[1]) if action.seat == 0 else (state.hands[0], rest)
        state = replace(
            state,
            hands=hands,
            scheduler=scheduler,
            events_rng=live.snapshot(),
            secret_rng=secret.snapshot(),
        )
        return state, list(facts)

    def _discard(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        seat = action.seat
        if state.phase is not Phase.DISCARDING or not state.pending_discard[seat]:
            raise EngineError("NOT_YOUR_TURN", "no discard pending")
        hand = discard_old(state.hands[seat], action.index)
        hands = (hand, state.hands[1]) if seat == 0 else (state.hands[0], hand)
        pending = (
            (False, state.pending_discard[1]) if seat == 0 else (state.pending_discard[0], False)
        )
        state = replace(state, hands=hands, pending_discard=pending)
        if not any(pending):
            state = replace(state, phase=Phase.OVER)
        return state, [Fact("card_discarded", {"seat": seat, "index": action.index})]

    # --------------------------------------------------------------- outcome
    def outcome(self, state: ChessState) -> Outcome | None:
        """Winners get 1, the others 0 (on a draw both seats are winners). ``data["hands"]`` is
        SERVER-INTERNAL (the platform strips it)."""
        if state.phase is not Phase.OVER or state.result is None:
            return None
        winners = state.result.winners
        return Outcome(
            winners=winners,
            scores={seat: 1 if seat in winners else 0 for seat in (0, 1)},
            data={
                "reason": state.result.reason,
                "moves": len(state.history),
                "draft_awards": [[seat, card] for seat, card in state.draft_awards],
                "hands": {str(seat): list(state.hands[seat]) for seat in (0, 1)},
            },
        )

    # ------------------------------------------------------------------ views
    def view(self, state: ChessState, seat: SeatId | None) -> View:
        """What one seat sees. In the Fog (spec F3 §4.7) a seat loses the other side's half: the
        other side's pieces there, its moves that start or end there and its material never
        leave the server until the Fog lifts, and no other field tells what they did (castling
        rights, en passant, the 50-move count, the opening, captures, my own checks and forks).
        The end of the match lifts it."""
        pos = state.pos
        fogged = seat in state.fog and state.phase is Phase.PLAYING
        hidden = state.colors[1 - seat] if fogged and seat is not None else None
        last = state.history[-1] if state.history else None
        if (
            last is not None
            and hidden is not None
            and self._ply_hidden(state, len(state.history) - 1, hidden)
        ):
            last = None
        king = pos.kings[pos.turn]
        check = in_check(pos) and pos.turn != hidden
        rights = pos.castling if hidden is None else pos.castling & ~_RIGHTS[hidden]
        opening = state.opening
        view: View = {
            "game": GAME,
            "phase": state.phase.value,
            "colors": [COLOR_NAMES[c] for c in state.colors],
            "to_act": self.seat_to_move(state) if state.phase is Phase.PLAYING else None,
            "board": board_text(self._masked(pos.board, hidden)),
            # The public rest of the position (what a FEN carries), for bots and engines.
            "castling": castling_text(rights),
            "ep": square_name(pos.ep) if pos.ep >= 0 and not fogged else None,
            "halfmove": None if fogged else pos.halfmove,
            "fullmove": pos.fullmove,
            "check": square_name(king) if check else None,
            "last_move": None if last is None else [square_name(last.frm), square_name(last.lands)],
            "history": [
                self._render_ply(state, i, ply, hidden) for i, ply in enumerate(state.history)
            ],
            "clock": None
            if not state.config.clock_ms
            else {"ms": list(state.clocks), "increment_ms": state.config.increment_ms},
            "captured": self._captured(state, hidden),
            "material": None if fogged else self._material(state),
            "opening": None
            if opening is None or fogged
            else {"eco": opening[0], "name": opening[1], "family": family(opening[1])},
            "in_book": not fogged and in_book(pos),
            "terrain": self._terrain(state, hidden),
            "marks": self._marks(state, hidden),
            "fog": {"seats": list(state.fog), "since": state.fog_since if state.fog else None},
            "events": {
                "active": [self._render_event(e) for e in state.scheduler.active],
                "pending": [self._render_event(e) for e in state.scheduler.pending],
            },
            "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
            "draw_offer": state.draw_offer,
            "result": None
            if state.result is None
            else {"winners": list(state.result.winners), "reason": state.result.reason},
            "seats": [
                {
                    "seat": s,
                    "color": COLOR_NAMES[state.colors[s]],
                    "chaos_hand_size": len(state.hands[s]),
                    "chaos_hand": None,
                    "pending_discard": state.pending_discard[s],
                    "choosing": bool(state.offers[s]),
                }
                for s in (0, 1)
            ],
            "you": None,
        }
        if seat in (0, 1):
            assert seat is not None
            view["you"] = self._render_you(state, seat, fogged)
        return view

    def _unseen(self, board: Sequence[int], sq: int, hidden: int | None) -> bool:
        """Is the piece on ``sq`` one the Fog hides: the hidden colour's, on its own half?"""
        p = board[sq]
        return hidden is not None and bool(p) and color_of(p) == hidden and sq in HALF[hidden]

    def _masked(self, board: Sequence[int], hidden: int | None) -> tuple[int, ...]:
        if hidden is None:
            return tuple(board)
        return tuple(0 if self._unseen(board, sq, hidden) else p for sq, p in enumerate(board))

    def _ply_hidden(self, state: ChessState, index: int, hidden: int) -> bool:
        """A move of the hidden side made in the Fog that starts or ends on its half."""
        ply = state.history[index]
        return (
            state.fog_since >= 0
            and index >= state.fog_since
            and ply.color == hidden
            and any(sq in HALF[hidden] for sq in (ply.frm, ply.to, ply.lands))
        )

    def _captured(self, state: ChessState, hidden: int | None) -> list[list[dict[str, Any]]]:
        """What each seat took (the Ice's knock-outs too), the Lava's victims included (marked)."""
        out: list[list[dict[str, Any]]] = [[], []]
        for i, ply in enumerate(state.history):
            if hidden is not None and self._ply_hidden(state, i, hidden):
                continue
            for taken in (ply.capture, ply.knocked):
                if taken:
                    out[state.colors.index(ply.color)].append({"piece": taken, "burned": False})
        for color, kind in state.burned:
            out[state.colors.index(1 - color)].append({"piece": kind, "burned": True})
        return out

    def _material(self, state: ChessState) -> list[int]:
        material = [0, 0]
        for p in state.pos.board:
            if p:
                material[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
        return material

    def _terrain(self, state: ChessState, hidden: int | None) -> dict[str, Any]:
        announced: dict[str, list[str]] = {"lava": [], "ice": []}
        for event in state.scheduler.pending:
            kind = event.card_id.removeprefix("chess.")
            if kind in announced:
                announced[kind] = list(event.params.get("squares", []))
        return {
            "lava": [square_name(sq) for sq in sorted(state.pos.lava)],
            "ice": [square_name(sq) for sq in sorted(state.pos.ice)],
            # the pieces the Ice holds (but not the hidden ones in the Fog)
            "locked": [
                square_name(sq)
                for sq in sorted(state.pos.locked)
                if not self._unseen(state.pos.board, sq, hidden)
            ],
            "announced": announced,
        }

    def _marks(self, state: ChessState, hidden: int | None) -> dict[str, list[dict[str, Any]]]:
        """Badges on pieces: how many of its owner's turns a piece has before the Lava takes it
        or before it goes back to what it was, and the atoms grafted onto it."""
        board = state.pos.board
        burning: list[dict[str, Any]] = []
        for uid, at in state.burning:
            sq = chaos.find(board, uid)
            if sq >= 0 and not self._unseen(board, sq, hidden):
                turns = chaos.turns_until(state, color_of(board[sq]), at)
                burning.append({"square": square_name(sq), "turns": turns})
        temporary: list[dict[str, Any]] = []
        for temp in state.temps:
            sq = chaos.find(board, temp.uid)
            if sq >= 0 and not self._unseen(board, sq, hidden):
                turns = chaos.turns_until(state, color_of(board[sq]), temp.at + 1)
                temporary.append({"square": square_name(sq), "turns": turns, "back": temp.kind})
        grafts = [
            {"square": square_name(sq), "extra": _atom_letters(extra_of(p))}
            for sq, p in enumerate(board)
            if p and extra_of(p) and not self._unseen(board, sq, hidden)
        ]
        return {"burning": burning, "temporary": temporary, "grafts": grafts}

    def _render_you(self, state: ChessState, seat: SeatId, fogged: bool) -> dict[str, Any]:
        color = state.colors[seat]
        fog_board = state.fog_board if fogged else ()
        return {
            "seat": seat,
            "color": COLOR_NAMES[color],
            "legal": list(self.legal_actions(state, seat)),
            "moves": [
                {
                    "from": square_name(m.frm),
                    "to": square_name(m.to),
                    "lands": square_name(m.lands),
                    "capture": bool(m.flags & CAPTURE) and not fogged,
                    "promotion": m.promotion or None,
                }
                for m in self.legal_moves(state, seat)
            ],
            "promotions": state.pos.promotions[color],
            "offers": [
                {
                    "kind": o.kind,
                    "square": square_name(o.square),
                    "from": kind_of(state.pos.board[o.square]),
                    "to": o.to,
                    "extra": _atom_letters(o.extra),
                    "turns": o.turns,
                }
                for o in state.offers[seat]
            ],
            # The position this seat saw before the Fog: what a human keeps in mind (for bots).
            "memory": board_text(fog_board) if fog_board else None,
            "takeback": self.can_take_back(state, seat),
            "chaos_hand": list(state.hands[seat]),
            "playable_cards": list(self.playable_indices(state, seat)),
        }

    def _render_ply(
        self, state: ChessState, index: int, ply: Ply, hidden: int | None
    ) -> dict[str, Any]:
        if hidden is not None and self._ply_hidden(state, index, hidden):
            return {"color": COLOR_NAMES[ply.color], "hidden": True}
        masked = hidden is not None and state.fog_since >= 0 and index >= state.fog_since
        own = ply.color != hidden  # my own moves in the Fog: whom they check or fork is hidden
        return {
            "color": COLOR_NAMES[ply.color],
            "hidden": False,
            "piece": ply.piece,
            "from": square_name(ply.frm),
            "to": square_name(ply.to),
            "lands": square_name(ply.lands),
            "capture": ply.capture or None,
            "knocked": ply.knocked or None,
            "promotion": ply.promotion or None,
            "castle": ply.castle or None,
            "hint": ply.hint,
            # My own moves in the Fog: whom they check or fork would show the hidden pieces.
            "check": ply.check and not (masked and own),
            "mate": ply.mate,
            "fork": [] if masked and own else [square_name(sq) for sq in ply.fork],
            "board": board_text(self._masked(ply.board, hidden if masked else None)),
        }

    def _render_event(self, event: ActiveEvent) -> dict[str, Any]:
        """Public event data only: the secret values never leave the server."""
        return {
            "id": event.card_id,
            "params": dict(event.params),
            "owner": event.owner,
            "remaining": event.remaining,
        }

    def apply_all(self, state: ChessState, actions: Sequence[Action]) -> ChessState:
        """Re-simulation helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state
