"""The chess bot's own brain (spec F3 §6): it mates, keeps off the Lava, stays in its budget, plays
the book, reads the Fog's memory, decides the same from the same view and beats a random mover."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.bots.chess import LEVELS, decide, position_from_view, understood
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


def test_only_a_level_that_sees_the_ice_knocks_the_queen_out() -> None:
    view = _iced_view(ICE_KNOCK, "f3")
    assert decide(view, "club", rng()) == {
        "kind": "move",
        "from": "g1",
        "to": "f3",
        "promotion": None,
    }
    for n in range(8):  # the beginner sees a knight left en prise, whatever its slip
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


def test_a_beginner_s_slip_is_one_of_the_four_best_moves_and_never_far_below_the_best() -> None:
    state = play_moves(R, R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6")
    view = R.view(state, 0)
    level = LEVELS["beginner"]
    pos = position_from_view(view)
    _, best, ranked = Searcher(level.budget, exact=True).best(pos, legal_moves(pos))
    near = {uci(m) for m, score in ranked[:4] if score >= best - level.margin}
    played = set()
    for n in range(60):
        payload = decide(view, "beginner", rng(n))
        assert payload is not None
        played.add(payload["from"] + payload["to"])
    assert played <= near and len(played) > 1  # it slips sometimes, never further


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
    monkeypatch.setitem(LEVELS, "beginner", replace(LEVELS["beginner"], wobble=0))
    games = range(batch * 10, batch * 10 + 10)
    assert [n for n in games if play_against_random(n % 2, n) != (n % 2,)] == []
