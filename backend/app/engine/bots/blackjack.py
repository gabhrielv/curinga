"""21 bot: decides from the seat's ``view`` only (exactly what a human would see)."""

from __future__ import annotations

from typing import Any

from app.engine.blackjack.cards import points
from app.engine.blackjack.events import BUST_INSURANCE, MOVING_TARGET
from app.engine.bots.blackjack_strategy import double_ev, hit_ev, stand_ev

BET_FRACTION = 0.05


def decide(view: dict[str, Any]) -> dict[str, Any] | None:
    """Return an action payload (as a client would send) or None when nothing to do."""
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    legal: list[str] = me["legal"]
    seat = view["seats"][me["seat"]]

    if "discard_card" in legal:
        return {"kind": "discard_card", "index": 0}
    if "play_card" in legal:
        card_index = _card_to_play(view, me)
        if card_index is not None:
            return {"kind": "play_card", "index": card_index}
    if "bet" in legal:
        limits = me["bet_limits"]
        wanted = int(seat["chips"] * BET_FRACTION) // 10 * 10
        return {"kind": "bet", "amount": max(limits["min"], min(limits["max"], wanted))}
    if "accept_bust" in legal:
        return {"kind": "use_insurance"}
    if "hit" not in legal:
        return None

    hand = seat["hands"][view["turn"]["hand"]]
    cards: list[str] = hand["cards"]
    target: int = view["target"]
    threshold: int = view["dealer_threshold"]
    upcard = points(view["dealer"]["cards"][0])
    hard = sum(points(c) for c in cards)
    aces = sum(1 for c in cards if c[0] == "A")

    if "split" in legal and cards[0][0] in "A8":
        return {"kind": "split"}
    stand = stand_ev(hand["total"], upcard, threshold, target)
    hit = hit_ev(hard, aces, upcard, threshold, target)
    if "double" in legal and double_ev(hard, aces, upcard, threshold, target) > max(stand, hit):
        return {"kind": "double"}
    return {"kind": "hit" if hit > stand else "stand"}


def _card_to_play(view: dict[str, Any], me: dict[str, Any]) -> int | None:
    hand: list[str] = me["chaos_hand"]
    playable: list[int] = me["playable_cards"]
    for index in playable:
        card = hand[index]
        if card == BUST_INSURANCE:
            return index
        if card == MOVING_TARGET and _behind_late(view, me["seat"]):
            return index
    return None


def _behind_late(view: dict[str, Any], seat: int) -> bool:
    chips: list[int] = [s["chips"] for s in view["seats"] if not s["eliminated"]]
    rounds_left: int = view["total_rounds"] - view["round"]
    mine: int = view["seats"][seat]["chips"]
    return rounds_left <= 3 and mine < max(chips)
