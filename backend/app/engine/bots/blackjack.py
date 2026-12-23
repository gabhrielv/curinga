"""21 bot: decides from the seat's ``view`` only (exactly what a human would see)."""

from __future__ import annotations

from typing import Any

from app.engine.blackjack.cards import JOKER, points
from app.engine.blackjack.events import FREE_SPLIT
from app.engine.bots.blackjack_plays import card_to_play, hand_counts
from app.engine.bots.blackjack_strategy import (
    double_ev_from,
    five_card_hit_ev,
    hand_value,
    hit_ev_from,
    split_ev,
    stand_ev_from,
)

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
        play = card_to_play(view)
        if play is not None:
            return play
    if "bet" in legal:
        limits = me["bet_limits"]
        wanted = int(seat["chips"] * BET_FRACTION) // 10 * 10
        return {"kind": "bet", "amount": max(limits["min"], min(limits["max"], wanted))}
    if "accept_bust" in legal:
        return {"kind": "use_insurance" if "use_insurance" in legal else "accept_bust"}
    if "hit" not in legal:
        return None
    return {"kind": _play_hand(view, legal, seat)}


def _play_hand(view: dict[str, Any], legal: list[str], seat: dict[str, Any]) -> str:
    hand = seat["hands"][view["turn"]["hand"]]
    cards: list[str] = hand["cards"]
    target: int = view["target"]
    threshold: int = view["dealer_threshold"]
    joker = JOKER in cards
    hard, aces = hand_counts(hand)
    if hand["jokers_due"]:  # Curinga: my next card never busts, and makes 21 from 10 up
        return "double" if "double" in legal and hand["total"] >= 10 else "hit"
    free_split = any(p["id"] == FREE_SPLIT and p["owner"] == seat["seat"] for p in view["plays"])
    five_pays: int = hand["five_pays"]
    dealer: list[str] = view["dealer"]["cards"]  # both cards when Carta virada shows the hole
    upcard = points(dealer[0])
    d_hard = sum(points(c) for c in dealer)
    d_aces = sum(1 for c in dealer if c[0] == "A")

    if "split" in legal and not joker and not free_split and cards[0][0] in "A8":
        return "split"
    total = hand_value(hard, aces, target)
    options = {
        "stand": stand_ev_from(total, d_hard, d_aces, threshold, target),
        "hit": hit_ev_from(hard, aces, d_hard, d_aces, threshold, target),
    }
    if five_pays and len(cards) == 4:
        options["hit"] = five_card_hit_ev(hard, aces, 4, five_pays, upcard, threshold, target)
    if "double" in legal:
        options["double"] = double_ev_from(hard, aces, d_hard, d_aces, threshold, target)
    if "split" in legal and not joker and free_split:
        first, second = (points(c) for c in cards[:2])
        options["split"] = (
            split_ev(first, upcard, threshold, target) + split_ev(second, upcard, threshold, target)
        ) / 2
    return max(options, key=lambda kind: options[kind])  # a tie keeps the earlier option
