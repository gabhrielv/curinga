"""The journey of a run: three acts of eight floors and a boss, in debt to a creditor (F4 spec
§3, §6). A pure state machine like the games': the fights themselves are matches of their own, and
the run only hears how each one ended (``fight_over``, which no client may send)."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import asdict, replace
from typing import Any

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Transition, View
from app.engine.events.catalog import Rarity
from app.engine.run import negotiation, view
from app.engine.run.bosses import BOSSES
from app.engine.run.creditors import CREDITORS
from app.engine.run.deals import draw_benefits
from app.engine.run.events import EVENTS
from app.engine.run.map import MapRules, make_map
from app.engine.run.settlement import settle
from app.engine.run.signed import (
    asks_something,
    creditor_of,
    gain,
    here,
    owe,
    payments,
    shelf_cost,
    shop_terms,
    shortcuts,
    signed,
    soothes,
    spent,
    stops_by_id,
    strip_cost,
    stripped,
    style_cost,
    styles_sold,
    total,
    ways_on,
)
from app.engine.run.state import FIGHTS, FightReport, RunAction, RunPhase, RunState

STREAMS = ("map", "rewards", "shop", "events", "deals", "fights", "infinite")
ACTS = 3
BLESSING_FICHAS, BLESSING_LIMIT = 10_000, 5000

_FIELDS: Mapping[str, type] = {"index": int, "stop": str, "deal": int, "style": str, "amount": int}


class RunRules:
    def start(self, creditor: str, ascension: int, infinite: int, seed: bytes) -> RunState:
        if creditor not in CREDITORS:
            raise ValueError(f"no such creditor: {creditor}")
        streams = {name: Rng.from_seed(seed, name).snapshot() for name in STREAMS}
        rng = Rng.from_state(streams["fights"])
        bosses = []
        for act in range(1, ACTS + 1):
            those = [boss.id for boss in BOSSES.values() if boss.act == act]
            bosses.append(those[rng.randbelow(len(those))])
        streams["fights"] = rng.snapshot()
        run = RunState(
            creditor=creditor,
            ascension=ascension,
            infinite=infinite,
            bosses=tuple(bosses),
            streams=streams,
        )
        return _new_map(run)

    # ------------------------------------------------------------------ actions
    def parse_action(self, data: Mapping[str, Any]) -> RunAction:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _DO:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        fields: dict[str, Any] = {}
        for name, wanted in _FIELDS.items():
            value = data.get(name)
            if value is None:
                continue
            if type(value) is not wanted:
                raise EngineError("ILLEGAL_ACTION", f"{name} must be {wanted.__name__}")
            fields[name] = value
        return RunAction(kind, **fields)

    def legal_actions(self, run: RunState) -> tuple[RunAction, ...]:
        """Every decision open now, each one whole. Empty in a fight, whose decisions are its own
        match's, and once the run is over."""
        open_now = _LEGAL.get(run.phase)
        if open_now is None:
            return ()
        breaks = [] if run.phase is RunPhase.LOST_FIGHT else negotiation.breakable(run)
        return (*open_now(run), *breaks)

    def apply(self, run: RunState, action: RunAction) -> Transition[RunState]:
        if action.kind == "fight_over":
            if run.phase is not RunPhase.FIGHT or action.report is None:
                raise EngineError("ILLEGAL_ACTION", "no fight is ending")
            return _fight_over(run, action.report)
        if action not in self.legal_actions(run):
            raise EngineError("ILLEGAL_ACTION", f"{action.kind} is not possible now")
        return _DO[action.kind](run, action)

    def view(self, run: RunState) -> View:
        return view.render(run, self.legal_actions(run))


# ------------------------------------------------------------------ the map and the acts
def _new_map(run: RunState) -> RunState:
    rng = Rng.from_state(run.streams["map"])
    stops = make_map(rng, MapRules(), EVENTS)
    return replace(run, stops=stops, streams={**run.streams, "map": rng.snapshot()})


def _next_act(run: RunState) -> RunState:
    run = replace(
        run,
        act=run.act + 1,
        path=(),
        paper={},
        phase=RunPhase.MAP,
        defeats_in_act=0,
        shortcuts_used=0,
    )
    return gain(_new_map(run), *(term.began_act for _, term in signed(run)))


def _go(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.stop is not None
    stop = stops_by_id(run)[action.stop]
    before = run
    run = replace(
        run,
        shortcuts_used=run.shortcuts_used + (stop.id not in ways_on(run)),
        path=(*run.path, stop.id),
        settled={},
        attempt=0,
        asked=0,
        steps=0,
    )
    run = gain(run, *(term.entered(run, stop) for _, term in signed(run)))
    if stop.kind in FIGHTS:
        run = replace(run, phase=RunPhase.FIGHT, paper={})
    elif stop.kind == "shop":
        run = _open_shop(run)
    elif stop.kind == "rest":
        run = replace(run, phase=RunPhase.REST, paper={"used": False})
    else:
        run = replace(run, phase=RunPhase.EVENT, paper={"event": stop.event})
    data = {
        "stop": stop.id,
        "kind": stop.kind,
        "debt": run.debt - before.debt,
        "fichas": run.fichas - before.fichas,
    }
    return Transition(run, (Fact("stop_entered", data),))


def _back_to_the_map(run: RunState) -> RunState:
    return replace(run, phase=RunPhase.MAP, paper={})


def _leave(run: RunState, action: RunAction) -> Transition[RunState]:
    if run.phase is RunPhase.SHOP:
        run = spent(run, "shop")
    return Transition(_back_to_the_map(run))


# ------------------------------------------------------------------ the blessing
def _bless(run: RunState, action: RunAction) -> Transition[RunState]:
    run = _back_to_the_map(run)
    if action.index == 0:
        run = negotiation.negotiate(run, rarities=(Rarity.COMMON,), free=True) or run
    elif action.index == 1:
        run = replace(run, fichas=run.fichas + BLESSING_FICHAS)
    else:
        run = replace(run, limit_bonus=run.limit_bonus + BLESSING_LIMIT)
    return Transition(run)


# ------------------------------------------------------------------ fights
def _fight_over(run: RunState, told: FightReport) -> Transition[RunState]:
    stop = here(run)
    assert stop is not None
    lost = told.result == "lose" and stop.kind != "boss"
    if lost and run.replays_used < total(run, "replays"):
        return Transition(replace(run, phase=RunPhase.LOST_FIGHT, paper={"report": asdict(told)}))
    return _settled(run, told)


def _settled(run: RunState, told: FightReport) -> Transition[RunState]:
    stop = here(run)
    assert stop is not None
    run = settle(replace(run, paper={}), stop, told)
    facts = [Fact("fight_settled", {"kind": stop.kind, "act": run.act, **run.settled})]
    if run.phase is RunPhase.OVER:
        facts.append(Fact("run_over", {"won": run.won, "act": run.act, "debt": run.debt}))
    elif stop.kind == "elite" and told.result == "win":
        run = negotiation.negotiate(run) or run
    return Transition(run, tuple(facts))


def _accept(run: RunState, action: RunAction) -> Transition[RunState]:
    return _settled(run, FightReport(**run.paper["report"]))


def _again(run: RunState, action: RunAction) -> Transition[RunState]:
    """As if it had not happened: nothing of the lost fight ever reached the run."""
    return Transition(
        replace(
            run,
            phase=RunPhase.FIGHT,
            paper={},
            attempt=run.attempt + 1,
            replays_used=run.replays_used + 1,
        )
    )


def _share(run: RunState, action: RunAction) -> Transition[RunState]:
    if action.index == 0:
        run = replace(run, fichas=run.fichas + view.SHARE_FICHAS)
        better = (Rarity.RARE, Rarity.LEGENDARY)
        return Transition(negotiation.negotiate(run, back="act", rarities=better) or _next_act(run))
    return Transition(_next_act(replace(run, deals=tuple(stripped(d) for d in run.deals))))


# ------------------------------------------------------------------ deals
def _benefit(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.index is not None
    return Transition(negotiation.choose_benefit(run, action.index))


def _price(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.index is not None
    return Transition(negotiation.choose_price(run, action.index))


def _sign(run: RunState, action: RunAction) -> Transition[RunState]:
    run, fact = negotiation.sign(run, action.deal)
    return Transition(_put_away(run, signed_it=True), (fact,))


def _decline(run: RunState, action: RunAction) -> Transition[RunState]:
    return Transition(_put_away(run, signed_it=False))


def _put_away(run: RunState, *, signed_it: bool) -> RunState:
    """The contract leaves the desk, and what was under it goes on."""
    paper = run.paper
    if paper["back"] == "act":
        return _next_act(run)
    if paper["back"] == "map":
        return _back_to_the_map(run)
    shop = paper["shop"]
    if signed_it:
        stock = [
            {**entry, "sold": entry["sold"] or n == paper["item"]}
            for n, entry in enumerate(shop["stock"])
        ]
        shop = {**shop, "stock": stock}
    return replace(run, phase=RunPhase.SHOP, paper=shop)


def _break(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.deal is not None
    after = negotiation.broken(run, action.deal)
    data = {"deal": action.deal, "debt": after.debt - run.debt, "fichas": after.fichas - run.fichas}
    return Transition(after, (Fact("deal_broken", data),))


# ------------------------------------------------------------------ the shop
def _open_shop(run: RunState) -> RunState:
    rng = Rng.from_state(run.streams["shop"])
    owned = {deal.benefit for deal in run.deals}
    shelf = draw_benefits(rng, shop_terms(run).offers, owned, creditor_of(run).slots)
    stock = [{"benefit": benefit, "prices": None, "sold": False} for benefit in shelf]
    return replace(
        run,
        phase=RunPhase.SHOP,
        paper={"stock": stock, "stripped": False},
        streams={**run.streams, "shop": rng.snapshot()},
    )


def _buy(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.index is not None
    return Transition(negotiation.buy(run, action.index))


def _strip(run: RunState, action: RunAction) -> Transition[RunState]:
    run = replace(
        run,
        fichas=run.fichas - strip_cost(run),
        deals=tuple(stripped(d) if d.uid == action.deal else d for d in run.deals),
        paper={**run.paper, "stripped": True},
    )
    return Transition(run, (Fact("price_stripped", {"deal": action.deal}),))


def _pay(run: RunState, action: RunAction) -> Transition[RunState]:
    assert action.amount is not None
    paid = min(action.amount, run.debt)  # one for one: never a chip more than is owed
    return Transition(
        replace(run, debt=run.debt - paid, fichas=run.fichas - paid),
        (Fact("debt_paid", {"amount": paid}),),
    )


# ------------------------------------------------------------------ the rest
def _soothe(run: RunState, action: RunAction) -> Transition[RunState]:
    after = owe(run, -soothes(run))
    after = replace(after, paper={**run.paper, "used": True})
    return Transition(after, (Fact("rested", {"amount": run.debt - after.debt}),))


def _style(run: RunState, action: RunAction) -> Transition[RunState]:
    style = action.style
    assert style is not None
    run = replace(
        run,
        fichas=run.fichas - style_cost(run, style),
        deals=tuple(
            replace(d, style=style, bought=True) if d.uid == action.deal else d for d in run.deals
        ),
        styles_bought=(*run.styles_bought, style),
        paper={**run.paper, "used": True},
    )
    return Transition(run, (Fact("style_bought", {"deal": action.deal, "style": style}),))


# ------------------------------------------------------------------ what is legal in each phase
Actions = list[RunAction]


def _on_the_map(run: RunState) -> Actions:
    return [RunAction("go", stop=stop) for stop in (*ways_on(run), *shortcuts(run))]


def _in_the_shop(run: RunState) -> Actions:
    paper = run.paper
    buys = [
        RunAction("buy", index=n)
        for n, entry in enumerate(paper["stock"])
        if not entry["sold"] and run.fichas >= shelf_cost(run, entry["benefit"])
    ]
    can_strip = not paper["stripped"] and run.fichas >= strip_cost(run)
    strips = [RunAction("strip", deal=d.uid) for d in run.deals if can_strip and asks_something(d)]
    return [*buys, *strips, *_paying(run), RunAction("leave")]


def _paying(run: RunState) -> Actions:
    return [RunAction("pay", amount=amount) for amount in payments(run)]


def _at_rest(run: RunState) -> Actions:
    once: Actions = []
    if not run.paper["used"]:
        if run.debt:
            once.append(RunAction("soothe"))
        for style in styles_sold(run):
            if run.fichas >= style_cost(run, style):
                bare = [deal for deal in run.deals if deal.style is None]
                once += [RunAction("style", deal=deal.uid, style=style) for deal in bare]
    return [*once, *_paying(run), RunAction("leave")]


def _at_the_share(run: RunState) -> Actions:
    ways = [RunAction("share", index=0)]
    if any(asks_something(deal) for deal in run.deals):
        ways.append(RunAction("share", index=1))
    return ways


_LEGAL: Mapping[RunPhase, Callable[[RunState], Actions]] = {
    RunPhase.BLESSING: lambda run: [RunAction("bless", index=n) for n in range(3)],
    RunPhase.MAP: _on_the_map,
    RunPhase.LOST_FIGHT: lambda run: [RunAction("accept"), RunAction("again")],
    RunPhase.DEAL: negotiation.legal,
    RunPhase.SHOP: _in_the_shop,
    RunPhase.REST: _at_rest,
    RunPhase.EVENT: lambda run: [RunAction("leave")],
    RunPhase.SHARE: _at_the_share,
}
_DO: Mapping[str, Callable[[RunState, RunAction], Transition[RunState]]] = {
    "bless": _bless,
    "go": _go,
    "leave": _leave,
    "accept": _accept,
    "again": _again,
    "share": _share,
    "benefit": _benefit,
    "price": _price,
    "sign": _sign,
    "decline": _decline,
    "break": _break,
    "buy": _buy,
    "strip": _strip,
    "pay": _pay,
    "soothe": _soothe,
    "style": _style,
}
