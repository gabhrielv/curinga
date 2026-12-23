"""Adversarial: no poker view leaks another seat's cards, the spied card to anyone but the spy, a third
hole card, or a chaos hand (spec F2 §9)."""

from __future__ import annotations

import json
import random
import re
from collections.abc import Iterator
from typing import Any

from app.engine.catalog import WAVE1_CATALOG
from app.engine.core.types import Fact
from app.engine.events.catalog import upgraded
from app.engine.events.modes import EventsMode
from app.engine.poker.events import (
    INVERTED_HAND,
    SPY_CARD,
    THREE_CARDS,
    WAVE1_POKER_CARDS,
    WILD_CARD,
    XRAY,
)
from app.engine.poker.hands import best_five
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import Action, Phase, PokerConfig, PokerState
from tests.unit.engine.poker_helpers import rig, table

R = PokerRules()
SECRET = ("deck", "rng", "secret", "hole_cards")
CARD = re.compile(r'"([2-9TJQKA][SHDC])"')


def _cards(value: Any) -> set[str]:
    """Every card code anywhere in ``value``, whatever key it hides under."""
    return set(CARD.findall(json.dumps(value)))


def _matches(seed: int) -> Iterator[tuple[PokerState, PokerState, tuple[Fact, ...]]]:
    """(before, after, facts) for every action of a chaotic 4-seat match played at random."""
    rng = random.Random(seed)
    config = PokerConfig(
        seats=4,
        hand_limit=40,
        hands_per_level=5,
        events_mode=EventsMode.RANDOM,
    )
    state = R.setup(config, seed.to_bytes(16, "big"))
    while state.phase is not Phase.OVER:
        seat = rng.choice([s for s in range(4) if R.legal_actions(state, s)])
        legal = R.legal_actions(state, seat)
        # Cards are the point of these tests: play one whenever it is allowed, most of the time.
        kind = "play_card" if "play_card" in legal and rng.random() < 0.8 else rng.choice(legal)
        me = state.players[seat]
        amount = rng.randint(R.min_raise_to(state), me.bet + me.chips) if kind == "raise" else 0
        index, card, target, gag = 0, "", -1, -1
        if kind == "play_card":
            index = rng.choice(R.playable_indices(state, seat))
            needs = R.card_needs(state, seat, index)
            if "card" in needs:
                card = str(rng.choice(needs["card"]))
            if "hole" in needs:  # a Troca (the rooms deal it since rules_version 9)
                card = str(rng.choice(needs["hole"]))
            if "target" in needs:
                target = int(rng.choice(needs["target"]))
        elif kind in ("call", "raise", "all_in"):  # a Mordaça goes with these, when there is one
            gag = R.gag_index(state, seat)
            gag = -1 if gag is None or rng.random() < 0.2 else gag
        action = Action(
            kind,  # type: ignore[arg-type]
            seat,
            amount=amount,
            index=index,
            card=card,
            target=target,
            gag=gag,
        )
        transition = R.apply(state, action)
        yield state, transition.state, transition.facts
        state = transition.state


def _check_view(state: PokerState, seat: int | None) -> None:
    view: dict[str, Any] = R.view(state, seat)
    text = json.dumps({k: v for k, v in view.items() if k != "you"})
    for word in SECRET:
        assert word not in text
    for other in view["seats"]:
        assert "hole" not in other and other["chaos_hand"] is None
    assert [set(m) for m in view["spies"]] == [{"spy", "target", "both"}] * len(state.spies)
    # By value, not by key name: the live table shows no card but the board dealt so far...
    live = {k: v for k, v in view.items() if k not in ("you", "last_hand", "recent_hands")}
    assert _cards(live) <= set(state.board)
    # ...each finished hand shows only its board and the hands that reached the showdown...
    finished = [view["last_hand"], *view["recent_hands"]]
    for last in (h for h in finished if h is not None):
        # A wild's value (``wild_as``) is a card code too, but it comes from the shown cards and
        # the board alone: recomputed from them, it may stand where no real card is.
        for shown in last["shown"]:
            public = best_five([*shown["cards"], *last["board"]], shown["wild"])
            assert shown["wild_as"] == public.wild_as
        assert _cards(last) <= set(last["board"]) | {
            c for shown in last["shown"] for c in (*shown["cards"], shown["wild_as"]) if c
        }
    you = view["you"]
    if seat is None:
        assert you is None
        return
    # ...and my own part holds my cards, plus the one card I spied if I am the spy and the cards
    # still to come that my Raio-X showed me.
    allowed = set(state.players[seat].hole) | set(state.board)  # needs lists the board
    allowed |= {code for _, code in state.players[seat].xray}
    mine = next((m for m in state.spies if m.spy == seat), None)
    if mine is not None:
        allowed.add(state.players[mine.target].hole[mine.card])
    assert _cards(you) <= allowed
    assert you["hole"] == list(state.players[seat].hole)
    assert you["chaos_hand"] == list(state.players[seat].chaos_hand)
    if mine is None:
        assert you["spied"] is None


def test_views_never_leak_cards_the_wild_position_the_spied_card_or_chaos_hands() -> None:
    for seed in range(12):
        for before, after, facts in _matches(seed):
            for seat in (0, 1, 2, 3, None):
                _check_view(after, seat)
            if after.last_hand is not before.last_hand and after.last_hand is not None:
                shown = {h.seat for h in after.last_hand.shown}
                showdown = next((f for f in facts if f.name == "showdown"), None)
                if showdown is None:
                    assert shown == set()  # won without a showdown: nobody shows
                else:
                    assert shown == set(showdown.data["seats"])
                    folded = {p.seat for p in before.players if p.folded}
                    assert not shown & folded  # a folded hand is never shown


CHAOS_IDS = (SPY_CARD, WILD_CARD, THREE_CARDS, INVERTED_HAND, *(c.id for c in WAVE1_POKER_CARDS))


def test_no_view_shows_another_seats_chaos_cards_third_card_or_spied_card() -> None:
    """Since rules_version 9 the rooms also deal the first wave's six: the walk plays them too.
    A Raio-X shows its owner the next card of the deck; a Troca or a Três cartas played after it
    draws that card, so its owner saw it before it went to that hand: the one card of another
    seat's a view may hold, and only the Raio-X's owner's (it never says where the card went)."""
    played: set[str] = set()
    spied = three = peeked = 0
    for seed in range(30):
        for _, after, _ in _matches(seed):
            played |= {p.card_id for p in after.plays}
            views = {seat: R.view(after, seat) for seat in (0, 1, 2, 3, None)}
            # A seat's wild is public: every view, the owner's too, reads the same one.
            for seat in range(4):
                assert {v["seats"][seat]["wild"] for v in views.values()} == {
                    after.players[seat].wild
                }
            for viewer in range(4):
                view = views[viewer]
                # No chaos card id sits in the public seats: only the size, never the cards.
                assert not [c for c in CHAOS_IDS if c in json.dumps(view["seats"])]
                assert view["you"]["chaos_hand"] == list(after.players[viewer].chaos_hand)
                mine = next((m for m in after.spies if m.spy == viewer), None)
                # the cards my Raio-X showed me, still to come or drawn since
                saw = {code for _, code in after.players[viewer].xray}
                outside_you = {k: v for k, v in view.items() if k != "you"}
                for other in after.players:
                    if other.seat == viewer:
                        continue
                    seat_view = view["seats"][other.seat]
                    assert seat_view["chaos_hand"] is None
                    assert seat_view["chaos_hand_size"] == len(other.chaos_hand)
                    assert seat_view["cards"] == (len(other.hole) if other.in_hand else 0)
                    three += len(other.hole) == 3
                    if mine is not None and mine.target == other.seat:
                        spied += 1
                        # the card as the spy saw it: a Troca the target played since takes it
                        # out of its hand, never shows the spy the new one
                        card = mine.seen[0] if mine.seen else other.hole[mine.card]
                        assert view["you"]["spied"] == {
                            "seat": other.seat,
                            "card": card,
                            "index": mine.card,
                            "both": False,  # an Espiã+ never comes from the deal
                            "cards": [card],
                        }
                        fresh = set(other.hole) - {card} - set(after.board) - saw
                        assert not fresh & _cards(view["you"])
                    else:
                        # Unless the viewer spied it, the third card is nowhere (earlier hands
                        # reuse card codes, so only this hand's parts are looked at).
                        if len(other.hole) == 3 and other.hole[2] not in saw:
                            assert other.hole[2] not in _cards(
                                {
                                    k: v
                                    for k, v in view.items()
                                    if k not in ("last_hand", "recent_hands")
                                }
                            )
                        # Past the board and the showdowns, another seat's hole is nowhere.
                        live = {
                            k: v
                            for k, v in outside_you.items()
                            if k not in ("last_hand", "recent_hands")
                        }
                        assert not set(other.hole) & _cards(live) - set(after.board)
                        assert not set(other.hole) & _cards(view["you"]) - saw
                        # a card my Raio-X showed me that went to that hand: no longer coming
                        for card in set(other.hole) & saw:
                            peeked += 1
                            assert {"card": card, "coming": False} in view["you"]["xray"]
    # the walk really exercised the ten chaos cards and the hidden parts
    assert set(CHAOS_IDS) <= played
    assert spied and three and peeked


def test_spy_plus_sees_both_cards() -> None:
    """Espiã+: the spy sees both of its target's hole cards; no third seat nor a spectator sees
    either of them anywhere in its view."""
    from app.engine.events.catalog import upgraded
    from tests.unit.engine.poker_helpers import table

    state = table(
        [1000, 1000, 1000],
        button=2,
        chaos={2: (upgraded(SPY_CARD),)},
        events_mode=EventsMode.RANDOM,
    )
    assert state.to_act == 2
    state = R.apply(state, Action("play_card", 2, target=0)).state
    hole = list(state.players[0].hole)
    spied = R.view(state, 2)["you"]["spied"]
    assert spied["seat"] == 0 and spied["both"] is True and spied["cards"] == hole
    for seat in (1, None):
        assert not _cards(R.view(state, seat)) & set(hole)
    assert R.view(state, 1)["spies"] == [{"spy": 2, "target": 0, "both": True}]


def test_xray_shows_the_next_card_to_its_owner_only() -> None:
    """Raio-X+: the owner sees the next two board cards; no other seat nor a spectator sees either
    anywhere in its view, until they are dealt."""
    from app.engine.catalog import WAVE1_CATALOG
    from app.engine.events.catalog import upgraded
    from app.engine.poker.events import XRAY
    from tests.unit.engine.poker_helpers import table

    rules = PokerRules(WAVE1_CATALOG)
    state = table(
        [1000, 1000, 1000],
        button=2,
        chaos={2: (upgraded(XRAY),)},
        rules=rules,
        events_mode=EventsMode.RANDOM,
    )
    state = rules.apply(state, Action("play_card", 2)).state
    coming = {code for _, code in state.players[2].xray}
    assert len(coming) == 2
    assert {x["card"] for x in rules.view(state, 2)["you"]["xray"]} == coming
    for seat in (0, 1, None):
        assert not _cards(rules.view(state, seat)) & coming


def test_only_the_spy_receives_the_spied_index() -> None:
    # Which of the target's cards was seen is the spy's alone: no other view names an index.
    seen = 0
    for seed in range(30):
        for _, after, _ in _matches(seed):
            spies = {m.spy for m in after.spies}
            for viewer in (0, 1, 2, 3, None):
                view = R.view(after, viewer)
                if viewer in spies:
                    seen += 1
                    assert view["you"]["spied"]["index"] in range(3)
                    view = {k: v for k, v in view.items() if k != "you"}
                assert '"index"' not in json.dumps(view)
    assert seen


def test_the_match_result_never_lists_chaos_hands_in_public_data() -> None:
    for seed in range(3):
        *_, (_, last, _) = _matches(seed)
        outcome = R.outcome(last)
        assert outcome is not None and outcome.data == {}
        # No chaos hand is carried to the next match.


def test_xray_face_never_reaches_another_seat_until_dealt() -> None:
    """Wave 1 spec §5.2: the cards a Raio-X shows (one, two upgraded) are for its owner alone. For
    every other seat and a spectator no view holds those codes until the board does, and their
    ``you.xray`` stays empty."""
    rw = PokerRules(WAVE1_CATALOG)
    for card in (XRAY, upgraded(XRAY)):
        state = table(
            [1000, 1000, 1000],
            button=0,
            chaos={1: (card,)},
            rules=rw,
            events_mode=EventsMode.RANDOM,
        )
        state = rig(state, {0: "2C 3D", 1: "7H 8H", 2: "KS QS"}, board="AS 9D 4C JH 6S")
        state = rw.apply(state, Action("call", 0)).state  # seat 0 opens; seat 1, the small blind
        state = rw.apply(state, Action("play_card", 1, index=0)).state
        seen = {code for _, code in state.players[1].xray}
        assert len(seen) == (2 if card != XRAY else 1)
        assert {x["card"] for x in rw.view(state, 1)["you"]["xray"]} == seen
        hand = state.hand_no
        while state.phase is Phase.BETTING and state.hand_no == hand:
            for viewer in (0, 2, None):
                view = rw.view(state, viewer)
                hidden = seen - set(state.board)
                assert not hidden & _cards(view), f"seat {viewer} sees a Raio-X card"
                if viewer is not None:
                    assert view["you"]["xray"] == []
            seat = state.to_act
            assert seat is not None
            kind = "check" if "check" in rw.legal_actions(state, seat) else "call"
            state = rw.apply(state, Action(kind, seat)).state
            if seen <= set(state.board):
                break
        assert seen <= set(state.board), "the seen cards reach the board in this checked-down hand"
