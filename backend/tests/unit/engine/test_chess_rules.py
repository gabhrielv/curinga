"""The chess match: colours, the clock, moves and their history, every ending, takebacks, draw
offers, the event-turn boundary and the views (spec F3 §3, §5)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.chess.board import BLACK, WHITE, from_fen, square
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase, Result
from app.engine.core.types import EngineError
from app.engine.events.catalog import Catalog, ChaosCardDef, Rarity, Trigger, WhenPlayed
from app.engine.events.modes import EventsMode

R = ChessRules()
SEED = bytes(16)


def game(**config: object) -> ChessState:
    return R.setup(ChessConfig(white=0, **config), SEED)  # type: ignore[arg-type]


def mv(state: ChessState, frm: str, to: str, promotion: str = "", elapsed: int = 0) -> ChessState:
    seat = R.seat_to_move(state)
    action = Action("move", seat, square(frm), square(to), promotion, elapsed_ms=elapsed)
    return R.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text[:2], text[2:4], text[4:])
    return state


def at(fen: str, **config: object) -> ChessState:
    state = game(**config)
    pos = from_fen(fen)
    return replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))


# ------------------------------------------------------------------------------------- setup
def test_the_seed_draws_who_plays_white_unless_the_room_says() -> None:
    drawn = {R.setup(ChessConfig(), bytes([n]) * 16).colors for n in range(20)}
    assert drawn == {(WHITE, BLACK), (BLACK, WHITE)}
    assert R.setup(ChessConfig(white=1), SEED).colors == (BLACK, WHITE)


def test_setup_starts_both_clocks_and_a_slow_chaos_clock() -> None:
    state = game(clock_ms=300_000, increment_ms=3_000)
    assert state.clocks == (300_000, 300_000) and state.phase is Phase.PLAYING
    assert (state.scheduler.clock_steps, state.scheduler.grace) == (20, 5)
    assert R.pending_seats(state) == (0,)


def test_the_draft_goes_on_stake_between_moves_10_and_20() -> None:
    turns = {
        R.setup(ChessConfig(events_mode=EventsMode.DRAFT), bytes([n]) * 16).draft.turn
        for n in range(200)
    }
    assert min(turns) >= 10 and max(turns) <= 20 and len(turns) > 5


def test_parse_action_takes_squares_and_refuses_the_server_s_kinds() -> None:
    action = R.parse_action(0, {"kind": "move", "from": "e7", "to": "e8", "promotion": "c"})
    assert (action.frm, action.to, action.promotion) == (square("e7"), square("e8"), "c")
    assert (
        R.parse_action(0, {"kind": "move", "from": "e2", "to": "e4", "elapsed_ms": 9}).elapsed_ms
        == 0
    )
    for bad in (
        {"kind": "flag"},
        {"kind": "forfeit"},
        {"kind": "move", "from": "e9", "to": "e4"},
        {"kind": "move", "from": "e2", "to": "e4", "promotion": "k"},
        {"kind": "play_card", "index": "0"},
        {"kind": "warp"},
    ):
        with pytest.raises(EngineError) as exc:
            R.parse_action(0, bad)
        assert exc.value.code == "ILLEGAL_ACTION"


# ------------------------------------------------------------------------------------- moves
def test_only_the_seat_to_move_plays_and_only_legal_moves() -> None:
    state = game()
    with pytest.raises(EngineError) as other:
        R.apply(state, Action("move", 1, square("e7"), square("e5")))
    assert other.value.code == "NOT_YOUR_TURN"
    with pytest.raises(EngineError) as illegal:
        R.apply(state, Action("move", 0, square("e2"), square("e5")))
    assert illegal.value.code == "ILLEGAL_ACTION"
    state = mv(state, "e2", "e4")
    assert R.pending_seats(state) == (1,) and state.history[-1].piece == "p"


def test_a_promotion_must_be_named_and_legal() -> None:
    state = at("8/4P3/8/8/8/8/8/k6K w - - 0 1")
    with pytest.raises(EngineError):
        mv(state, "e7", "e8")
    with pytest.raises(EngineError):
        mv(state, "e7", "e8", "c")  # only with Mutação
    state = mv(state, "e7", "e8", "n")
    assert state.history[-1].promotion == "n"


def test_the_history_writes_algebraic_notation_data() -> None:
    state = play(game(), "g1f3 g8f6 b1c3 b8c6 c3e4 f6e4")
    capture = state.history[-1]
    assert (capture.piece, capture.capture) == ("n", "n")
    knights = at("4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1")
    after = mv(knights, "b1", "d2")
    assert after.history[-1].hint == "b"  # Nbd2: the f1 knight could go there too
    castled = mv(at("4k3/8/8/8/8/8/8/4K2R w K - 0 1"), "e1", "g1")
    assert castled.history[-1].castle == "O-O"


def test_a_fork_is_recorded_on_the_move() -> None:
    state = at("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1")
    after = mv(state, "b5", "c7")
    assert after.history[-1].fork == (square("a8"), square("e8"))
    assert after.history[-1].check


# ------------------------------------------------------------------------------------- clock
def test_the_clock_subtracts_the_server_s_time_and_adds_the_increment() -> None:
    state = mv(game(clock_ms=60_000, increment_ms=2_000), "e2", "e4", elapsed=5_000)
    assert state.clocks == (57_000, 60_000)


def test_a_move_after_the_flag_fell_loses_on_time() -> None:
    state = mv(game(clock_ms=60_000, increment_ms=0), "e2", "e4", elapsed=60_001)
    assert state.result is not None and state.result.reason == "time"
    assert state.result.winners == (1,) and state.clocks[0] == 0


def test_a_flag_needs_the_time_to_have_run_out() -> None:
    state = game(clock_ms=60_000, increment_ms=0)
    with pytest.raises(EngineError):
        R.apply(state, Action("flag", 0, elapsed_ms=59_000))
    over = R.apply(state, Action("flag", 0, elapsed_ms=60_000)).state
    assert over.result is not None and over.result.winners == (1,)
    untimed = game(clock_ms=0, increment_ms=0)
    with pytest.raises(EngineError):
        R.apply(untimed, Action("flag", 0, elapsed_ms=10**9))


def test_a_flag_against_a_side_that_cannot_mate_is_a_draw() -> None:
    lone = at("k7/8/8/8/8/8/P7/5N1K w - - 0 1", clock_ms=60_000, increment_ms=0)
    over = R.apply(lone, Action("flag", 0, elapsed_ms=60_000)).state  # black has a bare king
    assert over.result is not None and over.result.reason == "time_vs_material"
    assert over.result.winners == (0, 1)


# ----------------------------------------------------------------------------------- endings
def test_fools_mate_ends_the_match() -> None:
    state = play(game(), "f2f3 e7e5 g2g4 d8h4")
    assert state.result == Result((1,), "checkmate")
    assert state.history[-1].mate and state.phase is Phase.OVER
    outcome = R.outcome(state)
    assert outcome is not None and outcome.winners == (1,) and outcome.scores == {0: 0, 1: 1}
    assert outcome.data["reason"] == "checkmate"


def test_stalemate_material_and_fifty_moves_are_draws() -> None:
    stale = mv(at("k7/8/1Q6/8/8/8/8/7K w - - 0 1"), "b6", "c7")
    assert stale.result is not None and stale.result.reason == "stalemate"
    bare = mv(at("k7/8/8/8/8/8/1q6/K7 w - - 0 1"), "a1", "b2")
    assert bare.result is not None and bare.result.reason == "material"
    slow = at("k7/8/8/8/8/8/8/R6K w - - 99 80")
    fifty = mv(slow, "a1", "a2")
    assert fifty.result is not None and fifty.result.reason == "fifty"


def test_threefold_repetition_counts_positions() -> None:
    state = play(game(), "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1")
    assert state.result is None
    state = play(state, "f6g8")
    assert state.result is not None and state.result.reason == "repetition"


def test_resign_and_forfeit_end_the_match_for_the_other_seat() -> None:
    resigned = R.apply(game(), Action("resign", 1)).state
    assert resigned.result is not None and resigned.result.winners == (0,)
    gone = R.apply(game(), Action("forfeit", 0)).state
    assert (
        gone.result is not None and gone.result.reason == "forfeit" and gone.result.winners == (1,)
    )


# ---------------------------------------------------------------------------- draw offers
def test_a_draw_offer_lasts_until_the_other_seat_moves() -> None:
    state = R.apply(game(draw_offers=True), Action("offer_draw", 0)).state
    assert "accept_draw" in R.legal_actions(state, 1) and state.draw_offer == 0
    state = mv(state, "e2", "e4")
    assert state.draw_offer == 0  # my own move keeps it
    declined = mv(state, "e7", "e5")
    assert declined.draw_offer is None
    accepted = R.apply(state, Action("accept_draw", 1)).state
    assert accepted.result is not None and accepted.result.reason == "agreement"
    assert accepted.result.winners == (0, 1)


def test_draw_offers_are_only_between_humans() -> None:
    with pytest.raises(EngineError):
        R.apply(game(), Action("offer_draw", 0))
    assert "offer_draw" not in R.legal_actions(game(), 0)


# -------------------------------------------------------------------------------- takeback
def test_a_takeback_undoes_my_move_and_the_reply_once_and_keeps_the_time() -> None:
    state = game(takeback_seats=(0,), clock_ms=60_000, increment_ms=0)
    state = mv(state, "e2", "e4", elapsed=1_000)
    assert "takeback" not in R.legal_actions(state, 0)  # the reply has not come yet
    state = mv(state, "e7", "e5", elapsed=2_000)
    assert "takeback" in R.legal_actions(state, 0)
    back = R.apply(state, Action("takeback", 0)).state
    assert back.pos == game().pos and back.history == ()
    assert back.clocks == (59_000, 58_000)  # the time spent stays spent
    again = play(back, "d2d4 d7d5")
    assert "takeback" not in R.legal_actions(again, 0)  # one per match
    with pytest.raises(EngineError):
        R.apply(again, Action("takeback", 0))


def test_only_a_takeback_seat_may_take_back() -> None:
    state = play(game(takeback_seats=(0,)), "e2e4 e7e5 g1f3")
    with pytest.raises(EngineError):
        R.apply(state, Action("takeback", 1))


# -------------------------------------------------------------------------- the boundary
def test_one_event_turn_is_one_full_move() -> None:
    state = play(game(), "e2e4")
    assert state.scheduler.turn == 0
    state = play(state, "e7e5")
    assert state.scheduler.turn == 1
    state = play(state, "g1f3 b8c6")
    assert state.scheduler.turn == 2


def test_chaos_cards_are_played_on_my_turn_and_the_draft_is_awarded() -> None:
    card = ChaosCardDef(
        id="chess.test",
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
    )
    rules = ChessRules(Catalog([card]))
    config = ChessConfig(white=0, events_mode=EventsMode.DRAFT, initial_hands=(("chess.test",), ()))
    state = rules.setup(config, SEED)
    assert rules.playable_indices(state, 0) == (0,) and rules.playable_indices(state, 1) == ()
    with pytest.raises(EngineError):
        rules.apply(state, Action("play_card", 1, index=0))
    state = rules.apply(state, Action("play_card", 0, index=0)).state
    assert state.hands[0] == () and [e.card_id for e in state.scheduler.pending] == ["chess.test"]
    state = replace(state, draft=replace(state.draft, turn=1))
    state = rules.apply(state, Action("move", 0, square("e2"), square("e4"))).state
    state = rules.apply(state, Action("move", 1, square("e7"), square("e5"))).state
    assert state.draft.stake == "chess.test"
    assert [e.card_id for e in state.scheduler.active] == ["chess.test"]
    over = rules.apply(state, Action("resign", 1)).state
    assert over.hands[0] == ("chess.test",) and over.draft_awards == ((0, "chess.test"),)


def test_a_seat_out_of_time_or_gone_while_it_discards_drops_its_oldest_card() -> None:
    """A won draft that overfills a hand waits for a discard. A flag or an abandonment then
    drops the oldest card, as a timeout does in 21 and poker, so the match always ends."""
    cards = [
        ChaosCardDef(
            id=f"chess.{name}",
            game="chess",
            rarity=Rarity.COMMON,
            trigger=Trigger("random"),
            duration=1,
            when_played=WhenPlayed.SYMMETRIC,
        )
        for name in "abcd"
    ]
    rules = ChessRules(Catalog(cards))
    full = ("chess.a", "chess.b", "chess.c")
    config = ChessConfig(white=0, events_mode=EventsMode.DRAFT, initial_hands=(full, ()))
    state = rules.setup(config, SEED)
    state = replace(state, draft=replace(state.draft, stake="chess.d"))
    waiting = rules.apply(state, Action("resign", 1)).state
    assert waiting.phase is Phase.DISCARDING and waiting.pending_discard == (True, False)
    for kind in ("flag", "forfeit"):
        over = rules.apply(waiting, Action(kind, 0)).state  # type: ignore[arg-type]
        assert over.phase is Phase.OVER and over.hands[0] == ("chess.b", "chess.c", "chess.d")
        with pytest.raises(EngineError):
            rules.apply(waiting, Action(kind, 1))  # type: ignore[arg-type]


# ------------------------------------------------------------------------------------ views
def test_views_show_my_moves_only_and_never_a_chaos_hand() -> None:
    state = game(initial_hands=((), ()))
    mine = R.view(state, 0)
    assert mine["board"][:8] == "rnbqkbnr" and mine["board"][-8:] == "RNBQKBNR"
    assert len(mine["you"]["moves"]) == 20 and mine["you"]["color"] == "white"
    assert R.view(state, 1)["you"]["moves"] == []
    assert all(seat["chaos_hand"] is None for seat in mine["seats"])
    assert R.view(state, None)["you"] is None


def test_views_name_the_opening_and_count_material_and_captures() -> None:
    state = play(game(), "e2e4 e7e5 g1f3 b8c6 f1c4")
    view = R.view(state, 0)
    assert view["opening"] == {"eco": "C50", "name": "Italian Game", "family": "Italian Game"}
    assert view["in_book"] and view["last_move"] == ["f1", "c4"]
    taken = play(game(), "e2e4 d7d5 e4d5")
    assert R.view(taken, 0)["captured"] == [[{"piece": "p", "burned": False}], []]
    assert R.view(taken, 0)["material"] == [39, 38]
