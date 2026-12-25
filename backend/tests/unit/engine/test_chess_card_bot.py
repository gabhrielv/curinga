"""The chess AI and its cards (wave 1 spec §12.4): it reads each one from the board, never by
chance, and how clear the gain must be is its level."""

from __future__ import annotations

import time
from dataclasses import replace
from typing import Any

import pytest

from app.engine.bots.chess import LEVELS as BOT_LEVELS
from app.engine.bots.chess import AskStockfish, decide, is_clean, plan, position_from_view
from app.engine.bots.chess_cards import CARD_BUDGET, BoardReading, table_from_view
from app.engine.bots.chess_search import Searcher
from app.engine.chess.board import (
    AMAZON_PROMOTIONS,
    VALUES,
    WHITE,
    Position,
    color_of,
    from_fen,
    kind_of,
    square,
)
from app.engine.chess.cards import CHESS_DECK
from app.engine.chess.cards.base import ChessCard, turned
from app.engine.chess.movegen import attacked, legal_moves, make, pseudo_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessState, Effect, Offer, Phase
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity
from tests.unit.engine.chess_helpers import chaos_match, mirrored, play_card, play_moves, squares
from tests.unit.engine.test_chess_deck import go, play, quiet, scene

R = ChessRules()
LEVELS = ("beginner", "casual", "club", "strong")


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(bytes(16), f"bots:{n}")


def asked(state: ChessState, level: str = "strong", rules: ChessRules = R) -> dict[str, Any]:
    payload = decide(rules.view(state, rules.seat_to_move(state)), level, rng())
    assert payload is not None
    return payload


def step(state: ChessState, level: str = "strong", rules: ChessRules = R) -> ChessState:
    """What the AI sends, as the server takes it."""
    seat = rules.seat_to_move(state)
    return rules.apply(state, rules.parse_action(seat, asked(state, level, rules))).state


# --------------------------------------------------------------- one position each way
# card: (a position where it is plainly good, one where it is not)
READINGS = {
    # the rook takes a defended knight and nothing can take it back
    "chess.shield": (
        "4k3/1p3ppp/2n5/8/8/8/5PPP/2R3K1 w - - 0 30",
        "4k3/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 30",
    ),
    # the rook takes a defended knight and is gone before anything takes it back
    "chess.haste": (
        "4k3/1p3ppp/2n5/8/8/8/5PPP/2R3K1 w - - 0 30",
        "4k3/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30",
    ),
    # a free pawn on its way
    "chess.mutation": (
        "6k1/5ppp/8/P7/8/8/5PPP/6K1 w - - 0 30",
        "6k1/pppppppp/8/8/8/8/PPPPPPPP/6K1 w - - 0 30",
    ),
    # my pawn promotes on the sixth; a pawn in the way of it takes the point away
    "chess.coronation": (
        "6k1/5ppp/8/P7/8/8/5PPP/6K1 w - - 0 30",
        "6k1/5ppp/p7/P7/8/8/5PPP/6K1 w - - 0 30",
    ),
    # my knight for their rook
    "chess.role_swap": (
        "3r2k1/5ppp/8/8/8/2N5/5PPP/6K1 w - - 0 30",
        "3n2k1/5ppp/8/8/8/2R5/5PPP/6K1 w - - 0 30",
    ),
    # a piece behind, with pieces to change
    "chess.metamorphosis": (
        "1n1qk3/5ppp/8/8/8/2N2N2/5PPP/2B3K1 w - - 0 30",
        "6k1/5ppp/8/8/8/2N2N2/5PPP/2BQ2K1 w - - 0 30",
    ),
    # their queen roams the board, my king and pawns stay at home
    "chess.lava": (
        "3q2k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30",
        "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30",
    ),
    "chess.ice": (
        "3q2k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30",
        "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30",
    ),
    "chess.wall": (
        "3q2k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30",
        "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30",
    ),
    # a knight steps up to where it looks at the queen, behind the Fog
    "chess.fog": (
        "6k1/5ppp/8/3q4/8/8/P4PPP/1N4K1 w - - 0 30",
        "6k1/5ppp/8/8/8/8/P4PPP/1N4K1 w - - 0 30",
    ),
}


def test_every_reading_of_its_own_is_tested() -> None:
    """A card that keeps the default reading needs nothing here (wave 1 spec §12.8)."""
    own = {card.id for card in CHESS_DECK if type(card).reads is not ChessCard.reads}
    assert own <= set(READINGS), "a good and a bad position for each card that writes `reads`"


@pytest.mark.parametrize("black", [False, True], ids=["white", "black"])
@pytest.mark.parametrize("card_id", READINGS)
def test_it_plays_the_card_where_it_is_good_and_keeps_it_where_it_is_not(
    card_id: str, black: bool
) -> None:
    good, bad = READINGS[card_id]
    for fen, plays in ((good, True), (bad, False)):
        fen = mirrored(fen) if black else fen
        payload = asked(chaos_match(R, fen, white=[card_id], black=[card_id]))
        assert (payload["kind"] == "play_card") == plays, (fen, payload)


# ----------------------------------------------------------------------- around the card
MATED = "4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 30"  # e8e1 mates on the back rank


@pytest.mark.parametrize("level", LEVELS)
def test_any_level_saves_itself_from_a_mate(level: str) -> None:
    state = chaos_match(R, MATED, white=["chess.lava", "chess.wall"])
    state = play_moves(R, state, "e8e1")
    assert R.saving(state)
    after = step(state, level)
    assert not R.saving(after) and after.phase is Phase.PLAYING
    assert [play.card_id for play in after.plays] == ["chess.wall"]
    step(after, level)  # and goes on


def test_the_beginner_needs_a_plainer_gain() -> None:
    """The same good positions: the beginner lets some pass, and never plays more than the club
    level, nor that one more than the strong."""
    played = {
        level: [
            card_id
            for card_id, (good, _) in READINGS.items()
            if asked(chaos_match(R, good, white=[card_id]), level)["kind"] == "play_card"
        ]
        for level in LEVELS
    }
    assert set(played["beginner"]) < set(played["club"]) <= set(played["strong"])


def test_it_shields_the_piece_it_meant_to() -> None:
    state = chaos_match(R, READINGS["chess.shield"][0], white=["chess.shield"])
    state = step(step(state))
    assert state.pos.shielded == {square("c6")} and kind_of(state.pos.board[square("c6")]) == "r"


def test_a_haste_is_two_moves_that_belong_together() -> None:
    """The rook takes the knight that the pawn defends, and the second move takes it home."""
    state = chaos_match(R, READINGS["chess.haste"][0], white=["chess.haste"])
    state = step(step(state))
    assert state.pos.second and [ply.capture for ply in state.history] == ["n"]
    state = step(state)
    assert R.seat_to_move(state) == 1 and not attacked(state.pos.board, state.history[-1].lands, 1)


@pytest.mark.parametrize("level", LEVELS)
def test_a_pair_of_moves_is_always_compared_to_the_end(level: str) -> None:
    """In an open middlegame there are over a thousand pairs: even the smallest budget has to
    see them all once, or the first move of the list would be played."""
    fen = "r1b2rk1/ppq2ppp/2nbpn2/3p4/3P4/2NBPN2/PP1B1PPP/R2Q1RK1 w - - 0 12"
    state = play_card(R, chaos_match(R, fen, white=["chess.haste"]), "chess.haste")
    searchers: list[Searcher] = []

    class Spy(Searcher):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            searchers.append(self)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("app.engine.bots.chess.Searcher", Spy)
        asked(state, level)
    assert [searcher.depth >= 1 for searcher in searchers] == [True]


def test_a_haste_in_hand_does_not_keep_the_other_cards_from_being_read() -> None:
    fen = "r1b2rk1/ppq2ppp/2nbpn2/3p4/3P4/2NBPN2/PP1B1PPP/R2Q1RK1 w - - 0 12"
    view = R.view(chaos_match(R, fen, white=["chess.haste", "chess.shield", "chess.lava"]), 0)
    reading = BoardReading(table_from_view(view, position_from_view(view), True), "strong")
    haste, shield, _ = (R.turns.card(card_id) for card_id in view["you"]["chaos_hand"])
    reading.gain(haste, ())
    assert reading.left > CARD_BUDGET["strong"] / 2
    reading.gain(shield, ())


def test_it_leaves_the_second_move_out_when_every_one_loses() -> None:
    """The rook holds the knight and the king holds the rook: whatever moves, one is lost."""
    fen = "6k1/8/8/7p/3q4/7P/3N4/3RK3 w - - 0 30"
    state = play_moves(
        R, play_card(R, chaos_match(R, fen, white=["chess.haste"]), "chess.haste"), "h3h4"
    )
    assert state.pos.second
    for level in LEVELS[1:]:
        assert asked(state, level) == {"kind": "end_turn"}
    assert R.seat_to_move(step(state)) == 1


def test_it_takes_the_offer_worth_most() -> None:
    """The knight that turns into a bishop takes the queen on its diagonal, whatever else is
    offered and in whatever order."""
    fen = "6k1/5pp1/7p/4q3/8/2N5/5PPP/1R4K1 w - - 0 30"
    state = play_card(R, chaos_match(R, fen, white=["chess.metamorphosis"]), "chess.metamorphosis")
    wanted = Offer(square("c3"), "b", 0)
    others = (Offer(square("b1"), "c", 3), Offer(square("f2"), "b", 3))
    (effect,) = state.effects
    for offers in ((wanted, *others), (*others, wanted)):
        ready = replace(state, effects=(replace(effect, offers=offers),))
        for level in LEVELS:
            assert asked(ready, level) == {"kind": "choose", "index": offers.index(wanted)}
        assert not R.turns.offers(step(ready))


class Windfall(ChessCard):
    """A card nobody taught the AI: it turns my pieces on the first rank into queens."""

    id = "test.windfall"
    rarity = Rarity.COMMON

    def change(self, pos: Position, effect: Effect) -> Position:
        return _first_rank(pos, "q")


class Pitfall(Windfall):
    id = "test.pitfall"

    def change(self, pos: Position, effect: Effect) -> Position:
        return _first_rank(pos, "n")


def _first_rank(pos: Position, kind: str) -> Position:
    rank = range(56, 64) if pos.turn == WHITE else range(0, 8)
    return turned(pos, {sq: kind for sq in rank if pos.board[sq] and sq not in pos.kings})


def test_a_new_card_is_read_by_what_it_changes_alone(monkeypatch: pytest.MonkeyPatch) -> None:
    deck = (*CHESS_DECK, Windfall(), Pitfall())
    monkeypatch.setattr("app.engine.bots.chess_cards.CARDS", {card.id: card for card in deck})
    rules = ChessRules(deck)
    fen = "6k1/5pp1/7p/8/8/8/5PPP/RN4K1 w - - 0 30"
    for card_id, plays in (("test.windfall", True), ("test.pitfall", False)):
        payload = asked(chaos_match(rules, fen, white=[card_id]), rules=rules)
        assert (payload["kind"] == "play_card") == plays


# ---------------------------------------------------------------- what it knows of the chaos
def test_it_reads_the_board_as_the_cards_left_it() -> None:
    fen = "r3k3/p6p/8/8/8/1N6/P6P/4K2R w K - 0 30"
    state = chaos_match(R, fen, white=["chess.mutation", "chess.wall"], black=["chess.shield"])
    state = play_card(R, play_card(R, state, "chess.mutation"), "chess.wall", "e4 e5")
    pos = position_from_view(R.view(state, 0))
    assert pos.promotions[0] == AMAZON_PROMOTIONS and pos.walls == {square("e4"), square("e5")}
    state = play_moves(R, state, "b3c5")
    state = play_moves(R, play_card(R, state, "chess.shield"), "a8b8")
    assert position_from_view(R.view(state, 0)).shielded == {square("b8")}


def test_an_end_that_would_uncover_a_king_waits_in_the_search_too() -> None:
    """The match makes it wait (the golden rule); without that, the search took the king."""
    fen = "4r1k1/5ppp/8/8/8/8/5PPP/4K3 w - - 0 30"
    state = chaos_match(R, fen)
    walls = squares("e4 a4")
    wall = Effect("chess.wall", 1, state.turns - 5, state.turns + 1, squares=walls)
    state = replace(state, effects=(wall,), pos=replace(state.pos, walls=frozenset(walls)))
    view = R.view(state, 0)
    (end,) = table_from_view(view, position_from_view(view), plans_ahead=True).coming[1]
    kept, gone = (play_moves(R, state, uci).pos for uci in ("g2g3", "e1d1"))
    assert kept.walls == frozenset(walls) and not gone.walls
    for uci, after in (("g2g3", kept), ("e1d1", gone)):
        move = next(
            m for m in legal_moves(state.pos) if (m.frm, m.to) == squares(f"{uci[:2]} {uci[2:]}")
        )
        assert end(make(state.pos, move)).walls == after.walls


def test_a_remembered_position_may_have_a_king_to_take() -> None:
    """In the Fog the AI plays on the board it remembers, where their king may stand in front of
    its shielded piece."""
    pos = replace(from_fen("4k3/8/8/8/8/8/8/4RK2 w - - 0 30"), shielded=frozenset(squares("e1")))
    move = next(m for m in pseudo_moves(pos) if m.to == pos.kings[1])
    assert make(pos, move).board[move.to]


def test_it_reads_a_pair_that_lost_a_piece() -> None:
    """A Troca is announced; its rook takes the very knight of the pair, or the knight goes behind
    the Fog."""
    fen = "2r3k1/5ppp/8/8/8/2N5/1P1P1PPP/3R2K1 b - - 0 30"
    state = chaos_match(R, fen, white=["chess.fog"], black=["chess.role_swap"])
    state = play_card(R, state, "chess.role_swap", "c8 c3")
    taken = play_moves(R, state, "c8c3")
    hidden = play_moves(R, play_card(R, play_moves(R, state, "g8f8"), "chess.fog"), "g1f1")
    for after, seat, left in ((taken, 0, "c3"), (hidden, 1, "c8")):
        (swap,) = [c for c in R.view(after, seat)["cards"] if c["id"] == "chess.role_swap"]
        assert swap["marks"] == 2 and [piece["square"] for piece in swap["pieces"]] == [left]
        for level in LEVELS:
            asked(after, level)


def test_only_a_card_that_acts_through_the_move_makes_it_special() -> None:
    """The others would give the beginner a longer search for as long as they are on."""
    acting = set()
    for card in CHESS_DECK:
        view = R.view(play(scene(card)), 0)
        if table_from_view(view, position_from_view(view), plans_ahead=True).carries:
            acting.add(card.id)
    assert acting == {"chess.shield", "chess.haste"}


def test_stockfish_plays_only_a_board_without_any_card() -> None:
    fen = "r3k3/p6p/8/8/8/1N6/P6P/4K2R w K - 0 30"
    bare = chaos_match(R, fen)
    assert is_clean(R.view(bare, 0))
    assert isinstance(plan(R.view(bare, 0), "strong", rng()), AskStockfish)
    for card in CHESS_DECK:
        state = chaos_match(R, fen, white=[card.id])
        if R.turns.blocked(state, 0, 0) is not None:
            continue
        state = play_card(
            R, state, card.id, " ".join(R.view(state, 0)["you"]["needs"][0]["suggest"])
        )
        assert not is_clean(R.view(state, 0)), card.id


def test_the_strong_level_moves_away_from_the_lava_that_is_announced() -> None:
    fen = "4k3/pppppppp/8/8/3N4/8/PPPPPPPP/4K3 b - - 0 30"
    state = chaos_match(R, fen, black=["chess.lava"])
    lava = Effect("chess.lava", 1, state.turns + 2, state.turns + 10, squares=(square("d4"),))
    state = play_moves(R, replace(state, effects=(lava,), hands=((), ())), "a7a6")
    assert asked(state)["from"] == "d4"


def test_no_level_leaves_a_piece_on_the_live_lava() -> None:
    fen = "4k3/pppppppp/8/8/8/8/PPPPPPPP/1N2K3 w - - 0 30"
    state = chaos_match(R, fen)
    burning = tuple(square(name) for name in ("c3", "a3"))
    lava = Effect("chess.lava", None, 0, 8, squares=burning)
    state = replace(state, effects=(lava,), pos=replace(state.pos, lava=frozenset(burning)))
    for level in LEVELS:
        assert asked(state, level)["to"] not in ("c3", "a3")


@pytest.mark.parametrize("card", [c for c in CHESS_DECK if c.turns], ids=lambda c: c.id)
def test_it_knows_when_a_card_starts_and_when_it_ends(card: ChessCard) -> None:
    """The search's calendar against the match itself, seen by whoever is to move."""
    state, dice = play(scene(card)), rng()
    for _ in range(4):
        if not state.effects:
            return
        view = R.view(state, R.seat_to_move(state))
        coming = table_from_view(view, position_from_view(view), plans_ahead=True).coming
        walk, moves = state, 0
        while len(R.turns.live(walk)) == len(R.turns.live(state)):
            walk, moves = go(walk, quiet(walk, dice)), moves + 1
        assert moves == min(coming)
        state = go(state, quiet(state, dice))


# ------------------------------------------------------------------------------ whole matches
def test_the_same_view_and_stream_give_the_same_card() -> None:
    state = chaos_match(R, READINGS["chess.lava"][0], white=[card.id for card in CHESS_DECK[:3]])
    assert asked(state) == asked(state)


def test_the_card_decision_keeps_to_its_budget() -> None:
    """At most 2.5 s on the development machine for the strong level, with a full hand in an open
    middlegame; the assertion leaves room for a slower CI."""
    fen = "r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 10"
    budgets = [CARD_BUDGET[level] for level in LEVELS]
    assert budgets == sorted(budgets)
    state = chaos_match(R, fen, white=["chess.haste", "chess.shield", "chess.wall"])
    started = time.perf_counter()
    asked(state)
    assert time.perf_counter() - started < 12


def shorten(monkeypatch: pytest.MonkeyPatch) -> None:
    """The same readings with short searches, so that whole matches fit in a test."""
    for level in LEVELS:
        monkeypatch.setitem(BOT_LEVELS, level, replace(BOT_LEVELS[level], budget=600))
        monkeypatch.setitem(CARD_BUDGET, level, 3_000)


def whole_match(level: str, n: int, reader: int | None = None) -> ChessState:
    """The AI against itself. With a ``reader``, only that seat plays its cards."""
    state = R.setup(chaos_match(R, clock_ms=0).config, n.to_bytes(16, "big"))
    stream = rng(n)
    while state.phase is Phase.PLAYING and len(state.history) < 160:
        seat = R.seat_to_move(state)
        view = R.view(state, seat)
        if reader not in (None, seat):
            kinds = [kind for kind in view["you"]["legal"] if kind != "play_card"]
            view = {**view, "you": {**view["you"], "legal": kinds}}
        # without its cards, a mate they could answer is lost
        payload = decide(view, level, stream) or {"kind": "resign"}
        state = R.apply(state, R.parse_action(seat, payload)).state
    return state


@pytest.mark.slow
@pytest.mark.parametrize("level", LEVELS)
@pytest.mark.parametrize("n", range(3))
def test_every_level_plays_whole_matches_with_its_cards(
    level: str, n: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    shorten(monkeypatch)
    state = whole_match(level, n)
    assert state.phase is not Phase.PLAYING or len(state.history) == 160
    seats = {play.seat for play in state.plays if play.seat is not None}
    assert seats if level == "beginner" else seats == {0, 1}  # the beginner lets chances pass


def came_out_ahead(state: ChessState, seat: int) -> bool:
    if state.result is not None:
        return state.result.winners == (seat,)
    worth = [0, 0]
    for p in state.pos.board:
        if p:
            worth[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
    return worth[seat] > worth[1 - seat]


@pytest.mark.slow
@pytest.mark.parametrize("batch", range(3))
def test_reading_its_cards_beats_keeping_them(batch: int, monkeypatch: pytest.MonkeyPatch) -> None:
    """The same AI on both sides, and only one of them plays its cards: it comes out ahead in
    most matches of every three. One match alone says little."""
    shorten(monkeypatch)
    matches = range(batch * 3, batch * 3 + 3)
    ahead = [n for n in matches if came_out_ahead(whole_match("club", n, n % 2), n % 2)]
    assert len(ahead) >= 2, ahead


def test_a_card_payload_is_one_the_server_takes() -> None:
    for card_id, (good, _) in READINGS.items():
        state = chaos_match(R, good, white=[card_id])
        payload = asked(state)
        action = R.parse_action(0, payload)
        assert action == Action("play_card", 0, index=0, squares=action.squares)
        assert [play.card_id for play in R.apply(state, action).state.plays] == [card_id]
