"""Poker bots: A Rocha, O Maníaco and O Pescador (spec F2 §6).

A bot decides from its seat's ``view`` only (what a human there would see) plus its own random
stream. Before the flop it reads a starting-hand table adjusted by position; after the flop it
simulates the hand against the ranges the opponents' public actions suggest, then weighs the
equity against the pot odds. Short stacks play push-or-fold. Every personality reads the public
table stats and the chaos events.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.engine.bots.poker_equity import Opponent, equity
from app.engine.bots.poker_ranges import SHORT_STACK_BB, percentile, push_range
from app.engine.core.rng import Rng
from app.engine.poker.events import DOUBLE_BLINDS, INVERTED_HAND, SPY_CARD, WILD_CARD
from app.engine.poker.hands import Category

Payload = dict[str, Any]
MIN_HANDS_FOR_STATS = 8  # trust a player's stats only after this many hands


@dataclass(frozen=True, slots=True)
class Style:
    name: str
    play: float  # share of starting hands played (middle position, unopened pot)
    open_raise: float  # of those, the share opened with a raise (the rest limp)
    bluff: float  # chance to bet or raise without the goods when the spot is right
    call_factor: float  # > 1 calls more than the pot odds say, < 1 less
    value_edge: float  # equity needed to bet or raise for value
    push_factor: float  # widens or narrows the push-or-fold ranges
    keep: tuple[str, ...]  # chaos cards in the order this style uses them best


ROCK = Style(
    name="rock",
    play=0.18,
    open_raise=0.85,
    bluff=0.04,
    call_factor=0.85,
    value_edge=0.6,
    push_factor=0.8,
    keep=(SPY_CARD, DOUBLE_BLINDS, WILD_CARD, INVERTED_HAND),
)
MANIAC = Style(
    name="maniac",
    play=0.45,
    open_raise=0.9,
    bluff=0.30,
    call_factor=1.0,
    value_edge=0.52,
    push_factor=1.3,
    keep=(DOUBLE_BLINDS, INVERTED_HAND, SPY_CARD, WILD_CARD),
)
FISHER = Style(
    name="fisher",
    play=0.55,
    open_raise=0.25,
    bluff=0.05,
    call_factor=1.35,
    value_edge=0.62,
    push_factor=1.0,
    keep=(WILD_CARD, SPY_CARD, INVERTED_HAND, DOUBLE_BLINDS),
)
STYLES: dict[str, Style] = {s.name: s for s in (ROCK, MANIAC, FISHER)}
ROTATION: tuple[str, ...] = ("rock", "maniac", "fisher")


def samples_for(opponents: int) -> int:
    """~300 simulated deals, fewer with many opponents so a decision stays under 100 ms."""
    return 300 if opponents <= 2 else 200


def decide(view: dict[str, Any], style_name: str | None, rng: Rng) -> Payload | None:
    """An action payload (as a client would send it) or None when the seat has nothing to do."""
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    style = STYLES.get(style_name or "rock", ROCK)
    legal: list[str] = me["legal"]
    if "discard_card" in legal:
        return {"kind": "discard_card", "index": _discard(me["chaos_hand"], style)}
    if "play_card" in legal:
        card = _card_to_play(view, me, style)
        if card is not None:
            return {"kind": "play_card", "index": card}
    if "fold" not in legal:
        return None  # not this seat's turn (a card could be played, but none is worth it)
    table = Table.read(view)
    if view["street"] == "preflop":
        return _preflop(table, style, rng)
    return _postflop(table, style, rng)


# --------------------------------------------------------------------------- reading the table
@dataclass(frozen=True, slots=True)
class Table:
    view: dict[str, Any]
    seat: int
    hole: list[str]
    legal: list[str]
    to_call: int
    pot: int
    big: int
    stack: int  # my chips behind
    min_to: int
    max_to: int
    current_bet: int
    opponents: list[dict[str, Any]]  # seats still in the hand, not me

    @staticmethod
    def read(view: dict[str, Any]) -> Table:
        me = view["you"]
        seat = me["seat"]
        return Table(
            view=view,
            seat=seat,
            hole=me["hole"],
            legal=me["legal"],
            to_call=me["to_call"],
            pot=view["pot"],
            big=view["blinds"]["big"],
            stack=view["seats"][seat]["chips"],
            min_to=me["raise"]["min"],
            max_to=me["raise"]["max"],
            current_bet=view["current_bet"],
            opponents=[s for s in view["seats"] if s["in_hand"] and s["seat"] != seat],
        )

    @property
    def players(self) -> int:
        return sum(1 for s in self.view["seats"] if not s["eliminated"])

    @property
    def effective_bb(self) -> float:
        mine: int = self.stack + self.view["seats"][self.seat]["bet"]
        theirs: int = max((s["chips"] + s["bet"] for s in self.opponents), default=mine)
        return min(mine, theirs) / max(self.big, 1)

    def street_actions(self) -> list[dict[str, Any]]:
        return [a for a in self.view["history"] if a["street"] == self.view["street"]]

    def raises(self, street: str | None = None) -> list[dict[str, Any]]:
        street = street or self.view["street"]
        return [
            a
            for a in self.view["history"]
            if a["street"] == street and a["kind"] in ("raise", "all_in")
        ]

    def left_to_act(self) -> int:
        """Opponents still to act after me on this street (they have chips and have not acted)."""
        acted = {
            a["seat"]
            for a in self.street_actions()
            if a["kind"] not in ("small_blind", "big_blind")
        }
        return sum(1 for s in self.opponents if s["chips"] > 0 and s["seat"] not in acted)

    def position_bonus(self) -> float:
        """Later seats play more hands: the button most, the first seats least."""
        seats = len([s for s in self.view["seats"] if not s["eliminated"]])
        if seats <= 2:
            return 0.08
        after = self.left_to_act()
        if after == 0 or self.seat == self.view["button"]:
            return 0.08
        return -0.05 if after >= 3 else 0.0


def _widen(share: float, players: int) -> float:
    """A style's share of hands is set for six players; fewer opponents mean more hands are
    worth playing (heads-up the Rocha plays about 60%)."""
    keep: float = (1 - share) ** (5 / max(players - 1, 1))
    return 1 - keep


def _value_edge(style: Style, opponents: int) -> float:
    """The equity a bet for value needs: the style's heads-up edge, scaled down from 50% to the
    fair share of a multiway pot."""
    fair = 1 / (opponents + 1)
    return fair + (style.value_edge - 0.5) * 2 * (1 - fair)


def _tight_table(t: Table) -> bool:
    """Every opponent plays fewer hands than a quarter of a six-seat table would, scaled to
    this table's size (heads-up that is about three hands in four)."""
    limit = _widen(0.25, t.players)
    return all(_rate(s["stats"], "vpip", limit) < limit for s in t.opponents)


def _rate(stats: dict[str, int], key: str, default: float) -> float:
    if stats["hands"] < MIN_HANDS_FOR_STATS:
        return default
    return stats[key] / stats["hands"]


def _aggressor(t: Table) -> dict[str, Any] | None:
    raises = t.raises()
    if not raises:
        return None
    seat = raises[-1]["seat"]
    return next((s for s in t.view["seats"] if s["seat"] == seat), None)


# ----------------------------------------------------------------------------------- actions
def _to(t: Table, total: int) -> Payload:
    """Bet or raise to ``total``, clamped to the legal range; big bets become all-ins."""
    if "raise" not in t.legal:
        return {"kind": "all_in"} if "all_in" in t.legal else _passive(t)
    total = max(t.min_to, min(t.max_to, total))
    if total >= t.max_to or total - t.current_bet >= 0.6 * t.stack:
        return {"kind": "all_in"} if "all_in" in t.legal else {"kind": "raise", "amount": t.max_to}
    return {"kind": "raise", "amount": total}


def _passive(t: Table) -> Payload:
    return {"kind": "check"} if "check" in t.legal else {"kind": "call"}


def _fold_or_check(t: Table) -> Payload:
    return {"kind": "check"} if "check" in t.legal else {"kind": "fold"}


# ---------------------------------------------------------------------------------- pre-flop
def _preflop(t: Table, style: Style, rng: Rng) -> Payload:
    strength = percentile(t.hole)
    if t.view["inverted"]:
        strength = 1.0 - strength  # an inverted hand: the worst cards are the best
    play = _widen(style.play, t.players) + t.position_bonus()
    if t.view["blinds"]["doubled"]:
        play *= 0.8 if style is ROCK else 1.2 if style is MANIAC else 1.0
    if t.view["inverted"] and style is MANIAC:
        play *= 1.2
    if style is MANIAC and _tight_table(t):
        play *= 1.3  # steal more blinds from players who fold too much
    if t.effective_bb < SHORT_STACK_BB:
        return _push_or_fold(t, style, strength)
    raises = t.raises("preflop")
    if not raises:
        if strength <= play * style.open_raise or (strength <= play and rng.randbelow(100) < 20):
            limpers = sum(1 for a in t.street_actions() if a["kind"] == "call")
            return _to(t, int(t.big * (2.5 + limpers)))
        if strength <= play:
            return _passive(t)
        return _fold_or_check(t)
    raiser = _aggressor(t)
    width = play * 0.5
    if raiser is not None:
        if _rate(raiser["stats"], "pfr", 0.2) > 0.3:
            width *= 1.4  # they raise too much: defend wider
        elif _rate(raiser["stats"], "vpip", 0.3) < 0.2:
            width *= 0.7  # a tight player's raise means a strong hand
    if strength <= width * 0.3 or (
        style is MANIAC and strength <= width * 0.5 and rng.randbelow(100) < 35
    ):
        return _to(t, t.current_bet * 3)
    price = t.to_call / (t.pot + t.to_call)
    if strength <= width * style.call_factor or (price < 0.2 and strength <= play):
        return {"kind": "call"}
    return _fold_or_check(t)


def _push_or_fold(t: Table, style: Style, strength: float) -> Payload:
    if not t.raises("preflop"):
        if strength <= push_range(t.effective_bb, t.left_to_act()) * style.push_factor:
            return {"kind": "all_in"} if "all_in" in t.legal else _passive(t)
        return _fold_or_check(t)
    price = t.to_call / (t.pot + t.to_call)
    call_range = push_range(t.effective_bb, 1) * 0.6 * style.push_factor + (
        0.25 if price < 0.25 else 0.0
    )
    if strength <= call_range:
        return {"kind": "call"} if "call" in t.legal else _passive(t)
    return _fold_or_check(t)


# --------------------------------------------------------------------------------- post-flop
def _ranges(t: Table) -> list[Opponent]:
    """Each opponent's likely starting hands, from what they did before the flop."""
    pre = [a for a in t.view["history"] if a["street"] == "preflop"]
    spied = t.view["you"]["spied"]
    out = []
    for s in t.opponents:
        acts = {a["kind"] for a in pre if a["seat"] == s["seat"]}
        if acts & {"raise", "all_in"}:
            width = max(0.08, _rate(s["stats"], "pfr", 0.2))
        elif "call" in acts:
            width = max(0.15, _rate(s["stats"], "vpip", 0.45))
        else:
            width = 1.0
        known = (spied["card"],) if spied and spied["seat"] == s["seat"] else ()
        out.append(Opponent(width, known, _made(t, s)))
    return out


def _made(t: Table, seat: dict[str, Any]) -> int:
    """What a bet after the flop says: a pair at least, two pair after a second one. Players
    who raise too much before the flop are not trusted to have it."""
    if _rate(seat["stats"], "pfr", 0.2) > 0.3:
        return 0
    bets = sum(
        1
        for a in t.view["history"]
        if a["seat"] == seat["seat"]
        and a["street"] != "preflop"
        and a["kind"] in ("raise", "all_in")
    )
    return 0 if bets == 0 else Category.PAIR if bets == 1 else Category.TWO_PAIR


def _postflop(t: Table, style: Style, rng: Rng) -> Payload:
    board = t.view["board"]
    wild_index = t.view["wild_index"]
    wild = board[wild_index] if wild_index is not None else None
    ranges = _ranges(t)
    eq = equity(
        t.hole,
        board,
        ranges,
        rng,
        samples=samples_for(len(ranges)),
        wild=wild,
        inverted=t.view["inverted"],
    )
    river = t.view["street"] == "river"
    bluff = style.bluff
    if style is MANIAC and _tight_table(t):
        bluff *= 1.6  # they fold too much: attack
    size = t.current_bet + max(t.big, (t.pot * 2) // 3)
    edge = _value_edge(style, len(ranges))
    if t.to_call == 0:
        if eq >= edge:
            return _to(t, size)
        checked = all(a["kind"] == "check" for a in t.street_actions())
        draw = not river and 0.3 <= eq < edge
        weak = eq < 0.25 if river else draw or eq < 0.3
        bluffing = weak and rng.randbelow(1000) < bluff * 1000
        if checked and (bluffing or _continuation(t, style, rng)):
            return _to(t, size)  # bluffs and continuation bets use the value size
        return {"kind": "check"}
    price = t.to_call / (t.pot + t.to_call)
    aggressor = _aggressor(t)
    factor = style.call_factor
    if aggressor is not None and _rate(aggressor["stats"], "pfr", 0.2) > 0.3:
        factor *= 1.15  # call more against someone who raises too much
    if eq >= edge + 0.12:
        return _to(t, t.current_bet * 3)
    if eq * factor >= price:
        return {"kind": "call"}
    if not river and eq >= 0.3 and rng.randbelow(1000) < bluff * 500:
        return _to(t, t.current_bet * 3)  # a semi-bluff raise with a draw
    return {"kind": "fold"}


def _continuation(t: Table, style: Style, rng: Rng) -> bool:
    """On the flop, the pre-flop raiser often bets again when checked to."""
    if t.view["street"] != "flop":
        return False
    raisers = [a["seat"] for a in t.raises("preflop")]
    chance = min(0.9, 0.35 + 2 * style.bluff)
    return bool(raisers) and raisers[-1] == t.seat and rng.randbelow(1000) < chance * 1000


# ------------------------------------------------------------------------------- chaos cards
def _card_to_play(view: dict[str, Any], me: dict[str, Any], style: Style) -> int | None:
    """Spy at once; wild or inverted when behind in chips; doubled blinds as the big stack."""
    hand: list[str] = me["chaos_hand"]
    alive = [s["chips"] + s["bet"] for s in view["seats"] if not s["eliminated"]]
    mine = view["seats"][me["seat"]]["chips"] + view["seats"][me["seat"]]["bet"]
    playable: list[int] = me["playable_cards"]
    for index in playable:
        card = hand[index]
        if card == SPY_CARD:
            return index
        if card in (WILD_CARD, INVERTED_HAND) and mine < sum(alive) / len(alive):
            return index
        if card == DOUBLE_BLINDS and mine >= max(alive):
            return index
    return None


def _discard(hand: list[str], style: Style) -> int:
    """Drop the old card this style uses worst (the newest card always stays)."""
    old = hand[:-1]
    rank = {card: i for i, card in enumerate(style.keep)}
    return max(range(len(old)), key=lambda i: rank.get(old[i], len(rank)))
