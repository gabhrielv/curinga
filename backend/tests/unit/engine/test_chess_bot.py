"""The chess bot's own brain (spec F3 §6): it mates, keeps off the Lava, stays in its budget, plays
the book, reads the Fog's memory, decides the same from the same view and beats a random mover."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.bots.chess import LEVELS, decide, position_from_view, understood
from app.engine.bots.chess_eval import evaluate
from app.engine.bots.chess_search import Pending, Searcher
from app.engine.chess.board import WHITE, Position, from_fen, square, square_name
from app.engine.chess.events import FOG
from app.engine.chess.movegen import Move, in_check, legal_moves, make
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.core.rng import Rng
from tests.unit.engine.chess_helpers import position
from tests.unit.engine.test_chess_events import announce, play

R = ChessRules()


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(bytes(16), f"bots:{n}")


def searched(pos: Position, budget: int = 5_000, pending: Pending | None = None) -> Move:
    move, _, _ = Searcher(budget, pending).best(pos, legal_moves(pos))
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


def test_it_takes_a_piece_off_a_square_where_the_lava_opens_next_turn() -> None:
    pos = from_fen(QUIET)
    assert searched(pos).frm != square("d4")  # left alone, the knight stays in the centre
    assert searched(pos, pending=Pending(lava=frozenset({square("d4")}))).frm == square("d4")


def test_stepping_onto_the_lava_weighs_against_a_move() -> None:
    develop = from_fen("4k3/pppppppp/8/8/8/8/PPPPPPPP/1N2K3 w - - 0 1")
    assert uci(searched(develop)) == "b1c3"
    lava = frozenset({square("c3"), square("a3")})
    assert searched(replace(develop, lava=lava)).lands not in lava


def test_the_ice_that_opens_inside_the_search_holds_what_stands_on_it() -> None:
    """The strong level plans for the announced Ice: at the boundary it locks the pieces standing
    there, and a locked piece weighs against its owner."""
    pos = replace(from_fen(QUIET), turn=1)
    reply = next(m for m in legal_moves(pos) if uci(m) == "e8d8")
    child, rest = Searcher(1_000)._child(pos, reply, Pending(ice=frozenset({square("d4")})))
    assert rest is None and child.locked == {square("d4")}
    free = from_fen(QUIET)
    assert evaluate(replace(free, locked=frozenset({square("d4")}))) < evaluate(free)


ICE_KNOCK = "7k/8/8/8/5q2/8/8/K5N1 w - - 0 1"  # g1-f3 slides into f4 and knocks the queen out


def _iced_view(fen: str, ice: str, announced_lava: str = "") -> dict[str, object]:
    state = R.setup(ChessConfig(white=0), bytes(16))
    pos = from_fen(fen)
    state = replace(state, pos=replace(pos, ice=frozenset(square(s) for s in ice.split())))
    if announced_lava:
        state = announce(state, "chess.lava", squares=announced_lava.split())
    return R.view(state, 0)


def test_each_level_understands_its_share_of_the_chaos() -> None:
    """Spec F3 §6.2: the beginner sees neither the Ice's slide nor what is announced and fears the
    Lava little; the club level sees the live Lava and Ice; the strong level also plans for the
    announced terrain."""
    view = _iced_view(ICE_KNOCK, "f3", announced_lava="a3 b4 c6 d6")
    pos = position_from_view(view)
    beginner, club, strong = (understood(view, pos, LEVELS[name]) for name in LEVELS)
    assert beginner[0].ice == frozenset() and beginner[1] is None
    assert club[0].ice == {square("f3")} and club[1] is None
    assert strong[0].ice == {square("f3")} and strong[1] is not None
    assert LEVELS["beginner"].lava_risk < LEVELS["club"].lava_risk == LEVELS["strong"].lava_risk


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
    state = play(R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6")  # out of the book
    view = R.view(state, 0)
    assert not view["in_book"]
    assert decide(view, "club", rng(3)) == decide(view, "club", rng(3))


def test_in_the_fog_the_bot_plays_against_the_pieces_it_remembers() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 e7e5 g1f3")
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
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 d7d5")  # the Fog comes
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
    state = announce(
        R.setup(ChessConfig(white=0), bytes(16)), "chess.ice", squares=["e4", "b5", "c6", "h3"]
    )
    state = play(state, "e2e4 e7e5")  # the Ice forms under the pawn on e4
    pos = position_from_view(R.view(state, 0))
    assert pos.locked == {square("e4")}


def test_a_bot_with_nothing_to_decide_sends_nothing() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    assert decide(R.view(state, 1), "club", rng()) is None


def test_a_beginner_s_slip_is_one_of_the_four_best_moves_and_never_far_below_the_best() -> None:
    state = play(R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6")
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


# ---------------------------------------------------------------- the wave 1 cards (Task 14)
from app.engine.catalog import WAVE1_CATALOG  # noqa: E402
from app.engine.chess.events import HASTE  # noqa: E402
from app.engine.chess.movegen import attacks_from  # noqa: E402
from app.engine.chess.rules import position_key  # noqa: E402
from app.engine.chess.state import ChessState  # noqa: E402
from app.engine.events.catalog import ActiveEvent  # noqa: E402

RW = ChessRules(WAVE1_CATALOG)


def wave_at(fen: str, **pos_fields: object) -> ChessState:
    state = RW.setup(ChessConfig(white=0), bytes(16))
    pos = replace(from_fen(fen), **pos_fields)  # type: ignore[arg-type]
    return replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))


def wave_decide(state: ChessState, level: str = "club") -> dict[str, object]:
    seat = RW.seat_to_move(state)
    payload = decide(RW.view(state, seat), level, rng())
    assert payload is not None
    return payload


def wave_apply(state: ChessState, payload: dict[str, object]) -> ChessState:
    seat = RW.seat_to_move(state)
    return RW.apply(state, RW.parse_action(seat, payload)).state


def test_ai_never_moves_onto_or_through_a_wall() -> None:
    walls = frozenset({square("a4"), square("e3")})
    state = wave_at("4k3/8/8/8/8/8/8/R1B1K3 w - - 0 1", walls=walls)
    view = RW.view(state, 0)
    assert position_from_view(view).walls == walls
    for level in LEVELS:
        payload = decide(view, level, rng())
        assert payload is not None
        legal = {(m["from"], m["to"]) for m in view["you"]["moves"]}
        assert (payload["from"], payload["to"]) in legal
        assert payload["to"] not in ("a4", "a5", "a6", "a7", "a8", "e3", "f4", "g5", "h6")


def test_ai_does_not_count_a_shielded_piece_as_hanging() -> None:
    fen = "4k3/8/8/3r4/8/8/8/3QK3 w - - 0 1"  # the rook hangs to the queen, unless shielded
    plain = from_fen(fen)
    shielded = replace(plain, shielded=frozenset({square("d5")}))
    view = RW.view(wave_at(fen, shielded=frozenset({square("d5")})), 0)
    assert position_from_view(view).shielded == {square("d5")}
    _, won, _ = Searcher(5_000).best(plain, legal_moves(plain))
    _, kept, _ = Searcher(5_000).best(shielded, legal_moves(shielded))
    assert won - kept > 300  # without the shield the search wins the rook; with it, not
    assert uci(searched(shielded)) != "d1d5"


def test_ai_promotes_on_the_coronation_rank() -> None:
    state = wave_at("4k3/8/8/4P3/8/8/8/4K3 w - - 0 1", promo_rows=(2, 5))
    view = RW.view(state, 0)
    assert view["terrain"]["promotion_ranks"] == {"white": 6, "black": 3}
    assert position_from_view(view).promo_rows == (2, 5)
    payload = decide(view, "club", rng())
    assert payload == {"kind": "move", "from": "e5", "to": "e6", "promotion": "q"}


def test_ai_uses_haste_to_save_two_forked_pieces() -> None:
    """The black knight on c3 forks the queen on d1 and the rook on e2; with a Pressa white
    takes both out of its reach."""
    state = wave_at("7k/8/8/8/8/2n5/4R3/3Q3K w - - 0 1")
    event = ActiveEvent(HASTE, {}, 0, 1)
    card = WAVE1_CATALOG.get(HASTE)
    assert card.on_activate is not None
    state = card.on_activate(state, event)
    state = replace(state, scheduler=replace(state.scheduler, active=(event,), pool=()))
    state = wave_apply(state, wave_decide(state))
    assert RW.seat_to_move(state) == 0 and state.hasting == 0
    state = wave_apply(state, wave_decide(state))
    assert RW.seat_to_move(state) == 1
    board = state.pos.board
    reach = set(attacks_from(board, square("c3")))
    mine = {
        sq for sq, p in enumerate(board) if p and (p >> 1) & 1 == WHITE and sq != state.pos.kings[0]
    }
    assert len(mine) == 2 and not mine & reach
