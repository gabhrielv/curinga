"""Poker bots: A Rocha, O Maníaco and O Pescador (spec F2 §6).

A bot decides from its seat's ``view`` only (what a human there would see) plus its own random
stream. Before the flop it reads a starting-hand table adjusted by position; after the flop it
simulates the hand against the ranges the opponents' public actions suggest, then weighs the
equity against the pot odds. Short stacks play push-or-fold. Every personality reads the public
table stats and the chaos cards played this hand: its own wild and third card, and each
opponent's. It plays its own chaos cards by its reading of the hand, never by a draw (wave 1 spec
§11.3, ``read_hand`` and ``wants_card``).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from app.engine.bots.poker_equity import Opponent, equity
from app.engine.bots.poker_ranges import SHORT_STACK_BB, percentile, push_range
from app.engine.core.rng import Rng
from app.engine.events.catalog import base_id
from app.engine.poker.choices import best_wild, spy_target
from app.engine.poker.events import (
    BURN,
    INVERTED_HAND,
    SAFETY_NET,
    SPY_CARD,
    STEP_UP,
    SWAP,
    THREE_CARDS,
    WILD_CARD,
    XRAY,
)
from app.engine.poker.hands import RANKS, Category, hand_key

Payload = dict[str, Any]
MIN_HANDS_FOR_STATS = 8  # trust a player's stats only after this many hands
# Wave 1 spec §11.3: the Espiã goes facing a raise with a hand on the edge, where seeing a card
# decides the call.
SPY_EQUITY = (0.3, 0.55)
# Wave 1 (spec §5.2, the "Bot" column): the cards played by the equity on this street.
EQUITY_CARDS = (BURN, XRAY, SAFETY_NET, STEP_UP)
NEEDS_EQUITY = frozenset({SPY_CARD, *EQUITY_CARDS})
# Wave 1 spec §11.3: the Mordaça goes with a call or a bet from a good hand that is not the best,
# by the equity against the ranges: it wants the showdown without facing a new raise.
GAG_EQUITY = (0.45, 0.7)
WILD2_SAMPLES = 40  # deals with one Coringa+ hand (two wilds, ~1.5 ms to evaluate)


@dataclass(frozen=True, slots=True)
class Style:
    name: str
    play: float  # share of starting hands played (middle position, unopened pot)
    open_raise: float  # of those, the share opened with a raise (the rest limp)
    bluff: float  # chance to bet or raise without the goods when the spot is right
    call_factor: float  # > 1 calls more than the pot odds say, < 1 less
    value_edge: float  # equity needed to bet or raise for value
    push_factor: float  # widens or narrows the push-or-fold ranges


ROCK = Style(
    name="rock",
    play=0.18,
    open_raise=0.85,
    bluff=0.04,
    call_factor=0.85,
    value_edge=0.6,
    push_factor=0.8,
)
MANIAC = Style(
    name="maniac",
    play=0.45,
    open_raise=0.9,
    bluff=0.30,
    call_factor=1.0,
    value_edge=0.52,
    push_factor=1.3,
)
FISHER = Style(
    name="fisher",
    play=0.55,
    open_raise=0.25,
    bluff=0.05,
    call_factor=1.35,
    value_edge=0.62,
    push_factor=1.0,
)
STYLES: dict[str, Style] = {s.name: s for s in (ROCK, MANIAC, FISHER)}
ROTATION: tuple[str, ...] = ("rock", "maniac", "fisher")


def samples_for(opponents: Sequence[Opponent], mine_wild2: bool = False) -> int:
    """~300 simulated deals, fewer with many opponents so a decision stays under 100 ms. An
    opponent with a third hole card or a wild of its own costs another one to evaluate; two
    wilds (a Coringa+, mine or theirs) cost so much more that a few dozen deals must do."""
    doubled = mine_wild2 + sum(o.wild2 is not None for o in opponents)
    if doubled:
        return WILD2_SAMPLES // doubled
    load = sum(1 + (o.cards > 2) + (o.wild is not None) for o in opponents)
    return 300 if load <= 2 else 200 if load <= 5 else 120


def known_next(view: dict[str, Any]) -> tuple[str, ...]:
    """The coming board cards a Raio-X showed me (still to come: not dealt, burned or drawn)."""
    return tuple(x["card"] for x in view["you"].get("xray", ()) if x["coming"])


def equity_card(card: str, street: str, eq: float, facing_all_in: bool) -> bool:
    """When a card that reads the equity goes (wave 1 spec §5.2): Queima on the flop or the turn
    when the board helps the others; Raio-X before the turn or the river with a marginal hand;
    Rede facing an all-in with a hand the odds call; Degrau on the river just below."""
    if card == BURN:
        return street in ("flop", "turn") and eq < 0.4
    if card == XRAY:
        return street in ("flop", "turn") and 0.35 <= eq <= 0.55
    if card == SAFETY_NET:
        return facing_all_in and 0.35 <= eq <= 0.5
    if card == STEP_UP:
        return street == "river" and 0.3 <= eq <= 0.5
    return False


@dataclass(frozen=True, slots=True)
class Reading:
    """What a bot reads of its hand when it weighs a chaos card (wave 1 spec §11.3)."""

    street: str
    category: int  # my made hand's category with no wild (hole cards alone before the flop)
    wild_up: bool  # the best board card as my wild raises that category (only with a Coringa)
    facing_raise: bool  # chips to call, and someone raised on this street
    facing_all_in: bool
    below_range: bool  # before the flop: my hand is weaker than what my style plays here
    equity: float | None  # against the ranges, only when a playable card reads it


def wants_card(card_id: str, r: Reading) -> bool:
    """Whether my reading says this card goes now: the Espiã facing a raise with a hand on the
    edge; Três cartas and Troca before the flop with a hand below my range; the Coringa from the
    flop when its best card raises my hand; the Mão invertida from the flop with nothing made; the
    cards that read the equity in their windows (``equity_card``). Never the Mordaça: it goes
    with a bet (``_gag_with``). An upgraded card reads like its base."""
    card = base_id(card_id)
    if card == SPY_CARD:
        low, high = SPY_EQUITY
        return r.facing_raise and r.equity is not None and low <= r.equity <= high
    if card in (THREE_CARDS, SWAP):
        return r.street == "preflop" and r.below_range
    if card == WILD_CARD:
        return r.street != "preflop" and r.wild_up
    if card == INVERTED_HAND:
        return r.street != "preflop" and r.category == Category.HIGH_CARD
    if card in EQUITY_CARDS:
        return r.equity is not None and equity_card(card, r.street, r.equity, r.facing_all_in)
    return False


def read_hand(view: dict[str, Any], style_name: str | None, rng: Rng) -> Reading:
    """My reading of the hand on this view. The costly parts only when a playable card needs
    them: the best wild with a Coringa, the equity (a share of the usual deals) with an Espiã or
    a card of ``EQUITY_CARDS``."""
    style = STYLES.get(style_name or "rock", ROCK)
    t = Table.read(view)
    me = view["you"]
    hand = {base_id(me["chaos_hand"][i]) for i in me["playable_cards"]}
    board: list[str] = view["board"]
    cards = [*t.hole, *board]
    category = hand_key(cards)[0]
    wild_up = (
        bool(board)
        and WILD_CARD in hand
        and (hand_key(cards, best_wild(t.hole, board, board))[0] > category)
    )
    preflop = view["street"] == "preflop"
    return Reading(
        street=view["street"],
        category=category,
        wild_up=wild_up,
        facing_raise=t.to_call > 0 and bool(t.raises()),
        facing_all_in=t.to_call > 0
        and (t.to_call >= t.stack or any(s["all_in"] for s in t.opponents)),
        below_range=preflop and percentile(t.hole) > _widen(style.play, t.players),
        equity=_equity(t, rng, share=3) if hand & NEEDS_EQUITY else None,
    )


def decide(view: dict[str, Any], style_name: str | None, rng: Rng) -> Payload | None:
    """An action payload (as a client would send it) or None when the seat has nothing to do."""
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    style = STYLES.get(style_name or "rock", ROCK)
    legal: list[str] = me["legal"]
    if "pick_card" in legal:  # Três cartas+: the card that makes my better hand
        return {"kind": "pick_card", "index": _better_pick(view, me)}
    if "play_card" in legal:
        card = _card_to_play(view, me, rng, style.name)
        if card is not None:
            return card
    if "fold" not in legal:
        return None  # not this seat's turn
    table = Table.read(view)
    if view["street"] == "preflop":
        return _gag_with(table, _preflop(table, style, rng), rng)
    return _gag_with(table, _postflop(table, style, rng), rng)


def _gag_with(t: Table, payload: Payload, rng: Rng) -> Payload:
    """Wave 1 spec §11.3: my Mordaça goes with my call, raise or all-in when my hand is good but
    not the best (``GAG_EQUITY``)."""
    index = t.view["you"].get("gag")
    if index is None or payload["kind"] not in ("call", "raise", "all_in"):
        return payload
    low, high = GAG_EQUITY
    if low <= _equity(t, rng, share=3) < high:
        return {**payload, "gag": index}
    return payload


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
    """Each opponent's likely starting hands, from what they did before the flop, with its own
    third card and its own wild when it played them (spec F2 §6.3)."""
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
        known = tuple(spied["cards"]) if spied and spied["seat"] == s["seat"] else ()
        # a boss may see one of the player's cards (F4 spec §7, A Cartomante)
        known = (*known, *(c for c in s.get("hole", ()) if c and c not in known))
        out.append(
            Opponent(
                width,
                known,
                _made(t, s),
                cards=s["cards"],
                wild=s["wild"],
                wild2=s.get("wild2"),
            )
        )
    return out


def _equity(t: Table, rng: Rng, share: int = 1) -> float:
    """My equity on this view: my own wilds, the opponents' ranges and what a Raio-X showed me.
    ``share``: a fraction of the usual deals (a card's decision, before the betting one)."""
    me = t.view["seats"][t.seat]
    ranges = _ranges(t)
    wild2 = me.get("wild2")
    return equity(
        t.hole,
        t.view["board"],
        ranges,
        rng,
        samples=max(1, samples_for(ranges, wild2 is not None) // share),
        wild=me["wild"],
        wild2=wild2,
        inverted=t.view["inverted"],
        known_next=known_next(t.view),
    )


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
    ranges = _ranges(t)
    eq = _equity(t, rng)  # with my own wilds; another seat's are not mine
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
def _card_to_play(
    view: dict[str, Any], me: dict[str, Any], rng: Rng, style_name: str = "rock"
) -> Payload | None:
    """Spec F2 §6.3 and wave 1 spec §11.3: on my own turn, before acting, at most one card per
    turn: the first card of my hand, in its order, that my reading wants (``wants_card``); no
    draw. The payload carries the choice the card needs (spec F2 §4): the board card that makes
    my best hand (two for a Coringa+), the opponent who put the most chips in the hand, or my
    weakest hole card."""
    seat: int = me["seat"]
    now = len(view["history"])
    if any(p["owner"] == seat and p["at"] == now for p in view["events"]["active"]):
        return None  # I already played one this turn
    if not me["playable_cards"]:
        return None
    r = read_hand(view, style_name, rng)
    index = next(
        (i for i in sorted(me["playable_cards"]) if wants_card(me["chaos_hand"][i], r)), None
    )
    if index is None:
        return None
    payload: Payload = {"kind": "play_card", "index": index}
    needs = me["needs"][index]
    if "card" in needs:
        payload["card"] = best_wild(me["hole"], view["board"], needs["card"])
    if "card2" in needs:  # Coringa+: the best second card, with the first one wild
        others = [card for card in needs["card2"] if card != payload["card"]]
        payload["card2"] = best_wild(me["hole"], view["board"], others, payload["card"])
    if "target" in needs:
        payload["target"] = spy_target(view["seats"], seat)
    if "hole" in needs:  # Troca: my weakest card goes
        payload["card"] = min(needs["hole"], key=lambda card: RANKS.index(card[0]))
    return payload


def _better_pick(view: dict[str, Any], me: dict[str, Any]) -> int:
    """Três cartas+: the card of the two that gives the better hand with mine and the board."""
    mine = view["seats"][me["seat"]]
    keys = [
        hand_key([*me["hole"], card, *view["board"]], mine["wild"], mine.get("wild2"))
        for card in me["pick"]
    ]
    return 1 if keys[1] > keys[0] else 0
