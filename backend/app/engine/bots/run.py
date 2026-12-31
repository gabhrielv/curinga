"""Bots that play the solo run, to set its numbers by simulation (F4 spec §11). Like the games'
bots they decide from the views alone. Nothing here is used in a real run: there, a person decides.

The measured player bets with an eye on the rival at the 21, is the rock at poker and the casual
bot at chess.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any, Literal

from app.engine.blackjack.rules import BlackjackRules
from app.engine.bots import blackjack, chess, poker
from app.engine.catalog import CATALOG
from app.engine.chess.rules import ChessRules
from app.engine.core.rng import Rng
from app.engine.events.catalog import Rarity, base_id, is_upgraded
from app.engine.house import HouseTerms, complete, open_account
from app.engine.poker.rules import PokerRules
from app.engine.run import difficulty
from app.engine.run.deals import BENEFITS
from app.engine.run.fight import ME, FightSpec, fight_seed, fight_spec, report
from app.engine.run.rules import RunRules
from app.engine.run.state import FightReport, RunAction, RunPhase, RunState

# never asks; only at a boss; whatever a win pays, and all there is at a boss; whenever it may
type Policy = Literal["never", "thrifty", "careful", "always"]
type View = Mapping[str, Any]
type Wants = Callable[[View, int], bool]  # another card, after spending this much in the fight?
# who thinks for the other seats: the game, what that seat sees, its style, the seed and its stream
type Theirs = Callable[[str, View, str | None, bytes, str], dict[str, Any] | None]
type Fight = Callable[[RunState, FightSpec, bytes], FightReport]

LONGEST = 40_000  # decisions of a fight, or of a run: more is a loop
_RANK = {Rarity.COMMON: 0, Rarity.RARE: 1, Rarity.LEGENDARY: 2}


# ------------------------------------------------------------------ asking the house
def asks(house: View, policy: Policy, *, act: int, boss: bool, pays: int) -> bool:
    """Whether to ask for a card now. ``pays``: what a win would give back beyond what this fight
    has spent already."""
    if house["why_not"] is not None or policy == "never":
        return False
    price: int = house["price"]
    if policy == "always" or boss or price == 0:
        return True
    if policy == "thrifty":
        return False
    if not _alive(house, act):
        return True  # losing already ends the run: nothing is worth keeping
    return price <= pays and ("fichas" in house["pay"] or _alive(house, act, price))


def way_to_pay(house: View, *, act: int, boss: bool) -> str:
    """Into the debt, that a win takes off, unless a defeat would then end the run: Fichas do not
    come back with a win, and they buy deals."""
    ways: list[str] = house["pay"]
    safe = boss or _alive(house, act, house["price"])
    return "debt" if "debt" in ways and (safe or "fichas" not in ways) else ways[-1]


def _alive(house: View, act: int, more: int = 0) -> bool:
    """Whether a defeat now, owing ``more``, would leave the run going."""
    return bool(house["debt"] + difficulty.ACTS[act - 1].defeat + more <= house["limit"])


def ruler_worth(terms: HouseTerms) -> int:
    """What the steps still to come pay on a win, wherever the debt is."""
    _, each, over = complete(open_account(terms, bytes(16), {})[0])
    return sum(each) + over


def wants(policy: Policy, spec: FightSpec) -> Wants:
    duel = spec.config.duel
    worth = ruler_worth(duel.terms)
    return lambda house, spent: asks(
        house, policy, act=spec.act, boss=spec.boss, pays=worth - spent
    )


def take(view: View) -> int:
    """The card kept of those on offer: one that can be played now, then the rarest."""
    offer: Sequence[View] = view["you"]["house"]["offer"]

    def value(index: int) -> tuple[bool, int, bool]:
        card = offer[index]["card_id"]
        rank = _RANK[CATALOG.get(base_id(card)).rarity]
        return offer[index]["playable"], rank, is_upgraded(card)

    return max(range(len(offer)), key=value)


# ------------------------------------------------------------------ playing a fight
def player_bet(view: View) -> int:
    """The 21's bet of someone who watches the rival, who bets first: enough to get ahead, the
    least once well ahead, and near the end what covers the gap."""
    me = view["seats"][ME]
    others = [seat for seat in view["seats"] if seat["seat"] != ME]
    lead = me["chips"] - max(seat["chips"] for seat in others)
    his = max(seat["bet"] or 0 for seat in others)
    left = view["total_rounds"] - view["round"] + 1
    if left == 1:
        want = max(10, his - lead + 10)
    elif lead <= 0 and left <= 3:
        want = max(100, (his - lead) * 8 // 10)
    else:
        want = 50 if lead >= 250 else max(100, min(300, 250 - lead))
    limits = view["you"]["bet_limits"]
    return int(max(limits["min"], min(limits["max"], want) // 10 * 10))


def _bet_and_play(view: dict[str, Any], style: str | None, rng: Rng) -> dict[str, Any] | None:
    out = blackjack.decide(view, style)
    if out is not None and out["kind"] == "bet" and style is None:
        return {"kind": "bet", "amount": player_bet(view)}
    return out


_RULES: Mapping[str, Any] = {
    "blackjack": BlackjackRules(),
    "poker": PokerRules(),
    "chess": ChessRules(),
}
_THINKS: Mapping[str, Callable[..., dict[str, Any] | None]] = {
    "blackjack": _bet_and_play,
    "poker": poker.decide,
    "chess": chess.decide,
}
# How I play: a person who knows the games and is no expert. At chess, somebody who errs too: the
# numbers of the run were set for them, and who plays better has the Ascensões.
MINE: Mapping[str, str | None] = {"blackjack": None, "poker": "rock", "chess": "casual"}


def play_fight(
    spec: FightSpec, seed: bytes, wants: Wants, theirs: Theirs | None = None
) -> FightReport:
    """The whole match by the real rules, a bot in every seat. ``theirs`` thinks for the other
    seats, when it is not the engine's own bots that do."""
    rules, think = _RULES[spec.game], _THINKS[spec.game]
    state, spent = rules.setup(spec.config, seed), 0
    for n in range(LONGEST):
        outcome = rules.outcome(state)
        if outcome is not None:
            return report(spec, state, outcome)
        seat = rules.pending_seats(state)[0]
        view = rules.view(state, seat)
        out = None
        if seat == ME:
            out = _with_the_house(view, spec, wants, spent)
            if out is not None and out["kind"] == "ask_card" and out["pay"] == "debt":
                spent += view["you"]["house"]["price"]
        if out is None:
            style = MINE[spec.game] if seat == ME else spec.foes[seat - 1].style
            stream = f"bots:{n}"
            if seat == ME or theirs is None:
                out = think(view, style, Rng.from_seed(seed, stream))
            else:
                out = theirs(spec.game, view, style, seed, stream)
        assert out is not None, f"a bot had nothing to do: {view['you']['legal']}"
        state = rules.apply(state, rules.parse_action(seat, out)).state
    raise RuntimeError("a fight with no end")


def _with_the_house(view: View, spec: FightSpec, wants: Wants, spent: int) -> dict[str, Any] | None:
    legal, house = view["you"]["legal"], view["you"]["house"]
    if "take_card" in legal:
        return {"kind": "take_card", "index": take(view)}
    if "ask_card" in legal and wants(house, spent):
        pay = way_to_pay(house, act=spec.act, boss=spec.boss)
        return {"kind": "ask_card", "pay": pay}
    return None


# ------------------------------------------------------------------ playing a run
def play_run(rules: RunRules, run: RunState, seed: bytes, fight: Fight) -> RunState:
    """From where the run is to its end. ``fight`` says how each fight goes."""
    for _ in range(LONGEST):
        if run.phase is RunPhase.OVER:
            return run
        if run.phase is RunPhase.FIGHT:
            spec = fight_spec(run)
            told = fight(run, spec, fight_seed(seed, spec.act, spec.floor, spec.attempt))
            action = RunAction("fight_over", report=told)
        else:
            action = decide_run(rules.view(run))
        run = rules.apply(run, action).state
    raise RuntimeError("a run with no end")


def decide_run(view: View) -> RunAction:
    """What a sensible person does between fights: takes the deals, pays the debt when it is
    deep, rests when it owes, and walks where there is most to gain."""
    return _BETWEEN[view["phase"]](view, [RunAction(**action) for action in view["legal"]])


Legal = Sequence[RunAction]
CHEAPEST = 8000  # Fichas for a deal of the shelf
# what a choice of an event is worth beyond the money it shows
_BEYOND = {
    "common": 5000,
    "rare": 9000,
    "trade": 4000,
    "sign": 13_000,
    "wash": 5000,
    "buy": 6000,
    "bet": 5000,
}


def _of(legal: Legal, kind: str) -> list[RunAction]:
    return [action for action in legal if action.kind == kind]


def _rank(benefit: str) -> int:
    rarity = BENEFITS[benefit].rarity
    return -1 if rarity is None else _RANK[rarity]


def _deep(view: View) -> bool:
    return bool(view["debt"] * 2 > view["limit"])


def _bless(view: View, legal: Legal) -> RunAction:
    return legal[0]


def _walk(view: View, legal: Legal) -> RunAction:
    stops = {stop["id"]: stop for stop in view["map"]}
    debt = view["debt"] / 1000
    worth = {
        "fight": 0,
        "elite": -10 if _deep(view) else 3,
        "event": 4,
        "shop": 5 if view["fichas"] >= CHEAPEST else 1,
        "rest": min(debt, 10),
        "boss": 0,
    }
    best: dict[str, float] = {}

    def ahead(stop_id: str) -> float:
        if stop_id not in best:
            stop = stops[stop_id]
            best[stop_id] = worth[stop["kind"]] + max(map(ahead, stop["to"]), default=0)
        return best[stop_id]

    return max(_of(legal, "go"), key=lambda action: ahead(str(action.stop)))


def _again(view: View, legal: Legal) -> RunAction:
    return _of(legal, "again")[0]


def _negotiate(view: View, legal: Legal) -> RunAction:
    benefits = _of(legal, "benefit")
    if benefits:
        offers = view["paper"]["offers"]
        return max(benefits, key=lambda action: _rank(offers[action.index or 0]))
    for kind in ("sign", "price"):  # a price is taken on only where the paper cannot do without
        for action in _of(legal, kind):
            if action.deal is None or _worse(view, action.deal):
                return action
    return _of(legal, "decline")[0]


def _worse(view: View, uid: int) -> bool:
    """That deal of mine is of a lower rarity than the one on the desk."""
    mine = next(deal for deal in view["deals"] if deal["uid"] == uid)
    return _rank(mine["benefit"]) < _rank(view["paper"]["benefit"])


def _shop(view: View, legal: Legal) -> RunAction:
    if not _deep(view):
        room = view["slots"] is None or view["used"] < view["slots"]
        stock = view["paper"]["stock"]
        on_sale = _of(legal, "buy") if room else []
        if on_sale:
            return max(on_sale, key=lambda a: _rank(stock[a.index or 0]["benefit"]))
        if _of(legal, "strip"):
            return _of(legal, "strip")[0]
    return _pay_or_leave(view)


def _rest(view: View, legal: Legal) -> RunAction:
    soothe, styles = _of(legal, "soothe"), _of(legal, "style")
    if soothe and (view["debt"] >= 5000 or not styles):
        return soothe[0]
    return styles[0] if styles else _pay_or_leave(view)


def _pay_or_leave(view: View) -> RunAction:
    amount: int = view["pay_max"]
    return RunAction("pay", amount=amount) if amount else RunAction("leave")


def _event(view: View, legal: Legal) -> RunAction:
    choices = view["paper"]["choices"]

    def value(action: RunAction) -> int:
        choice = choices[action.index or 0]
        if choice["id"] == "lose":
            return -8000 if view["deals"] else 0
        debt: int = max(choice["debt"], -view["debt"])  # no more than what I owe comes off
        return int(choice["fichas"] - debt + _BEYOND.get(choice["id"], 0))

    # of two as good, the later: the way out is always the last
    return max(reversed(_of(legal, "choose")), key=value)


def _share(view: View, legal: Legal) -> RunAction:
    prices = sum(deal["price"] is not None for deal in view["deals"])
    return legal[1] if prices >= 3 and len(legal) > 1 else legal[0]


_BETWEEN: Mapping[str, Callable[[View, Legal], RunAction]] = {
    "blessing": _bless,
    "map": _walk,
    "lost_fight": _again,
    "deal": _negotiate,
    "shop": _shop,
    "rest": _rest,
    "event": _event,
    "share": _share,
}
