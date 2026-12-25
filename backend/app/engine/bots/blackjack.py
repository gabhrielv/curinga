"""21 bot: decides from the seat's ``view`` only (exactly what a human would see).

A run's rivals play the same hands and differ in how they bet (``STYLES``, F4 spec §6.3)."""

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
STYLES = ("cautious", "watchful", "sharp")
OVERTAKE = 60  # what a rival bets beyond the gap it has to cover
WORTH_IT = 100  # and the least it bets to cover one


def decide(view: dict[str, Any], style: str | None = None) -> dict[str, Any] | None:
    """Return an action payload (as a client would send) or None when nothing to do. No style is
    the rooms' bot, who bets as the cautious rival."""
    if style is not None and style not in STYLES:
        raise ValueError(f"no such 21 rival: {style}")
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
        wanted = min(limits["max"], _wanted_bet(view, seat, style)) // 10 * 10
        return {"kind": "bet", "amount": max(limits["min"], wanted)}
    if "accept_bust" in legal:
        return {"kind": "use_insurance" if "use_insurance" in legal else "accept_bust"}
    if "hit" not in legal:
        return None
    return {"kind": _play_hand(view, legal, seat)}


def _wanted_bet(view: dict[str, Any], seat: dict[str, Any], style: str | None) -> int:
    """Cautious: a twentieth of its chips. Watchful: the same, but on the last round it bets to
    overtake. Sharp: the same while ahead; behind, a tenth, and in the last three rounds what
    covers the gap."""
    chips: int = seat["chips"]
    small = int(chips * BET_FRACTION)
    if style is None or style == "cautious":
        return small
    gap = max((s["chips"] for s in view["seats"] if s["seat"] != seat["seat"]), default=0) - chips
    left = view["total_rounds"] - view["round"] + 1
    cover = max(WORTH_IT, gap + OVERTAKE)
    if style == "watchful":
        return cover if gap > 0 and left == 1 else small
    if gap < 0:
        return small
    return cover if left <= 3 else chips // 10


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
