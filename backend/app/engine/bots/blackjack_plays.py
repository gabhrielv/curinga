"""When a 21 bot plays its chaos cards on its own turn (wave 1 spec §11.2, the Bot column).

It reads the seat's ``view`` only. Cards that tell something come first, so the rest are decided
knowing it; the bot is asked again after each play."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from app.engine.blackjack.cards import JOKER, points
from app.engine.blackjack.events import (
    BUST_INSURANCE,
    CURSED_CARD,
    DRUNK_DEALER,
    FACE_UP,
    FIVE_CARD_RULE,
    FREE_SPLIT,
    GALA_ROUND,
    JOKER_CARD,
    MOVING_TARGET,
    WHITE_FLAG,
)
from app.engine.bots.blackjack_strategy import best_ev_from, five_card_hit_ev, split_ev
from app.engine.events.catalog import base_id

HALF_THE_BET = -0.5  # what a Bandeira branca leaves


@dataclass(frozen=True, slots=True)
class Reading:
    """My hand in play and the dealer's, as the view shows them."""

    view: dict[str, Any]
    cards: tuple[str, ...]
    total: int
    hard: int
    aces: int
    upcard: int  # 2 to 11: an ace is high here
    hole_known: bool

    @property
    def strong_dealer(self) -> bool:
        return self.upcard >= 7

    def ev(self, target: int | None = None, threshold: int | None = None) -> float:
        """What my hand is worth played well, under these rules or the table's."""
        dealer = self.view["dealer"]["cards"]
        return best_ev_from(
            self.hard,
            self.aces,
            sum(points(c) for c in dealer),
            sum(1 for c in dealer if c[0] == "A"),
            threshold or self.view["dealer_threshold"],
            target or self.view["target"],
        )


def hand_counts(hand: dict[str, Any]) -> tuple[int, int]:
    """(hard total, aces) as the strategy counts them; a joker reads as the hand's total, soft
    while it can still count lower."""
    cards: list[str] = hand["cards"]
    if JOKER in cards:
        return (hand["total"] - 10, 1) if hand["soft"] else (hand["total"], 0)
    return sum(points(c) for c in cards), sum(1 for c in cards if c[0] == "A")


def card_to_play(view: dict[str, Any]) -> dict[str, Any] | None:
    """The payload of the card to play now, or None to keep them all."""
    me = view["you"]
    held = {base_id(me["chaos_hand"][i]): i for i in reversed(me["playable_cards"])}
    if BUST_INSURANCE in held:  # playable only on a bust
        return {"kind": "play_card", "index": held[BUST_INSURANCE]}
    reading = _read(view)
    for card, wants in _WANTS:
        if card not in held:
            continue
        index = held[card]
        asked: dict[str, list[int]] = me["needs"][index]
        choice = wants(reading, asked.get("choice", []))
        if choice is None:
            continue
        payload: dict[str, Any] = {"kind": "play_card", "index": index}
        if "choice" in asked:
            payload["choice"] = choice
        if "hand" in asked:
            payload["hand"] = view["turn"]["hand"]
        return payload
    return None


def _read(view: dict[str, Any]) -> Reading:
    hand = view["seats"][view["you"]["seat"]]["hands"][view["turn"]["hand"]]
    hard, aces = hand_counts(hand)
    dealer = view["dealer"]["cards"]
    return Reading(
        view=view,
        cards=tuple(hand["cards"]),
        total=hand["total"],
        hard=hard,
        aces=aces,
        upcard=11 if dealer[0][0] == "A" else points(dealer[0]),
        hole_known=len(dealer) > 1,
    )


# Each answers None (keep the card) or the choice it plays with (0 when the card asks for none).
def _face_up(r: Reading, _: list[int]) -> int | None:
    return 0 if 12 <= r.total <= 16 and r.strong_dealer else None


def _limit(r: Reading, offered: list[int]) -> int | None:
    me = r.view["you"]["seat"]
    others = [h for s in r.view["seats"] if s["seat"] != me for h in s["hands"]]
    stood_high = any(h["stood"] and not h["busted"] and h["total"] in (20, 21) for h in others)
    if 19 in offered and (stood_high or r.upcard == 10) and r.ev(19, 15) > r.ev():
        return 19
    if 25 in offered and 12 <= r.total <= 16 and r.strong_dealer and r.ev(25, 21) > r.ev():
        return 25
    return None


def _drunk(r: Reading, _: list[int]) -> int | None:
    if 12 <= r.total <= 16 and r.strong_dealer:
        return 15
    return 18 if 18 <= r.total <= 20 else None


def _curse(r: Reading, _: list[int]) -> int | None:
    seats = r.view["seats"]
    mine = seats[r.view["you"]["seat"]]
    rivals = [s["chips"] for s in seats if s is not mine and not s["eliminated"]]
    return 0 if rivals and mine["chips"] > max(rivals) else None


def _flag(r: Reading, _: list[int]) -> int | None:
    if r.hole_known:
        return 0 if r.ev() < HALF_THE_BET else None
    if r.aces or _pair_of_eights(r):
        return None
    table = (r.total == 16 and r.upcard >= 9) or (r.total == 15 and r.upcard == 10)
    return 0 if table else None


def _pair_of_eights(r: Reading) -> bool:
    return len(r.cards) == 2 and all(c[0] == "8" for c in r.cards)


def _free_split(r: Reading, _: list[int]) -> int | None:
    if JOKER in r.cards:
        return None
    up = 1 if r.upcard == 11 else r.upcard
    rules = (up, r.view["dealer_threshold"], r.view["target"])
    first, second = (points(c) for c in r.cards)
    return 0 if (split_ev(first, *rules) + split_ev(second, *rules)) / 2 > r.ev() else None


def _joker(r: Reading, _: list[int]) -> int | None:
    return 0 if r.total >= 10 else None


def _five(r: Reading, _: list[int]) -> int | None:
    if len(r.cards) != 4:
        return None
    up = 1 if r.upcard == 11 else r.upcard
    rules = (up, r.view["dealer_threshold"], r.view["target"])
    return 0 if five_card_hit_ev(r.hard, r.aces, 4, 1, *rules) > r.ev() else None


def _gala(r: Reading, _: list[int]) -> int | None:
    doubles = r.total == 11 and "double" in r.view["you"]["legal"]
    return 0 if (r.total in (19, 20) or doubles) and not r.strong_dealer else None


_WANTS: tuple[tuple[str, Callable[[Reading, list[int]], int | None]], ...] = (
    (FACE_UP, _face_up),
    (WHITE_FLAG, _flag),
    (FREE_SPLIT, _free_split),
    (JOKER_CARD, _joker),
    (MOVING_TARGET, _limit),
    (DRUNK_DEALER, _drunk),
    (FIVE_CARD_RULE, _five),
    (GALA_ROUND, _gala),
    (CURSED_CARD, _curse),
)
