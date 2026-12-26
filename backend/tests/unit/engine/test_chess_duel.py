"""A run's fight on the chess board: cards asked from the house, and the bosses' own rules
(F4 spec §3, §6.3, §7)."""

import hashlib
import json
from dataclasses import replace
from typing import Any

import pytest

from app.engine.bots.chess_cards import BoardReading, table_from_view
from app.engine.bots.chess_levels import LEVELS
from app.engine.chess.board import kind_of, square
from app.engine.chess.cards import CHESS_DECK, ChessCard
from app.engine.chess.cards.ground import near
from app.engine.chess.cards.ice import Ice
from app.engine.chess.movegen import exposed, in_check
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, BossCard, ChessConfig, ChessState, Effect, Phase
from app.engine.chess.turns import HAND_EVERY, HAND_MOST, HAND_START
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import Rarity, is_upgraded
from app.engine.events.modes import EventsMode
from app.engine.house import Duel, HouseTerms
from tests.unit.engine.chess_helpers import (
    chaos_match,
    play_card,
    play_moves,
    random_step,
    settle,
)

R = ChessRules()
ME, HE = 0, 1  # I play white in ``fight``
TERMS = HouseTerms(debt=20_000, limit=50_000, base=1000)
LAVA, ICE, FOG, WALL, HASTE = "chess.lava", "chess.ice", "chess.fog", "chess.wall", "chess.haste"
GRAVEDIGGER = BossCard(LAVA, 6, "king")
ICE_QUEEN = BossCard(ICE, 8, "best")
GRANDMASTER = BossCard(FOG, 10)
QUIET = "4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 {move}"  # kings and four pawns each
BEFORE_MATE = "4r1k1/5ppp/8/8/8/8/P4PPP/6K1 b - - 0 1"  # ...Re1 is mate on the back rank


def fight(
    fen: str = "",
    hand: tuple[str, ...] = (),
    his: tuple[str, ...] = (),
    *,
    terms: HouseTerms = TERMS,
    rules: ChessRules = R,
    seed: bytes = bytes(16),
    foe_deals: bool = False,
    **config: Any,
) -> ChessState:
    duel = Duel(ME, terms, foe_deals=foe_deals)
    settings: dict[str, Any] = {"takeback_seats": (ME,), **config}
    return chaos_match(rules, fen, white=hand, black=his, seed=seed, duel=duel, **settings)


def house(state: ChessState) -> Any:
    assert state.house is not None
    return state.house


def do(state: ChessState, kind: str, seat: int = ME, **kw: Any) -> ChessState:
    return R.apply(state, Action(kind, seat, **kw)).state  # type: ignore[arg-type]


def refused(state: ChessState, kind: str, seat: int = ME, **kw: Any) -> str:
    with pytest.raises(EngineError) as error:
        do(state, kind, seat, **kw)
    return error.value.code


def offered(state: ChessState, *cards: str) -> ChessState:
    """I ask, and these are the cards the house shows."""
    state = do(state, "ask_card")
    return replace(state, house=replace(house(state), offer=cards))


def lent(state: ChessState, card_id: str) -> ChessState:
    """I ask for a card and take this one."""
    return do(offered(state, card_id, FOG if card_id != FOG else ICE), "take_card", index=0)


# ------------------------------------------------------------------ rooms
def room_digest() -> str:
    """Every view and fact of 16 room matches of random play, hashed."""
    digest = hashlib.sha256()
    for n in range(16):
        seed = n.to_bytes(16, "big")
        rng = Rng.from_seed(seed, "test")
        mode = (EventsMode.RANDOM, EventsMode.OFF)[n % 4 == 3]
        seats = ((0,), (), (0, 1))[n % 3]
        state = R.setup(ChessConfig(events_mode=mode, takeback_seats=seats), seed)
        for _ in range(60):
            if state.phase is not Phase.PLAYING:
                break
            for seat in (0, 1, None):
                digest.update(json.dumps(R.view(state, seat), sort_keys=True).encode())
            back = next((s for s in (0, 1) if R.can_take_back(state, s)), None)
            if back is not None and not R.saving(state) and rng.randbelow(8) == 0:
                step = R.apply(state, Action("takeback", back))
            else:
                step = random_step(R, state, rng)
            digest.update(repr([(f.name, f.data, f.public) for f in step.facts]).encode())
            state = step.state
        digest.update(repr(R.outcome(state)).encode())
    return digest.hexdigest()


def test_a_room_without_a_duel_is_unchanged() -> None:
    assert room_digest() == "5c020845d9c1cdcf65d53e1c789ce2ca32b9de513b1ee2ec61f2cf61aad6e857"


# ------------------------------------------------------------- what comes to each hand
def test_cards_come_to_me_and_not_to_an_ordinary_rival_and_the_table_draws_nothing() -> None:
    config = ChessConfig(
        white=ME, events_mode=EventsMode.RANDOM, duel=Duel(ME, TERMS, foe_cards=2, foe_upgraded=1)
    )
    state = R.setup(config, bytes(16))
    assert len(state.hands[ME]) == 2 and len(state.hands[HE]) == 2
    assert [is_upgraded(card) for card in state.hands[HE]] == [True, False]
    rng = Rng.from_seed(bytes(16), "test")
    for _ in range(160):
        if state.phase is not Phase.PLAYING:
            break
        before, move = len(state.hands[HE]), state.pos.fullmove
        state = random_step(R, replace(state, hands=((), state.hands[HE])), rng).state
        deals = state.pos.fullmove > move and state.pos.fullmove % HAND_EVERY == 0
        assert len(state.hands[ME]) == deals and len(state.hands[HE]) <= before
        assert all(play.seat is not None for play in state.plays)
    assert state.pos.fullmove > 20


def test_my_hand_opens_with_two_cards_and_the_gifts_as_many_as_i_may_hold() -> None:
    def opening(**terms: Any) -> tuple[str, ...]:
        duel = Duel(ME, replace(TERMS, **terms))
        config = ChessConfig(white=ME, events_mode=EventsMode.RANDOM, duel=duel)
        hand = R.setup(config, bytes(16)).hands[ME]
        assert len(set(hand)) == len(hand)
        return hand

    commons = {card.id for card in CHESS_DECK if card.rarity is Rarity.COMMON}
    assert len(opening()) == HAND_START == 2
    assert len(opening(gifts=1)) == 3 and opening(gifts=1)[0] in commons
    assert len(opening(gifts=2)) == 3 and set(opening(gifts=2)[:2]) <= commons
    assert len(opening(gifts=2, hold=4)) == 4 and len(opening(hold=1)) == 1


def test_a_boss_is_dealt_more_and_so_am_i() -> None:
    duel = Duel(ME, TERMS, foe_cards=1, foe_deals=True)
    config = ChessConfig(white=ME, events_mode=EventsMode.RANDOM, duel=duel)
    state = R.setup(config, bytes(16))
    assert (len(state.hands[ME]), len(state.hands[HE])) == (2, 1)
    boss = replace(settle(R, state), hands=((), ()))
    for cycle in range(4):
        moves = "g1f3 g8f6 f3g1 f6g8" if cycle % 2 else "b1c3 b8c6 c3b1 c6b8"
        boss = play_moves(R, replace(boss, seen=()), moves)
    # one each at the 5th move
    assert boss.pos.fullmove == 9 and list(map(len, boss.hands)) == [1, 1]
    assert R.view(boss, ME)["hand"]["next_deal"] == 10
    assert R.view(fight(), ME)["hand"]["next_deal"] == 5
    assert HAND_MOST == 3


def test_a_duel_needs_its_player_and_its_cards() -> None:
    duel = Duel(ME, TERMS)
    for wrong in (
        {"duel": duel},  # chaos is off
        {"duel": replace(duel, seat=2), "events_mode": EventsMode.RANDOM},
        {"boss_card": GRAVEDIGGER, "events_mode": EventsMode.RANDOM},  # a boss of no fight
    ):
        with pytest.raises(ValueError):
            ChessConfig(**wrong)
    with pytest.raises(ValueError):
        BossCard(LAVA, 1)  # it would never end


# ------------------------------------------------------------------ asking the house
def test_i_ask_before_moving_and_not_between_the_moves_of_a_pressa() -> None:
    state = fight(QUIET.format(move=1), (HASTE,), (ICE,))
    assert "ask_card" in R.legal_actions(state, ME)
    assert refused(state, "ask_card", HE) == "ILLEGAL_ACTION"
    asked = do(state, "ask_card")
    assert house(asked).debt == 21_000 and len(house(asked).offer) == 2
    assert R.legal_actions(asked, ME) == ("take_card", "resign")
    for kind in ("move", "play_card", "end_turn", "ask_card", "takeback", "offer_draw"):
        assert refused(asked, kind, frm=square("a2"), to=square("a3")) == "ILLEGAL_ACTION"
    assert R.view(asked, ME)["you"]["moves"] == []
    assert R.view(asked, ME)["you"]["playable_cards"] == []
    taken = do(asked, "take_card", index=1)
    assert taken.hands[ME] == (HASTE, house(asked).offer[1])
    hasty = play_moves(R, play_card(R, taken, HASTE), "a2a3")
    assert hasty.pos.second and "ask_card" not in R.legal_actions(hasty, ME)
    assert refused(hasty, "ask_card") == "ILLEGAL_ACTION"
    theirs = play_moves(R, state, "a2a3")
    assert "ask_card" not in R.legal_actions(theirs, HE)
    assert refused(theirs, "ask_card") == "NOT_YOUR_TURN"
    assert R.view(theirs, ME)["you"]["house"]["why_not"] == "turn"


def test_one_card_on_offer_can_be_played_now() -> None:
    """On the terrain another card already covers, only what may join it is worth asking for."""
    state = play_card(R, fight(QUIET.format(move=1), (ICE,)), ICE, "e4 f4 g5 h5")
    for n in range(30):
        rng = Rng.from_seed(n.to_bytes(16, "big"), "house").snapshot()
        asked = do(replace(state, house=replace(house(state), rng=rng)), "ask_card")
        shown = R.view(asked, ME)["you"]["house"]["offer"]
        assert any(card["playable"] for card in shown)
        for i, card in enumerate(shown):
            taken = do(asked, "take_card", index=i)
            assert (0 in R.playable_indices(taken, ME)) == card["playable"]


def test_the_house_accepts_only_what_a_client_may_say() -> None:
    assert R.parse_action(ME, {"kind": "ask_card", "pay": "fichas"}).pay == "fichas"
    assert R.parse_action(ME, {"kind": "ask_card"}).pay == "debt"
    with pytest.raises(EngineError):
        R.parse_action(ME, {"kind": "ask_card", "pay": 3})
    assert refused(fight(), "ask_card", pay="fichas") == "ILLEGAL_ACTION"  # no purse here
    room = chaos_match(R)
    assert refused(room, "ask_card") == "ILLEGAL_ACTION"


# ---------------------------------------------------------------------- the ruler
def test_four_captured_points_are_a_step() -> None:
    fen = "7k/8/8/r7/p7/p7/p7/R3K3 w - - 0 1"
    state = play_moves(R, fight(fen), "a1a2 h8g8 a2a3 g8h8 a3a4 h8g8")
    assert (house(state).steps, house(state).debt) == (0, 20_000)  # three points
    state = play_moves(R, state, "a4a5")
    assert (house(state).steps, house(state).debt) == (2, 18_000)  # and a rook: eight


def test_what_the_lava_burns_is_nobodys_capture() -> None:
    state = fight("r6k/8/8/8/8/8/P7/4K3 w - - 0 1")
    burning = settle(R, replace(state, pos=replace(state.pos, lava=frozenset({square("a8")}))))
    state = play_moves(R, burning, "a2a3")
    assert [kind for _, kind in state.burned] == ["r"] and house(state).steps == 0


def test_a_capture_by_the_other_side_pays_nothing() -> None:
    state = play_moves(R, fight("r6k/8/8/8/8/8/8/Q3K3 b - - 0 1"), "a8a1")
    assert house(state).steps == 0


def test_a_step_is_worth_more_in_the_turn_a_card_was_played() -> None:
    terms = replace(TERMS, fresh_times=2)
    fen = "7k/8/8/8/8/8/r7/R3K3 w - - 0 1"
    played = play_moves(R, play_card(R, fight(fen, (FOG,), terms=terms), FOG), "a1a2")
    assert house(played).debt == 18_000
    before = play_card(R, fight("7k/8/8/8/8/8/r6P/R3K3 w - - 0 1", (FOG,), terms=terms), FOG)
    later = play_moves(R, before, "h2h3 h8g8 a1a2")
    assert house(later).debt == 19_000


def test_a_card_that_returns_comes_back_once() -> None:
    state = fight(QUIET.format(move=1), (FOG,), terms=replace(TERMS, returns=1))
    state = play_card(R, state, FOG)
    assert state.hands[ME] == (FOG,) and house(state).returns_left == 0
    state = play_card(R, play_moves(R, state, "a2a3 a7a6"), FOG)
    assert state.hands[ME] == ()


# ------------------------------------------------------------------------ the takeback
def test_a_takeback_returns_the_card_and_keeps_the_account() -> None:
    state = lent(fight(QUIET.format(move=1)), WALL)
    asked = house(state)
    assert (asked.debt, asked.asked) == (21_000, 1)
    state = play_moves(R, play_card(R, state, WALL, "a5 h5"), "a2a3 a7a6")
    assert state.hands[ME] == () and state.pos.walls
    state = do(state, "takeback")
    assert state.hands[ME] == (WALL,) and not state.pos.walls
    assert (house(state).debt, house(state).asked) == (21_000, 1)
    assert house(state).rng == asked.rng  # and the house never deals the same cards again


def test_a_card_asked_in_the_turn_taken_back_stays_in_hand() -> None:
    state = play_moves(R, fight(QUIET.format(move=1), (FOG,)), "a2a3 a7a6")
    state = lent(state, WALL)
    assert state.hands[ME] == (FOG, WALL)
    state = do(state, "takeback")
    assert state.hands[ME] == (FOG, WALL) and state.pos.fullmove == 1
    assert house(state).debt == 21_000


def test_a_card_that_returns_is_not_doubled_by_a_takeback() -> None:
    state = lent(fight(QUIET.format(move=1), terms=replace(TERMS, returns=1)), WALL)
    state = play_moves(R, play_card(R, state, WALL, "a5 h5"), "a2a3 a7a6")
    assert state.hands[ME] == (WALL,)  # it came back when it was played
    state = do(state, "takeback")
    assert state.hands[ME] == (WALL,) and house(state).returns_left == 1


def test_steps_do_not_pay_twice_after_a_takeback() -> None:
    state = fight("7k/8/8/8/8/r7/r7/R3K3 w - - 0 1")
    state = play_moves(R, state, "a1a2")
    assert (house(state).steps, house(state).debt) == (1, 19_000)
    state = do(play_moves(R, state, "h8g8"), "takeback")
    assert (house(state).steps, house(state).debt) == (1, 19_000)
    state = play_moves(R, state, "a1a2 h8g8")
    assert (house(state).steps, house(state).debt) == (1, 19_000)
    assert house(play_moves(R, state, "a2a3")).steps == 2


def test_one_takeback_and_none_against_the_grandmaster() -> None:
    state = play_moves(R, fight(QUIET.format(move=1)), "a2a3 a7a6")
    assert "takeback" in R.legal_actions(state, ME)
    state = play_moves(R, do(state, "takeback"), "a2a3 a7a6")
    assert "takeback" not in R.legal_actions(state, ME)
    master = fight(QUIET.format(move=1), takeback_seats=(), boss_card=GRANDMASTER)
    master = play_moves(R, master, "a2a3 a7a6")
    assert "takeback" not in R.legal_actions(master, ME)


# ----------------------------------------------------------------------- the bosses
def effect_of(state: ChessState) -> Effect:
    (effect,) = state.effects
    return effect


def test_the_gravedigger_burns_beside_my_king() -> None:
    state = play_moves(R, fight(QUIET.format(move=5), boss_card=GRAVEDIGGER), "a2a3")
    assert state.effects == () and R.view(state, ME)["boss_card"] == {"card": LAVA, "in_moves": 1}
    state = play_moves(R, state, "a7a6 b2b3")
    lava = effect_of(state)
    (spot,) = lava.squares
    assert near(spot, square("e1")) and not state.pos.board[spot]
    assert (lava.owner, lava.at) == (HE, state.turns + 2) and not state.pos.lava
    assert R.view(state, ME)["boss_card"] == {"card": LAVA, "in_moves": 6}
    assert R.view(state, ME)["cards"][0]["live"] is False  # I have a move to answer it
    state = play_moves(R, state, "a6a5 c2c3")
    assert state.pos.lava == {spot}
    state = play_moves(R, state, "a5a4 b3b4 b7b6 b4b5 c7c6 d2d3")
    assert state.pos.lava and state.pos.fullmove == 10
    state = play_moves(R, state, "d7d6 e1d2")
    assert not state.pos.lava  # four turns
    state = play_moves(R, state, "d6d5 d2e3")
    (spot,) = effect_of(state).squares  # and the twelfth move brings another
    assert near(spot, square("e3"))


def test_the_gravedigger_waits_when_no_neighbour_is_free() -> None:
    fen = "4k3/pppp4/8/8/8/8/P2PPP2/3QKB2 w - - 0 6"
    state = play_moves(R, fight(fen, boss_card=GRAVEDIGGER), "a2a3 a7a6 a3a4")
    assert state.effects == () and R.view(state, ME)["boss_card"]["in_moves"] == 0
    state = play_moves(R, state, "a6a5 e2e4")
    assert effect_of(state).squares == (square("e2"),)
    assert R.view(state, ME)["boss_card"] == {"card": LAVA, "in_moves": 4}  # the 12th, still


def test_a_boss_waits_for_the_terrain_to_clear() -> None:
    state = fight(QUIET.format(move=5), (ICE,), boss_card=GRAVEDIGGER)
    state = play_moves(R, play_card(R, state, ICE, "f4 g4 f5 g5"), "a2a3 a7a6 b2b3")
    assert [e.card_id for e in state.effects] == [ICE]
    state = play_moves(R, state, "a6a5 c2c3 b7b6 b3b4 c7c6 c3c4")
    assert [e.card_id for e in state.effects] == [ICE]
    assert R.view(state, ME)["boss_card"]["in_moves"] == 0
    state = play_moves(R, state, "d7d6 d2d3")
    assert [e.card_id for e in state.effects] == [LAVA]


def test_the_ice_queen_takes_her_best_squares() -> None:
    fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 8"
    state = play_moves(R, fight(fen, boss_card=ICE_QUEEN), "e1g1")
    ice = effect_of(state)
    before = replace(state, effects=())
    need = Ice().need(before, HE, False)
    view = R.view(before, HE)
    reading = BoardReading(table_from_view(view, before.pos, True), LEVELS["club"])
    wish = Ice().reads(reading, need)
    assert ice.owner == HE and ice.squares == tuple(sorted(wish.squares)) and len(ice.squares) == 4


def test_the_grandmaster_hides_his_half_from_me() -> None:
    state = fight(QUIET.format(move=10), boss_card=GRANDMASTER, takeback_seats=())
    state = play_moves(R, state, "a2a3")
    assert effect_of(state).card_id == FOG and effect_of(state).owner == HE
    assert R.view(state, HE)["board"].count("p") == 4
    state = play_moves(R, state, "a7a6")
    mine, his = R.view(state, ME), R.view(state, HE)
    assert mine["board"].count("p") == 0 and "k" not in mine["board"]
    assert mine["fog"]["seats"] == [ME] and mine["history"][-1] == {
        "color": "black",
        "hidden": True,
    }
    assert his["board"].count("p") == 4 and his["fog"]["since"] is None
    state = play_moves(R, state, "b2b3")
    assert state.veils == () and R.view(state, ME)["board"].count("p") == 4
    assert R.view(state, ME)["boss_card"] == {"card": FOG, "in_moves": 9}


class Trap(ChessCard):
    """A card that would take the piece between a rook and the king of the side that moved."""

    id = "chess.trap"
    rarity = Rarity.COMMON
    turns = 1

    def change(self, pos: Any, effect: Effect) -> Any:
        board = tuple(0 if p and kind_of(p) == "n" else p for p in pos.board)
        return replace(pos, board=board)


def test_a_rule_of_the_boss_never_opens_a_check_on_the_side_that_moved() -> None:
    rules = ChessRules((*CHESS_DECK, Trap()))
    fen = "3kr3/8/8/8/8/4N3/P7/4K3 w - - 0 2"
    state = fight(fen, rules=rules, boss_card=BossCard("chess.trap", 2))
    state = play_moves(rules, state, "a2a3")
    assert not exposed(state.pos) and state.pos.board[square("e3")]  # it waits for its next turn
    state = play_moves(rules, state, "d8d7 e1f2")
    assert not state.pos.board[square("e3")] and not in_check(state.pos)


def test_a_boss_with_no_move_left_brings_nothing() -> None:
    mate = fight("6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 6", boss_card=GRAVEDIGGER)
    over = play_moves(R, mate, "e1e8")
    assert over.result is not None and over.result.winners == (ME,)
    assert over.effects == ()


def test_a_rescue_with_muralha_still_works_in_a_duel() -> None:
    state = play_moves(R, fight(BEFORE_MATE, (WALL,)), "e8e1")
    assert R.saving(state) and R.legal_actions(state, ME) == ("play_card", "resign")
    assert refused(state, "ask_card") == "ILLEGAL_ACTION"  # only what is already mine saves me
    assert R.view(state, ME)["you"]["house"]["why_not"] == "turn"
    state = play_card(R, state, WALL, "f1 a5")
    assert state.phase is Phase.PLAYING and not in_check(state.pos)
    assert "ask_card" in R.legal_actions(state, ME)


# -------------------------------------------------------------------- what each one sees
def test_no_view_shows_my_offer_or_his_cards_or_what_the_fog_hides() -> None:
    state = fight(QUIET.format(move=10), (LAVA,), (HASTE,), boss_card=GRANDMASTER)
    state = play_moves(R, state, "a2a3 a7a6")
    asked = offered(state, WALL, ICE)
    mine = R.view(asked, ME)
    assert [card["card_id"] for card in mine["you"]["house"]["offer"]] == [WALL, ICE]
    for other in (R.view(asked, HE), R.view(asked, None)):
        text = json.dumps(other)
        assert '"house"' not in text and WALL not in text and LAVA not in text
    # the list of every card the house has is the same for everyone
    listed = [card for group in mine["you"]["house"].pop("cards") for card in group["cards"]]
    assert sorted(listed) == sorted(card.id for card in CHESS_DECK)
    seen = json.dumps(mine)
    assert HASTE not in seen
    assert '"a6"' not in seen and mine["board"].count("p") == 0
    facts = R.apply(state, Action("ask_card", ME)).facts
    assert all(card.id not in repr(facts) for card in CHESS_DECK)
    room = R.view(chaos_match(R), ME)
    assert "house" not in room["you"] and "boss_card" not in room


def test_an_ask_is_a_new_decision() -> None:
    state = fight(QUIET.format(move=1))
    asked = do(state, "ask_card")
    taken = do(asked, "take_card", index=0)
    keys = {R.decision_key(s, ME) for s in (state, asked, taken)}
    assert len(keys) == 3
    assert R.decision_key(state, HE) == R.decision_key(asked, HE)
