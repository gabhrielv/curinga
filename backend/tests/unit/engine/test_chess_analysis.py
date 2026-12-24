"""The end-of-match review (spec F3 §6.5): one scale of winning chance, the marks, the key moments,
and never a better move in the output."""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

from app.engine.chess.analysis import Line, PlyRecord, PositionEval, chance, review


def at(cp: int, move: str = "e2e4", second: int | None = None, turn: int = 0) -> PositionEval:
    lines = (Line(move, cp=cp),) + ((Line("a2a3", cp=second),) if second is not None else ())
    return PositionEval(turn, lines)


def alternating(*positions: PositionEval) -> list[PositionEval]:
    """The two sides move in turns, white first."""
    return [replace(p, turn=i % 2) for i, p in enumerate(positions)]


def ply(color: int, move: str = "e2e4", chaos: str | None = None) -> PlyRecord:
    return PlyRecord(color=color, move=move, piece="p", lands=move[2:4], chaos=chaos)


def test_the_scale_turns_centipawns_into_points_and_a_mate_into_all_or_nothing() -> None:
    assert chance(Line("e2e4", cp=0)) == 50
    assert chance(Line("e2e4", cp=300)) == pytest.approx(75.1, abs=0.1)
    assert chance(Line("e2e4", cp=-300)) == pytest.approx(24.9, abs=0.1)
    assert chance(Line("e2e4", mate=3)) == 100 and chance(Line("e2e4", mate=-1)) == 0


def test_a_drop_of_thirty_points_is_a_blunder_and_of_fifteen_a_mistake() -> None:
    # White at +0, then black is at +300 for itself after white's move (white lost 25 points),
    # then white at +1000 for itself after black's move (black lost about 49 points).
    positions = alternating(at(0), at(300), at(1000))
    out = review([ply(0), ply(1)], positions)
    assert out["marks"] == ["?", "??"]
    assert out["chances"] == [50.0, 24.9, 97.5]  # always white's chance


def test_the_only_good_move_gets_an_exclamation_mark() -> None:
    # White's best is 300 better than the second best and white plays it.
    positions = alternating(at(200, "g1f3", second=-200), at(-200))
    assert review([ply(0, "g1f3")], positions)["marks"] == ["!"]
    assert review([ply(0, "b1c3")], positions)["marks"] == [None]  # not the best: no mark at all


def test_a_mate_in_three_left_on_the_board_is_a_key_moment() -> None:
    positions = alternating(PositionEval(0, (Line("d1h5", mate=3),)), at(0))
    moment = review([ply(0, "a2a3")], positions)["moments"][0]
    assert moment["kind"] == "missed_mate" and moment["mate"] == 3
    assert moment["before"] == 100.0 and moment["after"] == 50.0


def test_chaos_that_moves_ten_points_is_a_key_moment_and_a_quiet_one_is_not() -> None:
    positions = alternating(
        at(0), at(200), at(-130)
    )  # white's slip costs 17 points; black's burn costs 5
    moments = review([ply(0, chaos="slip"), ply(1, chaos="burn")], positions)["moments"]
    assert [(m["kind"], m.get("event")) for m in moments] == [("chaos", "slip")]


def test_at_most_four_moments_missed_mates_and_chaos_before_plain_swings_in_match_order() -> None:
    plies, positions = [], [at(0)]
    for i in range(10):  # every move swings the game back and forth by about 46 points
        plies.append(ply(i % 2, chaos="slip" if i == 7 else None))
        positions.append(at(400, turn=(i + 1) % 2))
    positions[3] = PositionEval(1, (Line("d1h5", mate=2),))  # black (to move at 3) misses a mate
    out = review(plies, positions)
    kinds = [(m["ply"], m["kind"]) for m in out["moments"]]
    assert len(kinds) == 4
    assert (4, "missed_mate") in kinds and (8, "chaos") in kinds
    assert [p for p, _ in kinds] == sorted(p for p, _ in kinds)


def test_a_mate_on_the_board_and_a_draw_end_the_scale() -> None:
    out = review([ply(0, "d1h5")], [at(50), PositionEval(1, ended="mate")])
    assert out["chances"][-1] == 100.0  # black, to move, is mated: white has it all
    out = review(
        [ply(0)], [at(200), PositionEval(1, ended="draw")]
    )  # a 67-point game thrown into a draw
    assert out["chances"][-1] == 50.0 and out["marks"] == ["?"]


def test_the_review_never_names_a_move() -> None:
    positions = alternating(
        at(200, "g1f3", second=-200),
        at(-200),
        PositionEval(0, (Line("d8h4", mate=1),)),
        at(0),
    )
    out = review([ply(0, "g1f3"), ply(1, "e7e5"), ply(0, "a2a3")], positions)
    text = json.dumps(out)
    assert "g1f3" not in text and "d8h4" not in text and "a2a3" not in text


def test_two_moves_running_are_both_judged_from_their_own_side() -> None:
    """A Pressa: white moves twice, and stands at +300 for itself before, between and after."""
    positions = [at(300), at(300, turn=0), at(-300, turn=1)]
    out = review([ply(0), ply(0)], positions)
    assert out["chances"] == [75.1, 75.1, 75.1] and out["marks"] == [None, None]
    assert out["moments"] == []
    # it throws the match away with the second one
    out = review([ply(0), ply(0)], [at(300), at(300, turn=0), at(300, turn=1)])
    assert out["marks"] == [None, "??"]


def test_one_position_per_move_plus_the_start() -> None:
    with pytest.raises(ValueError):
        review([ply(0)], [at(0)])
