"""The turn that runs the chess cards (wave 1 spec §12.1 to §12.3), on a deck of its own: none of
chess's cards is named here, so a new one needs nothing from this file."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace

import pytest

from app.engine.chess.board import WHITE, Position
from app.engine.chess.cards.base import ChessCard, Need
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessState, Effect, Veil
from app.engine.chess.turns import pick
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, SeatId
from app.engine.events.catalog import Rarity
from app.engine.events.modes import EventsMode
from tests.unit.engine.chess_helpers import chaos_match, play_card, play_moves, settle, squares


class Banner(ChessCard):
    """A board card, announced: it asks for one square of the fourth rank."""

    id = "test.banner"
    rarity = Rarity.COMMON
    board = True
    at_once = False
    terrain = True
    turns = 2

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        return Need(1, squares("a4 b4 c4"), None, squares("a4"))


class Charm(ChessCard):
    """A personal card, at once, for one turn."""

    id = "test.charm"
    rarity = Rarity.RARE
    turns = 1


class Gate(ChessCard):
    """A board card that holds a file shut: its end may open a line."""

    id = "test.gate"
    rarity = Rarity.LEGENDARY
    board = True
    turns = 1

    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
        return Need(1, squares("e5"), None, squares("e5"))

    def change(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, walls=pos.walls | frozenset(effect.squares))

    def undo(self, pos: Position, effect: Effect) -> Position:
        return replace(pos, walls=pos.walls - frozenset(effect.squares))


BANNER, CHARM, GATE = Banner.id, Charm.id, Gate.id
R = ChessRules((Banner(), Charm()))
G = ChessRules((Banner(), Charm(), Gate()))
QUIET = "4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1"
QUIET_BLACK = QUIET.replace(" w ", " b ")


def live(rules: ChessRules, state: ChessState) -> list[str]:
    return [e.card_id for e in rules.turns.live(state)]


def announced(rules: ChessRules, state: ChessState) -> list[str]:
    return [e.card_id for e in rules.turns.announced(state)]


# ------------------------------------------------------------------------ when a card acts
@pytest.mark.parametrize(
    ("fen", "mine", "reply"), [(QUIET, "h2h3", "h7h6"), (QUIET_BLACK, "h7h6", "h2h3")]
)
def test_an_announced_card_starts_when_the_turn_comes_back_to_its_player(
    fen: str, mine: str, reply: str
) -> None:
    state = play_card(R, chaos_match(R, fen, white=[BANNER], black=[BANNER]), BANNER, "b4")
    assert (announced(R, state), live(R, state)) == ([BANNER], [])
    state = play_moves(R, state, mine)
    assert announced(R, state) == [BANNER]  # the other side answers with the card in sight
    state = play_moves(R, state, reply)
    assert (announced(R, state), live(R, state)) == ([], [BANNER])


def test_a_card_at_once_acts_in_the_move_about_to_be_made() -> None:
    state = play_card(R, chaos_match(R, QUIET, white=[CHARM]), CHARM)
    assert live(R, state) == [CHARM]
    assert state.hands[0] == ()


def test_a_table_card_starts_on_whites_next_turn() -> None:
    state = replace(
        chaos_match(R, QUIET.replace("0 1", "0 6").replace(" w ", " b ")), chaos_steps=50
    )
    state = play_moves(R, state, "h7h6")  # white's 7th move begins: the table draws
    (effect,) = state.effects
    assert effect.owner is None and announced(R, state) == [BANNER]
    state = play_moves(R, state, "h2h3")
    assert announced(R, state) == [BANNER]  # one move of warning for each side
    state = play_moves(R, state, "h6h5")
    assert state.pos.turn == WHITE and live(R, state) == [BANNER]


@pytest.mark.parametrize("fen", [QUIET, QUIET_BLACK])
def test_an_effect_ends_after_its_owners_turns(fen: str) -> None:
    state = play_card(R, chaos_match(R, fen, white=[BANNER], black=[BANNER]), BANNER, "b4")
    white, black = (
        iter(["h2h3", "h3h4", "g2g3", "f2f3", "e2e3"]),
        iter(["h7h6", "h6h5", "g7g6", "f7f6", "e7e6"]),
    )
    left: list[int | None] = []
    for _ in range(8):
        state = play_moves(R, state, next(white if state.pos.turn == WHITE else black))
        left.append(next((R.turns.turns_left(state, e) for e in state.effects), None))
    # announced for a reply, then two turns of its player and the replies to them
    assert left == [2, 2, 2, 1, 1, None, None, None]


def test_an_end_that_must_wait_is_tried_again_next_turn() -> None:
    """Behind the gate the rook on e8 sees nothing. It would open on the king of the side that
    just moved, so it holds until that king steps aside."""
    fen = "k3r3/8/8/8/8/8/P7/4K3 b - - 0 1"
    state = play_card(G, chaos_match(G, fen, black=[GATE]), GATE, "e5")
    state = play_moves(G, state, "a8a7 a2a3")
    assert live(G, state) == [GATE]  # its turn is over, but white just moved
    state = play_moves(G, state, "a7a8 e1d1")
    assert live(G, state) == [] and state.pos.walls == frozenset()


# ---------------------------------------------------------------------- where cards come from
def test_hands_start_with_2_and_gain_1_at_moves_5_10_15_up_to_3() -> None:
    state = G.setup(chaos_match(G).config, bytes(16))
    assert [len(hand) for hand in state.hands] == [2, 2]
    assert all(len(set(hand)) == len(hand) for hand in state.hands)
    sizes = {}
    shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"]
    state = replace(state, hands=((), ()))
    for ply in range(40):
        # the count of a repeated position is not what this test is about
        state = replace(play_moves(G, state, shuffle[ply % 4]), seen=state.seen[-1:])
        if state.pos.turn == WHITE:
            sizes[state.pos.fullmove] = tuple(len(hand) for hand in state.hands)
    gained = [move for move in sizes if sizes[move] != sizes.get(move - 1, (0, 0))]
    assert gained == [5, 10, 15]
    assert sizes[21] == (3, 3)  # the card of move 20 is lost


def test_the_deal_follows_the_rarity() -> None:
    rng, draws = Rng.from_seed(bytes(16), "test"), 20_000
    seen = Counter(pick(rng, G.turns.deck).rarity for _ in range(draws))
    for rarity, share in ((Rarity.COMMON, 0.6), (Rarity.RARE, 0.3), (Rarity.LEGENDARY, 0.1)):
        assert abs(seen[rarity] / draws - share) < 0.01


def test_the_table_draws_board_cards_only_from_move_6_and_never_twice_running() -> None:
    drawn: list[str] = []
    for fullmove in range(1, 9):
        fen = QUIET.replace("0 1", f"0 {fullmove}").replace(" w ", " b ")
        state = play_moves(G, replace(chaos_match(G, fen), chaos_steps=50), "h7h6")
        names = [e.card_id for e in state.effects]
        assert bool(names) == (state.pos.fullmove >= 6)
        drawn += names
    assert set(drawn) <= {BANNER, GATE}
    for last in (BANNER, GATE):
        fen = QUIET.replace("0 1", "0 8").replace(" w ", " b ")
        state = replace(chaos_match(G, fen), chaos_steps=50, last_drawn=last)
        assert [e.card_id for e in play_moves(G, state, "h7h6").effects] == [
            GATE if last == BANNER else BANNER
        ]


def test_the_table_waits_while_a_board_card_is_on() -> None:
    fen = QUIET.replace("0 1", "0 8").replace(" w ", " b ")
    state = replace(chaos_match(G, fen, black=[BANNER]), chaos_steps=50)
    state = play_moves(G, play_card(G, state, BANNER, "a4"), "h7h6")
    assert [e.owner for e in state.effects] == [1]


def test_the_table_waits_while_a_seat_is_in_the_fog() -> None:
    """It draws near the fight, so what it draws would tell where the hidden pieces are."""
    fen = QUIET.replace("0 1", "0 8").replace(" w ", " b ")
    state = replace(chaos_match(G, fen), chaos_steps=50)
    fogged = replace(state, veils=(Veil(0, 0, state.pos.board),))
    assert [e.owner for e in play_moves(G, state, "h7h6").effects] == [None]
    waits = play_moves(G, fogged, "h7h6")
    assert waits.effects == () and waits.chaos_steps == 50


def test_a_room_without_chaos_deals_and_draws_nothing() -> None:
    fen = QUIET.replace("0 1", "0 9").replace(" w ", " b ")
    state = replace(chaos_match(G, fen, events_mode=EventsMode.OFF), chaos_steps=50)
    state = play_moves(G, state, "h7h6")
    assert state.effects == () and state.hands == ((), ())


# ------------------------------------------------------------------------ what may be played
def test_a_card_may_be_played_once_per_type_in_one_turn() -> None:
    state = play_card(R, chaos_match(R, QUIET, white=[CHARM, CHARM, BANNER]), CHARM)
    assert R.playable_indices(state, 0) == (1,)
    state = play_card(R, state, BANNER, "a4")  # another type goes in the same turn
    assert R.playable_indices(state, 0) == ()
    assert [(p.card_id, p.seat, p.ply) for p in state.plays] == [(CHARM, 0, 0), (BANNER, 0, 0)]


def test_every_reason_comes_in_its_order() -> None:
    def why(state: ChessState, seat: int = 0, rules: ChessRules = R) -> str | None:
        return rules.turns.blocked(state, seat, 0)

    state = chaos_match(R, QUIET, white=[BANNER, CHARM], black=[BANNER])
    assert why(state) is None
    assert why(state, 1) == "not_your_turn"
    mate = chaos_match(R, "6k1/8/8/8/8/8/5PPP/4r1K1 w - - 0 1", white=[BANNER])
    assert why(mate) == "only_a_save"
    on = play_card(R, state, BANNER, "a4")
    again = replace(on, hands=((BANNER,), ()))
    assert why(again) == "same_card"
    later = replace(again, played=())
    assert why(later) == "announced"
    active = replace(later, turns=later.turns + 2)
    assert why(active) == "terrain"
    charmed = replace(play_card(R, chaos_match(R, QUIET, white=[CHARM]), CHARM), played=())
    assert why(replace(charmed, hands=((CHARM,), ()))) == "already_on"


def test_a_personal_card_counts_by_player_and_a_board_card_for_both() -> None:
    state = play_card(R, chaos_match(R, QUIET, white=[CHARM], black=[CHARM]), CHARM)
    state = play_moves(R, state, "h2h3")
    assert live(R, state) == [CHARM] and R.playable_indices(state, 1) == (0,)
    shut = chaos_match(R, QUIET, white=[BANNER], black=[BANNER])
    shut = play_moves(R, play_card(R, shut, BANNER, "a4"), "h2h3 h7h6 h3h4")
    assert live(R, shut) == [BANNER] and R.turns.blocked(shut, 1, 0) == "terrain"


def test_a_card_with_nothing_to_choose_cannot_be_played() -> None:
    class Empty(Banner):
        def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need:
            return Need(1, ())

    rules = ChessRules((Empty(), Charm()))
    state = chaos_match(rules, QUIET, white=[BANNER])
    assert rules.turns.blocked(state, 0, 0) == "no_choice"
    assert rules.playable_indices(state, 0) == ()


@pytest.mark.parametrize("names", ["", "a4 b4", "a4 a4", "d4"])
def test_a_choice_the_card_does_not_offer_is_refused_and_the_card_stays(names: str) -> None:
    state = chaos_match(R, QUIET, white=[BANNER])
    with pytest.raises(EngineError) as error:
        play_card(R, state, BANNER, names)
    assert error.value.code == "CARD_NOT_PLAYABLE"


def test_a_card_that_is_not_in_the_hand_is_refused() -> None:
    state = chaos_match(R, QUIET, white=[CHARM])
    for index in (-1, 1):
        with pytest.raises(EngineError) as error:
            R.apply(state, Action("play_card", 0, index=index))
        assert error.value.code == "CARD_NOT_PLAYABLE"


def test_the_squares_of_a_message_are_read_by_name() -> None:
    action = R.parse_action(0, {"kind": "play_card", "index": 0, "squares": ["a4", "h8"]})
    assert action.squares == squares("a4 h8")
    for bad in ("a4", ["i9"], [3]):
        with pytest.raises(EngineError):
            R.parse_action(0, {"kind": "play_card", "index": 0, "squares": bad})


def test_a_takeback_returns_the_cards_of_that_turn() -> None:
    state = chaos_match(R, QUIET, white=[CHARM, BANNER], takeback_seats=(0,))
    state = play_card(R, play_card(R, state, CHARM), BANNER, "c4")
    state = play_moves(R, state, "h2h3 h7h6")
    back = R.apply(state, Action("takeback", 0)).state
    assert back.hands[0] == (CHARM, BANNER)
    assert (back.effects, back.plays, back.played, back.turns) == ((), (), (), 0)


def test_the_same_position_with_a_card_running_out_is_not_a_repetition() -> None:
    state = chaos_match(R, QUIET, white=[BANNER])
    state = settle(R, state)
    announced_now = play_card(R, state, BANNER, "a4")
    assert R._key(state) != R._key(announced_now)
