"""Rules version 11: chess with its ten cards (wave 1 spec §12). Everything but the chaos is
``ChessRules``; here the turn that runs the cards (``turns.py``) takes the place of the event
scheduler. Task 11 of the plan flips the rooms to it and merges the two classes."""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any

from app.engine.chess.board import square
from app.engine.chess.cards import CHESS_DECK, ChessCard
from app.engine.chess.movegen import Move
from app.engine.chess.rules import ChessRules, Step, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase, Result
from app.engine.chess.turns import HAND_START, Turns
from app.engine.core.types import EngineError, Fact, SeatId
from app.engine.events.modes import EventsMode


class ChessRules11(ChessRules):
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
        return (*position_key(state.pos, state.scheduler), state.pos.promotions, cards)

    # ------------------------------------------------------------------------- questions
    def saving(self, state: ChessState) -> bool:
        """The side to move is in checkmate, and only a card of its hand takes it out."""
        return state.phase is Phase.PLAYING and self.turns.mated(state)

    def playable_indices(self, state: ChessState, seat: SeatId) -> tuple[int, ...]:
        if state.phase is not Phase.PLAYING:
            return ()
        hand = range(len(state.hands[seat]))
        return tuple(i for i in hand if self.turns.blocked(state, seat, i) is None)

    def legal_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if seat in (0, 1) and self.saving(state):
            mine = self.seat_to_move(state) == seat
            return ("play_card", "resign") if mine else ("resign",)
        return super().legal_actions(state, seat)

    def decision_key(self, state: ChessState, seat: SeatId) -> Hashable:
        return super().decision_key(state, seat), len(state.plays)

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

    def _offer_draw(self, state: ChessState, action: Action) -> Step:
        self._not_saving(state)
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
        """The match is judged once the other side's turn has begun: the turn may lift a wall
        that held a mate back, or burn the piece that was to answer it."""
        state, moved = self.turns.after_move(state, seat, move)
        undo = state.began if seat in state.config.takeback_seats else state.undo
        state, begun = self.turns.begin_turn(replace(state, undo=undo))
        state = replace(state, seen=(*state.seen, self._key(state)))
        result = self._status(state)
        last = replace(state.history[-1], mate=result is not None and result.reason == "checkmate")
        state = self._mark_turn(replace(state, history=(*state.history[:-1], last)))
        return state, [*moved, *begun], result

    def _status(self, state: ChessState) -> Result | None:
        result = super()._status(state)
        if result is not None and result.reason == "checkmate" and self.turns.rescue(state):
            return None
        return result
