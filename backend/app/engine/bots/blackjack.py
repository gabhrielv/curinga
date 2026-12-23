"""21 bot: decides from the seat's ``view`` only (exactly what a human would see)."""

from __future__ import annotations

from typing import Any

from app.engine.blackjack.cards import JOKER, points
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
)
from app.engine.bots.blackjack_plays import card_to_play, hand_counts
from app.engine.bots.blackjack_strategy import (
    double_ev_from,
    five_card_hit_ev,
    hand_value,
    hit_ev_from,
    split_ev,
    stand_ev_from,
)
from app.engine.events.catalog import base_id

BET_FRACTION = 0.05
GALA_BET_FRACTION = 0.10  # Rodada de gala: every win pays double this round
SURRENDER_EV = -0.5  # Bandeira branca gives half the bet back


def decide(view: dict[str, Any]) -> dict[str, Any] | None:
    """Return an action payload (as a client would send) or None when nothing to do."""
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    legal: list[str] = me["legal"]
    seat = view["seats"][me["seat"]]
    active = {event["id"] for event in view["events"]["active"]}

    if "discard_card" in legal:
        return {"kind": "discard_card", "index": 0}
    if "needs" in me and "play_card" in legal:  # the own-turn rules
        own = card_to_play(view)
        if own is not None:
            return own
    elif "play_card" in legal:
        play = _card_to_play(view, me)
        if play is not None:
            index, choice = play
            payload: dict[str, Any] = {"kind": "play_card", "index": index}
            if choice:
                payload["choice"] = choice
            return payload
    if "bet" in legal:
        limits = me["bet_limits"]
        fraction = GALA_BET_FRACTION if GALA_ROUND in active else BET_FRACTION
        wanted = int(seat["chips"] * fraction) // 10 * 10
        return {"kind": "bet", "amount": max(limits["min"], min(limits["max"], wanted))}
    if "accept_bust" in legal:
        return {"kind": "use_insurance" if "use_insurance" in legal else "accept_bust"}
    if "hit" not in legal:
        return None
    return {"kind": _play_hand(view, legal, seat, active)}


def _play_hand(
    view: dict[str, Any], legal: list[str], seat: dict[str, Any], active: set[str]
) -> str:
    hand = seat["hands"][view["turn"]["hand"]]
    cards: list[str] = hand["cards"]
    target: int = view["target"]
    threshold: int = view["dealer_threshold"]
    joker = JOKER in cards
    hard, aces = hand_counts(hand)
    if hand.get("jokers_due"):  # Curinga: my next card never busts, and makes 21 from 10 up
        return "double" if "double" in legal and hand["total"] >= 10 else "hit"
    # under the own-turn rules these are my own plays of this round, not the table's events
    free_split = FREE_SPLIT in active or any(
        p["id"] == FREE_SPLIT and p["owner"] == seat["seat"] for p in view.get("plays", [])
    )
    five_pays: int = hand.get("five_pays", 1 if FIVE_CARD_RULE in active else 0)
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
    if "surrender" in legal:
        options["surrender"] = SURRENDER_EV
    return max(options, key=lambda kind: options[kind])  # a tie keeps the earlier option


def _card_to_play(view: dict[str, Any], me: dict[str, Any]) -> tuple[int, int] | None:
    """The hand card to play now and its choice (0: it asks for none), or None."""
    hand: list[str] = me["chaos_hand"]
    choices: list[list[int]] = me.get("card_choices") or [[] for _ in hand]
    for index in me["playable_cards"]:
        if _wants(base_id(hand[index]), view, me["seat"]):
            options = choices[index]
            return index, (options[0] if options else 0)
    return None


def _wants(card: str, view: dict[str, Any], seat: int) -> bool:
    """When to play each card from the hand (wave 1 spec §4.2, the "Bot" column)."""
    chips: list[int] = [s["chips"] for s in view["seats"] if not s["eliminated"]]
    others: list[int] = [
        s["chips"] for s in view["seats"] if not s["eliminated"] and s["seat"] != seat
    ]
    mine: int = view["seats"][seat]["chips"]
    rounds_left: int = view["total_rounds"] - view["round"]
    behind = mine < max(chips)
    if card == BUST_INSURANCE:
        return True
    if card == MOVING_TARGET:
        return rounds_left <= 3 and behind
    if card in (GALA_ROUND, FIVE_CARD_RULE):
        return behind
    if card == WHITE_FLAG:
        return not behind
    if card == FACE_UP:
        return rounds_left <= 3
    if card == JOKER_CARD:  # behind, or the score is tight (a rival within 10% of the leader)
        return behind or (bool(others) and max(others) >= mine * 0.9)
    return False  # Divisão livre, the cursed card and the drunk dealer stay in the hand
