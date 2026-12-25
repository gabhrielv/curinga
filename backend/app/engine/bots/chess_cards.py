"""How the chess AI reads the cards (wave 1 spec §12.4). It names none: what is on the table comes
to the search by each card's own ``change``, ``undo`` and ``carry``, and a card in hand is worth
what its ``reads`` says, by default how much better the best move is with it. The level decides
how deep it looks and how clear the gain must be."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from app.engine.bots.chess_search import MATE, Carry, Change, Coming, Searcher
from app.engine.chess.board import KINDS, VALUES, Position, square, square_name, uid_of
from app.engine.chess.cards import CHESS_DECK, ChessCard, Need
from app.engine.chess.cards.base import square_of, turned
from app.engine.chess.movegen import Move, exposed, in_check, legal_moves
from app.engine.chess.state import Effect
from app.engine.events.catalog import base_id, is_upgraded

Payload = dict[str, Any]

CARDS: dict[str, ChessCard] = {card.id: card for card in CHESS_DECK}
# By level: the gain that plays a card, in centipawns; the moves each comparison looks ahead; the
# positions a whole hand may cost.
MARGIN = {"beginner": 260, "casual": 190, "club": 130, "strong": 80}
DEPTH = {"beginner": 1, "casual": 1, "club": 2, "strong": 2}
CARD_BUDGET = {"beginner": 4_000, "casual": 8_000, "club": 14_000, "strong": 18_000}
FOR_A_TIME = 40  # each point of a form that will not last counts this much less, in centipawns


@dataclass(frozen=True, slots=True)
class Table:
    """What the cards on the table make of the board and of the search."""

    pos: Position  # with an id on each piece some card marks
    coming: Coming = field(default_factory=dict)
    carries: tuple[Carry, ...] = ()


def table_from_view(view: dict[str, Any], pos: Position, plans_ahead: bool) -> Table:
    """The effects this seat sees, as the search meets them. Every level knows what it played
    itself; what the others announced, and when a card ends, only a level that plans ahead."""
    me = view["you"]
    board = list(pos.board)
    coming: dict[int, list[Change]] = {}
    carries: list[Carry] = []
    ids = 0
    for shown in view["cards"]:
        card, owner = CARDS[base_id(shown["id"])], shown["owner"]
        uids, data = [], []
        for marked in shown["pieces"]:
            ids += 1
            sq = square(marked["square"])
            board[sq] |= ids << 6
            uids.append(ids)
            if marked["back"] is not None:
                data.append(KINDS.index(marked["back"]))
        for _ in range(shown["marks"] - len(uids)):  # gone, or out of sight: on no square
            ids += 1
            uids.append(ids)
            data += [0] if data else []
        effect = Effect(
            card_id=card.id,
            owner=owner,
            at=0,
            until=0,
            upgraded=shown["upgraded"],
            squares=tuple(square(name) for name in shown["squares"]),
            uids=tuple(uids),
            data=tuple(data),
        )
        # the turns of the card's side, the table's own being white's, come 2 moves apart
        ours = view["colors"][owner] if owner is not None else "white"
        mine = ours == me["color"]
        if not shown["live"]:
            if plans_ahead or owner == me["seat"]:
                coming.setdefault(2 if mine else 1, []).append(_starts(card, effect))
        elif shown["turns"] is not None and plans_ahead:
            coming.setdefault(2 * shown["turns"] - (not mine), []).append(_ends(card, effect))
        acts = type(card).carry is not ChessCard.carry and not uids and view["second_move"] is None
        if acts and shown["live"] and owner == me["seat"]:
            carries.append(_carries(card, shown["upgraded"]))
    return Table(
        replace(pos, board=tuple(board)),
        {ply: tuple(changes) for ply, changes in coming.items()},
        tuple(carries),
    )


# Both wait when the match would make them wait (the golden rule, ``turns.py``): the search never
# stands in a position with a king to take.
def _starts(card: ChessCard, effect: Effect) -> Change:
    def start(pos: Position) -> Position:
        if any(square_of(pos, uid) < 0 for uid in effect.uids):
            return pos  # one of the pieces is gone
        after = card.change(pos, effect)
        waits = exposed(after) or (in_check(after) and not in_check(pos))
        return pos if waits else after

    return start


def _ends(card: ChessCard, effect: Effect) -> Change:
    def end(pos: Position) -> Position:
        if effect.uids and all(square_of(pos, uid) < 0 for uid in effect.uids):
            return pos
        after = card.undo(pos, effect)
        new_check = in_check(after) and not in_check(pos)
        return pos if exposed(after) or (new_check and not card.uncovers) else after

    return end


def _carries(card: ChessCard, up: bool) -> Carry:
    return lambda pos, move: card.carry(pos, move, up)


class _Spent(Exception):
    """The budget of the whole reading is over."""


class BoardReading:
    """A ``Reading`` made of short searches, all to the same depth so that they compare."""

    def __init__(self, table: Table, level: str) -> None:
        self.table = table
        self.pos = table.pos
        self.color = table.pos.turn
        self.up = False
        self.depth = DEPTH[level]
        self.left = CARD_BUDGET[level]
        self._base: tuple[int, Move | None] | None = None

    def best(self) -> int:
        return self._known()[0]

    def move(self) -> Move | None:
        return self._known()[1]

    def _known(self) -> tuple[int, Move | None]:
        if self._base is None:
            self._base = self.search(self.pos, self.table.coming, self.table.carries)
        return self._base

    def gain(self, card: ChessCard, squares: tuple[int, ...]) -> int:
        pos, effect = self._effect(card, squares)
        coming, carries = self.table.coming, self.table.carries
        if card.at_once:
            after = card.change(pos, effect)
            if exposed(after) or (in_check(after) and not in_check(pos)):
                return 0  # it would only wait
            pos, carries = after, (*carries, _carries(card, self.up))
        else:
            coming = {**coming, 2: (*coming.get(2, ()), _starts(card, effect))}
        return self.search(pos, coming, carries)[0] - self.best()

    def _effect(self, card: ChessCard, squares: tuple[int, ...]) -> tuple[Position, Effect]:
        """The card on these squares, with an id on each piece that stands there."""
        board, uids = list(self.pos.board), []
        for i, sq in enumerate(squares):
            if board[sq]:
                if not uid_of(board[sq]):
                    board[sq] |= (50 + i) << 6
                uids.append(uid_of(board[sq]))
        seat = 0  # the search asks nobody whose it is
        return replace(self.pos, board=tuple(board)), Effect(
            card.id, seat, 0, 0, self.up, squares, tuple(uids)
        )

    def search(
        self, pos: Position, coming: Coming, carries: Sequence[Carry]
    ) -> tuple[int, Move | None]:
        moves = legal_moves(pos)
        if not moves:
            return (-MATE if in_check(pos) else 0), None
        searcher = Searcher(self.left, coming, carries=carries)
        move, score, _ = searcher.best(pos, moves, self.depth)
        self.left -= searcher.nodes
        if self.left <= 0:
            raise _Spent
        return score, move


def card_to_play(view: dict[str, Any], table: Table, level: str) -> Payload | None:
    """The card in hand that gives most, if that is as clear as the level needs."""
    me = view["you"]
    reading = BoardReading(table, level)
    top: tuple[int, int, tuple[int, ...]] | None = None
    seen: set[str] = set()
    try:
        if not me["saving"] and reading.best() > MATE - 100:
            return None  # a mate is on the board: play it
        for index in me["playable_cards"]:
            card_id = me["chaos_hand"][index]
            if card_id in seen:
                continue
            seen.add(card_id)
            reading.up = is_upgraded(card_id)
            card, need = CARDS[base_id(card_id)], _need(me["needs"][index])
            wish = card.reads(reading, need)
            if wish and wish.gain >= MARGIN[level] and (top is None or wish.gain > top[0]):
                top = wish.gain, index, wish.squares
    except _Spent:
        pass  # what it saw so far is what it knows
    if top is None and me["saving"]:  # anything but losing now
        index = me["playable_cards"][0]
        top = 0, index, _need(me["needs"][index]).suggest
    if top is None:
        return None
    _, index, squares = top
    return {"kind": "play_card", "index": index, "squares": [square_name(sq) for sq in squares]}


def _need(shown: dict[str, Any]) -> Need:
    def squares(names: Sequence[str]) -> tuple[int, ...]:
        return tuple(square(name) for name in names)

    sets = shown["sets"]
    return Need(
        shown["count"],
        squares(shown["options"]),
        None if sets is None else tuple(squares(names) for names in sets),
        squares(shown["suggest"]),
    )


def offer_to_take(view: dict[str, Any], table: Table, level: str) -> Payload:
    """The offer whose best move is worth most; a form that will not last counts a little less."""
    reading = BoardReading(table, level)
    top = (-MATE * 2, 0)
    try:
        for index, offer in enumerate(view["you"]["offers"]):
            pos = turned(table.pos, {square(offer["square"]): offer["to"]})
            score = reading.search(pos, table.coming, table.carries)[0]
            if offer["turns"]:
                score -= FOR_A_TIME * VALUES[offer["to"]]
            top = max(top, (score, -index))
    except _Spent:
        pass
    return {"kind": "choose", "index": -top[1]}
