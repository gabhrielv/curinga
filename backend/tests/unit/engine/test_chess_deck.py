"""One battery for every chess card (wave 1 spec §12.8). It runs over ``CHESS_DECK`` and names no
card: a new one is tested by joining the list, and a test here that fails says what it lacks."""

from __future__ import annotations

import json
from dataclasses import replace
from itertools import combinations, islice

import pytest

from app.engine.chess.board import Position, color_of, kind_of
from app.engine.chess.cards import CHESS_DECK, ChessCard, Need
from app.engine.chess.movegen import CAPTURE, KNOCK, Move, exposed, legal_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import FOREVER, Action, ChessState, Phase
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity
from app.services.games import CHESS, LogDecodeError
from tests.unit.engine.chess_helpers import chaos_match, mirrored, settle

R = ChessRules()
EVERY = pytest.mark.parametrize("card", CHESS_DECK, ids=lambda card: card.id)
# An open middlegame with everything a card may ask for on both sides: all kinds, a pawn about to
# promote, room for terrain, both kings castled and neither in check.
# White has one move left, the pawn's step to c5: a careless card takes it away.
ONE_MOVE = "k5r1/8/8/8/2P5/7p/7P/7K w - - 0 30"
SCENE = "r4rk1/1b3ppp/p1n2n2/3p4/3P4/P1N2N2/1B3PPP/R4RK1 w - - 0 12"


def scene(card: ChessCard, up: bool = False, black: bool = False) -> ChessState:
    card_id = card.id + "+" * up
    fen = mirrored(SCENE) if black else SCENE
    return chaos_match(R, fen, white=[card_id], black=[card_id])


def need_of(state: ChessState) -> Need:
    return R.turns.needs(state, R.seat_to_move(state))[0]


def play(state: ChessState, squares: tuple[int, ...] | None = None) -> ChessState:
    """The side to move plays its first card, on what the card suggests, and takes the first
    offer if there is any."""
    seat = R.seat_to_move(state)
    chosen = need_of(state).suggest if squares is None else squares
    state = R.apply(state, Action("play_card", seat, index=0, squares=chosen)).state
    if R.turns.offers(state):
        state = R.apply(state, Action("choose", seat, index=0)).state
    return state


def go(state: ChessState, move: Move) -> ChessState:
    """One move, with no card dealt and none drawn by the table."""
    seat = R.seat_to_move(state)
    done = R.apply(state, Action("move", seat, move.frm, move.to, move.promotion)).state
    return replace(done, hands=((), ()), chaos_steps=0)


def quiet(state: ChessState, rng: Rng, onto: frozenset[int] = frozenset()) -> Move:
    """A move that takes nothing and promotes nothing; onto one of these squares if it can."""
    moves = legal_moves(state.pos)
    calm = [m for m in moves if not m.flags & (CAPTURE | KNOCK) and not m.promotion] or moves
    calm = [m for m in calm if m.lands in onto] or calm
    return calm[rng.randbelow(len(calm))]


def told(state: ChessState) -> tuple[object, ...]:
    """What the match is, but for how it got here."""
    return replace(state.pos, halfmove=0), state.veils


def flipped(pos: Position) -> list[tuple[int, str] | None]:
    """The board as the other colour would have it: rows turned over, colours changed."""
    out: list[tuple[int, str] | None] = []
    for sq in range(64):
        p = pos.board[sq ^ 56]
        out.append((1 - color_of(p), kind_of(p)) if p else None)
    return out


def plain(pos: Position) -> list[tuple[int, str] | None]:
    return [(color_of(p), kind_of(p)) if p else None for p in pos.board]


def rules_of(pos: Position, over: bool = False) -> tuple[object, ...]:
    """What the cards did to the board, seen from the other side when ``over``."""
    marks = (pos.lava, pos.ice, pos.walls, pos.locked, pos.shielded)
    rows, early, promotions = pos.promo_rows, pos.early, pos.promotions
    if over:
        rows, early = (7 - rows[1], 7 - rows[0]), (7 - early[1], 7 - early[0])
        promotions = (promotions[1], promotions[0])
    covered = [sorted(sq ^ 56 if over else sq for sq in group) for group in marks]
    return covered, rows, early, promotions, pos.second


def turned_over(move: Move) -> Move:
    """The same move by the other colour."""
    return move._replace(frm=move.frm ^ 56, to=move.to ^ 56, lands=move.lands ^ 56)


CLEAN = rules_of(chaos_match(R, SCENE).pos)


# --------------------------------------------------------------------------------- the deck
def test_every_id_is_its_own() -> None:
    ids = [card.id for card in CHESS_DECK]
    assert len(ids) == len(set(ids))


@EVERY
def test_a_card_says_what_it_is(card: ChessCard) -> None:
    assert card.id.startswith("chess.") and "+" not in card.id
    assert isinstance(card.rarity, Rarity)
    assert card.board or card.at_once, "a card for one side alone is never announced"
    assert not card.saves or card.at_once, "a card announced comes too late to save"
    assert card.turns >= 0


@EVERY
def test_a_card_can_be_played_on_what_it_suggests(card: ChessCard) -> None:
    for up in (False, True):
        for black in (False, True):
            state = scene(card, up, black)
            assert R.turns.blocked(state, R.seat_to_move(state), 0) is None
            need = need_of(state)
            assert need.possible and need.allows(need.suggest)
            assert len(need.suggest) == need.count


@pytest.mark.parametrize("black", [False, True], ids=["white", "black"])
@EVERY
def test_a_card_never_takes_its_players_last_move(card: ChessCard, black: bool) -> None:
    """Who plays a card moves after it: with nothing left to play, only resigning would remain."""
    fen = mirrored(ONE_MOVE) if black else ONE_MOVE
    state = chaos_match(R, fen, white=[card.id], black=[card.id])
    seat = R.seat_to_move(state)
    (step,) = legal_moves(state.pos)
    if R.turns.blocked(state, seat, 0) is not None:
        return
    need = need_of(state)
    choices = combinations(need.options, need.count) if need.sets is None else iter(need.sets)
    on_the_step = [s for s in islice(choices, 5000) if step.lands in s][:40] if need.count else [()]
    for squares in on_the_step:
        after = R.apply(state, Action("play_card", seat, index=0, squares=squares)).state
        picks = [Action("choose", seat, index=i) for i in range(len(R.turns.offers(after)))]
        for done in [R.apply(after, pick).state for pick in picks] or [after]:
            assert legal_moves(done.pos), f"no move left after {card.id} on {squares}"


@EVERY
def test_a_played_card_leaves_the_hand_and_enters_the_book(card: ChessCard) -> None:
    state = scene(card)
    after = play(state)
    assert after.hands[0] == () and after.hands[1] == state.hands[1]
    (entry,) = after.plays
    assert (entry.card_id, entry.seat, entry.ply) == (card.id, 0, 0)
    assert not exposed(after.pos) and legal_moves(after.pos)
    assert after.phase is Phase.PLAYING and R.seat_to_move(after) == 0  # the move is still mine


@EVERY
def test_a_card_does_something(card: ChessCard) -> None:
    """The same match with and without it, by the same moves, is soon another one."""
    rng = Rng.from_seed(bytes(16), "test")
    bare = replace(scene(card), hands=((), ()))
    state = replace(play(scene(card)), hands=((), ()))
    for _ in range(4):
        if told(state) != told(bare):
            return
        move = quiet(state, rng)
        state, bare = go(state, move), go(bare, move)
    raise AssertionError("it changes nothing on the board")


@EVERY
def test_the_upgrade_changes_something(card: ChessCard) -> None:
    def story(up: bool) -> list[object]:
        rng = Rng.from_seed(bytes(16), "test")
        state = scene(card, up)
        seen: list[object] = [need_of(state).count]
        action = Action("play_card", 0, index=0, squares=need_of(state).suggest)
        state = R.apply(state, action).state
        seen.append(len(R.turns.offers(state)))
        if R.turns.offers(state):
            state = R.apply(state, Action("choose", 0, index=0)).state
        for _ in range(9):
            seen += [told(state), [(e.at, e.until) for e in state.effects]]
            state = go(state, quiet(state, rng))
        return seen

    assert story(False) != story(True), "its upgrade plays like the card itself"


@EVERY
def test_both_colours_play_it_the_same(card: ChessCard) -> None:
    rng = Rng.from_seed(bytes(16), "test")
    white, black = scene(card), scene(card, black=True)
    squares = need_of(white).suggest
    over = tuple(sq ^ 56 for sq in squares)
    one = R.apply(white, Action("play_card", 0, index=0, squares=squares)).state
    other = R.apply(black, Action("play_card", 1, index=0, squares=over)).state
    assert len(R.turns.offers(one)) == len(R.turns.offers(other))
    if R.turns.offers(one):  # drawn from a list that goes from a8 to h1, so not the same ones
        return
    for _ in range(7):
        assert plain(one.pos) == flipped(other.pos)
        assert rules_of(one.pos) == rules_of(other.pos, over=True)
        assert [(e.at, e.until) for e in one.effects] == [(e.at, e.until) for e in other.effects]
        assert len(legal_moves(one.pos)) == len(legal_moves(other.pos))
        move = quiet(one, rng)
        one = go(one, move)
        other = go(other, turned_over(move))


@EVERY
def test_it_leaves_nothing_behind_when_its_turns_are_over(card: ChessCard) -> None:
    ended = 0
    for n in range(10):
        rng = Rng.from_seed(bytes([n]) * 16, "test")
        state = play(scene(card))
        ends = max((e.until for e in state.effects), default=0)
        if ends >= FOREVER:
            return  # something other than time ends it: its own tests say what
        # half of the matches step on what it covers; an end that would give check by itself
        # waits, so there is some room past its time
        onto = frozenset(sq for e in state.effects for sq in e.squares) if n % 2 else frozenset()
        while state.phase is Phase.PLAYING and state.turns < ends + 8 and state.effects:
            state = go(state, quiet(state, rng, onto))
        if state.phase is not Phase.PLAYING:
            continue
        assert state.effects == () and state.veils == ()
        assert rules_of(state.pos) == CLEAN
        ended += 1
    assert ended, "every match ended before the card did"


@EVERY
def test_its_play_is_written_down_and_read_back(card: ChessCard) -> None:
    state = scene(card)
    squares = need_of(state).suggest
    actions = [Action("play_card", 0, index=0, squares=squares)]
    after = R.apply(state, actions[0]).state
    if R.turns.offers(after):
        actions.append(Action("choose", 0, index=1))
    for action in actions:
        stored = json.loads(json.dumps(CHESS.action_to_json(action)))
        assert CHESS.action_from_json(stored) == action
    # and as the browser sends it
    names = R.view(state, 0)["you"]["needs"][0]["suggest"]
    assert R.parse_action(0, {"kind": "play_card", "index": 0, "squares": names}) == actions[0]


def test_a_stored_play_is_read_strictly() -> None:
    for bad in (["e4", 5], ["e9"], "e4"):
        with pytest.raises(LogDecodeError):
            CHESS.action_from_json({"kind": "play_card", "seat": 0, "index": 0, "squares": bad})


def test_ending_the_turn_early_is_timed_and_starts_a_new_one() -> None:
    """A Pressa's second move left out: the server stamps the time, and the turn's clock and
    timer start over for the other side."""
    (haste,) = [card for card in CHESS_DECK if card.rarity is Rarity.LEGENDARY]
    state = play(scene(haste))
    move = quiet(state, Rng.from_seed(bytes(16), "test"))
    state = R.apply(state, Action("move", 0, move.frm, move.to)).state
    assert CHESS.stamp is not None and CHESS.turn_key is not None
    end = CHESS.stamp(Action("end_turn", 0), 1.2)
    assert end.elapsed_ms == 1200
    assert CHESS.action_from_json(CHESS.action_to_json(end)) == end
    after = R.apply(state, end).state
    assert R.seat_to_move(after) == 1 and CHESS.turn_key(after) != CHESS.turn_key(state)


# ---------------------------------------------------------------------------------- its view
@EVERY
def test_its_view_is_plain_data_and_shows_it_to_both(card: ChessCard) -> None:
    state = scene(card)
    mine, theirs = R.view(state, 0), R.view(state, 1)
    assert mine["you"]["blocked"] == [None] and mine["you"]["needs"][0] is not None
    assert theirs["you"]["blocked"] == ["not_your_turn"] and theirs["you"]["needs"] == [None]
    after = play(state)
    for seat in (0, 1, None):
        view = json.loads(json.dumps(R.view(after, seat)))
        assert [entry["id"] for entry in view["plays"]] == [card.id]
        assert {entry["id"] for entry in view["cards"]} <= {card.id}
        for shown, effect in zip(view["cards"], after.effects, strict=True):
            assert shown["live"] == (card.at_once and effect.at <= after.turns)
            assert (shown["turns"] is None) == (effect.until >= FOREVER)


@EVERY
def test_a_view_never_tells_the_other_hand(card: ChessCard) -> None:
    state = replace(scene(card), hands=((), (card.id,)))
    others = [other.id for other in CHESS_DECK if other.id != card.id]
    for other in others:
        assert R.view(state, 0) == R.view(replace(state, hands=((), (other,))), 0)


def test_the_view_names_who_holds_a_changed_piece() -> None:
    """Whatever card marks pieces, the view says where they are and what they go back to."""
    marked = 0
    for card in CHESS_DECK:
        for up in (False, True):
            state = play(scene(card, up))
            for effect, shown in zip(state.effects, R.view(state, 1)["cards"], strict=True):
                assert len(shown["pieces"]) == len(effect.uids)
                marked += bool(effect.uids)
                assert not (shown["pieces"] and shown["squares"])
                for piece in shown["pieces"]:
                    assert (piece["back"] is None) == (not effect.data)
    assert marked


def test_the_scene_is_a_fair_one() -> None:
    state = settle(R, chaos_match(R, SCENE))
    pos = state.pos
    assert legal_moves(pos) and not exposed(pos)
    assert plain(pos) == flipped(pos)  # the same for both sides
