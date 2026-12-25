"""The chess bot's own brain (spec F3 §6): it mates, keeps off the Lava, stays in its budget, plays
the book, reads the Fog's memory, decides the same from the same view and beats a random mover."""

from __future__ import annotations

from dataclasses import replace
from itertools import pairwise
from typing import Any

import pytest

from app.engine.bots.chess import (
    AskStockfish,
    decide,
    plan,
    position_from_view,
    understood,
)
from app.engine.bots.chess_levels import LEVELS
from app.engine.bots.chess_search import Searcher
from app.engine.chess.board import WHITE, Position, from_fen, square, square_name
from app.engine.chess.movegen import Move, in_check, legal_moves, make
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase
from app.engine.core.rng import Rng
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves, position

R = ChessRules()


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(bytes(16), f"bots:{n}")


def searched(pos: Position, budget: int = 5_000) -> Move:
    move, _, _ = Searcher(budget).best(pos, legal_moves(pos))
    return move


def uci(move: Move) -> str:
    return square_name(move.frm) + square_name(move.to) + move.promotion


def mated(pos: Position) -> bool:
    return in_check(pos) and not legal_moves(pos)


def forces_mate_in_two(pos: Position, move: Move) -> bool:
    child = make(pos, move)
    replies = legal_moves(child)
    return bool(replies) and all(
        any(mated(make(make(child, r), m)) for m in legal_moves(make(child, r))) for r in replies
    )


# Combined pieces (Chanceler c = rook + knight, Arcebispo a = bishop + knight) mate with both atoms.
MATES_IN_ONE = {
    "back rank": position("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"),
    "Arcebispo, smothered": position("6rk/6pp/8/8/8/8/8/6K1 w - - 0 1", e5=(WHITE, "a")),
    "Chanceler, a jump into a rook's check": position(
        "2k5/8/1K6/8/8/8/8/8 w - - 0 1", e6=(WHITE, "c")
    ),
}
MATES_IN_TWO = {
    "queen sacrifice": position("r1b2k1r/ppp1bppp/8/1B1Q4/5q2/2P5/PPP2PPP/R3R1K1 w - - 1 1"),
    "Chanceler": position("2k5/8/3K4/8/8/8/8/8 w - - 0 1", a1=(WHITE, "c")),
    "Arcebispo": position("1k6/8/K7/8/8/8/8/8 w - - 0 1", g8=(WHITE, "a")),
}


@pytest.mark.parametrize("name", MATES_IN_ONE)
def test_it_mates_in_one(name: str) -> None:
    pos = MATES_IN_ONE[name]
    assert mated(make(pos, searched(pos)))


@pytest.mark.parametrize("name", MATES_IN_TWO)
def test_it_mates_in_two(name: str) -> None:
    pos = MATES_IN_TWO[name]
    assert not any(mated(make(pos, m)) for m in legal_moves(pos))  # no shortcut in one
    assert forces_mate_in_two(pos, searched(pos, LEVELS["strong"].budget))


QUIET = "4k3/pppppppp/8/8/3N4/8/PPPPPPPP/4K3 w - - 0 1"


def test_stepping_onto_the_lava_weighs_against_a_move() -> None:
    develop = from_fen("4k3/pppppppp/8/8/8/8/PPPPPPPP/1N2K3 w - - 0 1")
    assert uci(searched(develop)) == "b1c3"
    lava = frozenset({square("c3"), square("a3")})
    assert searched(replace(develop, lava=lava)).lands not in lava


ICE_KNOCK = "7k/8/8/8/5q2/8/8/K5N1 w - - 0 1"  # g1-f3 slides into f4 and knocks the queen out


def _iced_view(fen: str, ice: str) -> dict[str, object]:
    state = chaos_match(R, fen)
    pos = replace(state.pos, ice=frozenset(square(s) for s in ice.split()))
    return R.view(replace(state, pos=pos), 0)


def test_each_level_understands_its_share_of_the_chaos() -> None:
    """Spec F3 §6.2: the beginner sees neither the Ice's slide nor what is announced; the casual and
    the club levels see what is live; the strong level also plans for the announced cards."""
    state = play_moves(R, chaos_match(R, black=["chess.lava"]), "a2a3")
    state = play_moves(R, play_card(R, state, "chess.lava", "b3 b4 c6 d6"), "h7h6")
    state = replace(state, pos=replace(state.pos, ice=frozenset({square("f3")})))
    view = R.view(state, 0)
    pos = position_from_view(view)
    beginner, casual, club, strong = (understood(view, pos, LEVELS[name]) for name in LEVELS)
    assert beginner.pos.ice == frozenset() and not beginner.coming
    for middle in (casual, club):
        assert middle.pos.ice == {square("f3")} and not middle.coming
    assert strong.pos.ice == {square("f3")} and strong.coming


def test_only_a_level_that_sees_the_ice_knocks_the_queen_out(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    view = _iced_view(ICE_KNOCK, "f3")
    assert decide(view, "club", rng()) == {
        "kind": "move",
        "from": "g1",
        "to": "f3",
        "promotion": None,
    }
    # all the beginner sees is a knight left en prise, which it does only by mistake
    monkeypatch.setitem(LEVELS, "beginner", replace(LEVELS["beginner"], slips=0))
    for n in range(8):
        payload = decide(view, "beginner", rng(n))
        assert payload is not None and (payload["from"], payload["to"]) != ("g1", "f3")


def test_the_search_never_goes_past_its_budget() -> None:
    pos = from_fen(QUIET)
    for budget in (300, 1_000, 5_000):
        searcher = Searcher(budget)
        searcher.best(pos, legal_moves(pos))
        assert searcher.nodes <= budget + 1  # the node that finds the budget spent stops it


def test_the_opening_comes_from_the_book() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    view = R.view(state, 0)
    assert view["in_book"]
    payload = decide(view, "strong", rng())
    assert payload is not None
    assert payload["from"] + payload["to"] in book_moves(state.pos)


def test_the_same_view_and_stream_give_the_same_decision() -> None:
    state = play_moves(
        R, R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6"
    )  # out of the book
    view = R.view(state, 0)
    assert not view["in_book"]
    assert decide(view, "club", rng(3)) == decide(view, "club", rng(3))


def _fogged(moves: str, then: str) -> ChessState:
    """White plays its Fog after these moves, and moves: black answers in the Fog."""
    state = play_moves(R, chaos_match(R, white=["chess.fog"]), moves)
    return play_moves(R, play_card(R, state, "chess.fog"), then)


def test_in_the_fog_the_bot_plays_against_the_pieces_it_remembers() -> None:
    state = _fogged("e2e4 e7e5", "g1f3")
    view = R.view(state, 1)
    assert not any(ch.isupper() for ch in view["board"])
    pos = position_from_view(view)
    assert pos.board[square("g1")] and pos.board[square("e4")]  # remembered where they were seen
    payload = decide(view, "club", rng())
    assert payload is not None
    allowed = {(m["from"], m["to"]) for m in view["you"]["moves"]}
    assert (payload["from"], payload["to"]) in allowed


def test_in_the_fog_the_bot_remembers_only_the_hidden_half() -> None:
    """What stands on my own half is in sight: a piece remembered there that has gone is gone, and
    a king seen in my half is not also remembered on its old square."""
    state = _fogged("e2e4 d7d5", "a2a3")
    view = R.view(state, 1)
    memory = view["you"]["memory"]
    e6, e5 = square("e6"), square("e5")
    view["you"]["memory"] = memory[:e6] + "N" + memory[e6 + 1 :]  # remembered on e6, now gone
    view["board"] = view["board"][:e5] + "K" + view["board"][e5 + 1 :]  # white's king seen on e5
    pos = position_from_view(view)
    assert pos.board[square("e4")] and pos.board[square("g1")]  # white's half, as remembered
    assert not pos.board[e6]  # black's own half is in sight: e6 is empty
    assert pos.board[e5] and not pos.board[square("e1")]  # one white king, the seen one


def test_the_bot_knows_which_pieces_the_ice_holds() -> None:
    state = play_card(R, chaos_match(R, white=["chess.ice"]), "chess.ice", "e4 b5 c6 h3")
    state = play_moves(R, state, "e2e4 e7e5")  # the Ice forms under the pawn on e4
    pos = position_from_view(R.view(state, 0))
    assert pos.locked == {square("e4")}


def test_a_bot_with_nothing_to_decide_sends_nothing() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    assert decide(R.view(state, 1), "club", rng()) is None


# ------------------------------------------------------------------ mistakes made on purpose
CLEAN = "a2a3 h7h6 h2h3 a7a6"  # out of the book, with nothing on the table: Stockfish's


def clean_view(moves: str = CLEAN) -> dict[str, Any]:
    return R.view(play_moves(R, R.setup(ChessConfig(white=0), bytes(16)), moves), 0)


def always_slips(monkeypatch: pytest.MonkeyPatch, cost: int) -> None:
    line = replace(LEVELS["beginner"], slips=100, slip_cost=cost)
    monkeypatch.setitem(LEVELS, "beginner", line)


def test_a_level_slips_in_normal_chess_as_often_as_its_line_says() -> None:
    view = clean_view()
    for name, level in LEVELS.items():
        asked = sum(isinstance(plan(view, name, rng(n)), AskStockfish) for n in range(300))
        assert abs(asked / 3 - (100 - level.slips)) <= (8 if level.slips else 0)
    assert LEVELS["beginner"].slips > LEVELS["casual"].slips > 0


def test_a_slip_costs_something_and_never_more_than_its_line_says(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fen = "r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 10"
    view = R.view(chaos_match(R, fen), 0)
    pos = position_from_view(view)
    _, best, ranked = Searcher(LEVELS["beginner"].budget, exact=True).best(pos, legal_moves(pos))
    lost = {uci(move): best - score for move, score in ranked}
    for cost in (80, 400):
        always_slips(monkeypatch, cost)
        played = []
        for n in range(40):
            payload = decide(view, "beginner", rng(n))
            assert payload is not None
            played.append(lost[payload["from"] + payload["to"]])
        assert min(played) >= 0 and cost / 2 < max(played) <= cost
        assert len(set(played)) > 4  # now a small one, now a big one


def test_a_level_looks_at_every_move_once_however_little_it_may_visit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """In a busy position a beginner's budget ended before its last move was looked at: what it
    then played was the first move of a list, whatever it lost."""
    fen = "2rqkb1r/ppp1pppp/2n1bn2/8/3PpB2/2NQ1N2/PPP2PPP/R3KB1R w KQk - 0 8"
    view = R.view(chaos_match(R, fen), 0)
    pos = position_from_view(view)
    look = Searcher(10**6, exact=True)
    _, best, ranked = look.best(pos, legal_moves(pos), deepest=1)
    assert look.nodes > 3 * LEVELS["beginner"].budget
    lost = {uci(move): best - score for move, score in ranked}
    for slips, most in ((100, 300), (0, 0)):
        line = replace(LEVELS["beginner"], slips=slips, slip_cost=300)
        monkeypatch.setitem(LEVELS, "beginner", line)
        for n in range(20):
            payload = decide(view, "beginner", rng(n))
            assert payload is not None and lost[payload["from"] + payload["to"]] <= most


def test_a_slip_is_never_one_that_costs_far_more(monkeypatch: pytest.MonkeyPatch) -> None:
    """The queen was just taken: anything but taking back loses nine pawns."""
    always_slips(monkeypatch, 300)
    state = chaos_match(R, "4k3/pp3ppp/8/8/8/2q5/PP1P1PPP/4K3 w - - 0 20")
    for n in range(12):
        payload = decide(R.view(state, 0), "beginner", rng(n))
        assert payload is not None and payload["to"] == "c3"


def test_a_slip_may_miss_a_mate_and_the_best_move_never_does(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    view = R.view(chaos_match(R, "6k1/5ppp/8/8/8/8/5PPP/RR4K1 w - - 0 1"), 0)

    def mates() -> set[bool]:
        moves = [decide(view, "beginner", rng(n)) for n in range(20)]
        return {move is not None and move["to"][1] == "8" for move in moves}

    always_slips(monkeypatch, 400)
    assert False in mates()
    monkeypatch.setitem(LEVELS, "beginner", replace(LEVELS["beginner"], slips=0))
    assert mates() == {True}


def test_each_level_is_at_least_as_good_as_the_one_before_in_every_number() -> None:
    """A level is one line of numbers, made to be edited: this is what an edit must keep."""
    lines = list(LEVELS.values())
    assert list(LEVELS) == ["beginner", "casual", "club", "strong"]
    for weaker, better in pairwise(lines):
        assert weaker.elo <= better.elo
        assert weaker.slips >= better.slips and weaker.slip_cost >= better.slip_cost
        assert weaker.budget <= better.budget
        assert weaker.sees_ice <= better.sees_ice and weaker.plans_ahead <= better.plans_ahead
        assert weaker.card_gain >= better.card_gain
        assert weaker.card_depth <= better.card_depth
        assert weaker.card_budget <= better.card_budget
    for line in lines:
        assert 1320 <= line.elo <= 3190  # what Stockfish knows how to play at
        assert 0 <= line.slips <= 100 and (line.slips == 0 or line.slip_cost > 0)


def play_against_random(bot: int, n: int) -> tuple[int, ...] | None:
    """One game: the bot on ``bot`` at the beginner's budget, the other seat moving at random."""
    state = R.setup(ChessConfig(white=0, clock_ms=0), n.to_bytes(16, "big"))
    mine, theirs = rng(n), Rng.from_seed(bytes(16), f"random:{n}")
    while state.phase is Phase.PLAYING:
        seat = R.seat_to_move(state)
        view = R.view(state, seat)
        if seat == bot:
            payload = decide(view, "beginner", mine)
            assert payload is not None
            frm, to, promotion = payload["from"], payload["to"], payload["promotion"] or ""
        else:
            move = view["you"]["moves"][theirs.randbelow(len(view["you"]["moves"]))]
            frm, to, promotion = move["from"], move["to"], move["promotion"] or ""
        state = R.apply(state, Action("move", seat, square(frm), square(to), promotion)).state
    return state.result.winners if state.result else None


@pytest.mark.slow
@pytest.mark.parametrize("batch", range(10))
def test_the_search_beats_a_random_mover_in_every_one_of_100_games(
    batch: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Spec F3 §9, in ten batches of ten games (they run side by side in CI). The search at the
    beginner's budget, without the beginner's slips; seats alternate, so it plays white in half."""
    monkeypatch.setitem(LEVELS, "beginner", replace(LEVELS["beginner"], slips=0))
    games = range(batch * 10, batch * 10 + 10)
    assert [n for n in games if play_against_random(n % 2, n) != (n % 2,)] == []
