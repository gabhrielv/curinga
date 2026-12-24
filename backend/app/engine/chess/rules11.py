"""Rules version 11: chess with its ten cards (wave 1 spec §12). Everything but the chaos is
``ChessRules``; here the turn that runs the cards (``turns.py``) takes the place of the event
scheduler. Task 11 of the plan flips the rooms to it and merges the two classes."""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine.chess.board import BLACK, square
from app.engine.chess.cards import CHESS_DECK, ChessCard
from app.engine.chess.movegen import Move
from app.engine.chess.rules import ChessRules, Handler, Step, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase, Ply, Result
from app.engine.chess.turns import HAND_START, Turns
from app.engine.chess.view11 import view
from app.engine.core.types import EngineError, Fact, SeatId, View
from app.engine.events.modes import EventsMode


class ChessRules11(ChessRules):
    client_kinds: ClassVar[frozenset[str]] = ChessRules.client_kinds | {"choose", "end_turn"}

    def __init__(self, deck: Sequence[ChessCard] = CHESS_DECK) -> None:
        super().__init__()
        self.turns = Turns(deck)

    # ----------------------------------------------------------------------------- setup
    def _pool(self, config: ChessConfig) -> tuple[str, ...]:
        return ()  # the event scheduler draws nothing any more

    def _first_cards(self, state: ChessState) -> ChessState:
        return self.turns.deal(state, HAND_START)[0]

    def setup(self, config: ChessConfig, seed: bytes) -> ChessState:
        return self._mark_turn(super().setup(config, seed))

    def _mark_turn(self, state: ChessState) -> ChessState:
        """A takeback goes back to the start of the player's turn, before its cards."""
        if self.seat_to_move(state) not in state.config.takeback_seats:
            return replace(state, began=None)
        return replace(state, began=replace(state, began=None, undo=None))

    def _key(self, state: ChessState) -> tuple[object, ...]:
        cards = tuple((e.card_id, e.owner, self.turns.turns_left(state, e)) for e in state.effects)
        pos = state.pos
        return (*position_key(pos, state.scheduler), pos.promotions, pos.early, pos.second, cards)

    # ------------------------------------------------------------------------- questions
    def saving(self, state: ChessState) -> bool:
        """The side to move is in checkmate, and only a card of its hand takes it out."""
        return state.phase is Phase.PLAYING and self.turns.mated(state)

    def legal_moves(self, state: ChessState, seat: SeatId) -> list[Move]:
        """None while an offer waits: first the choice."""
        return [] if self.turns.offers(state) else super().legal_moves(state, seat)

    def playable_indices(self, state: ChessState, seat: SeatId) -> tuple[int, ...]:
        if state.phase is not Phase.PLAYING:
            return ()
        hand = range(len(state.hands[seat]))
        return tuple(i for i in hand if self.turns.blocked(state, seat, i) is None)

    def legal_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if seat in (0, 1) and self.saving(state):
            mine = self.seat_to_move(state) == seat
            return ("play_card", "resign") if mine else ("resign",)
        kinds = super().legal_actions(state, seat)
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            return kinds
        if self.turns.offers(state):  # first the choice
            return ("choose", "resign")
        return ("move", "end_turn", *kinds[1:]) if state.pos.second else kinds

    def decision_key(self, state: ChessState, seat: SeatId) -> Hashable:
        chaos = state.turns, len(state.plays), self.turns.offers(state)
        return super().decision_key(state, seat), chaos

    # ------------------------------------------------------------------------- the turn
    def _handlers(self) -> dict[str, Handler]:
        return {**super()._handlers(), "choose": self._choose, "end_turn": self._end_turn}

    def _move(self, state: ChessState, action: Action) -> Step:
        self._not_choosing(state)
        return super()._move(state, action)

    def _choose(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        state, facts = self.turns.choose(state, action.index)
        return replace(state, seen=(*state.seen[:-1], self._key(state))), list(facts)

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

    def _counts_as(self, state: ChessState, piece: int) -> str:
        return self.turns.own_kind(state, piece)

    def view(self, state: ChessState, seat: SeatId | None) -> View:
        return view(self, state, seat)

    # --------------------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        action = super().parse_action(seat, data)
        names = data.get("squares", [])
        if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
            raise EngineError("ILLEGAL_ACTION", "squares must be a list of squares")
        try:
            return replace(action, squares=tuple(square(name) for name in names))
        except ValueError as exc:
            raise EngineError("ILLEGAL_ACTION", "squares must be a list of squares") from exc

    def _play_card(self, state: ChessState, action: Action) -> Step:
        self._my_turn(state, action.seat)
        if state.config.events_mode is EventsMode.OFF:
            raise EngineError("CARD_NOT_PLAYABLE", "chaos cards are off in this room")
        state, facts = self.turns.play(state, action.seat, action.index, action.squares)
        # what the card changed is the position the next repetition is counted from
        return replace(state, seen=(*state.seen[:-1], self._key(state))), list(facts)

    def _not_choosing(self, state: ChessState) -> None:
        if self.turns.offers(state):
            raise EngineError("ILLEGAL_ACTION", "choose one of the offers first")

    def _offer_draw(self, state: ChessState, action: Action) -> Step:
        self._not_saving(state)
        if self.seat_to_move(state) == action.seat:
            self._not_choosing(state)
        return super()._offer_draw(state, action)

    def _accept_draw(self, state: ChessState, action: Action) -> Step:
        self._not_saving(state)
        return super()._accept_draw(state, action)

    def _takeback(self, state: ChessState, action: Action) -> Step:
        self._not_saving(state)
        return super()._takeback(state, action)

    def _not_saving(self, state: ChessState) -> None:
        if self.saving(state):
            raise EngineError("ILLEGAL_ACTION", "only a card that saves, or resigning")

    def _after_move(
        self, before: ChessState, state: ChessState, seat: SeatId, move: Move
    ) -> tuple[ChessState, list[Fact], Result | None]:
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
        state, facts = self.turns.begin_turn(replace(state, undo=self._undo(state, seat)))
        state = replace(state, seen=(*state.seen, self._key(state)))
        result = self._status(state)
        last = replace(state.history[-1], mate=result is not None and result.reason == "checkmate")
        state = self._mark_turn(replace(state, history=(*state.history[:-1], last)))
        return state, list(facts), result

    def _status(self, state: ChessState) -> Result | None:
        result = super()._status(state)
        if result is not None and result.reason == "checkmate" and self.turns.rescue(state):
            return None
        return result


def _passed_over(ply: Ply) -> int:
    """The square a pawn skipped in this move, where it may still be taken in passing."""
    ran = ply.piece == "p" and abs(ply.to - ply.frm) == 16 and ply.lands == ply.to
    return (ply.frm + ply.to) // 2 if ran else -1
