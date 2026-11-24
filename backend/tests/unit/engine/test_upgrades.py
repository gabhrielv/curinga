"""Upgraded chaos cards (wave 1 spec §3): the base id with a "+", only ever played from a hand."""

from collections.abc import Mapping
from typing import Any

import pytest

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import (
    Catalog,
    CatalogError,
    ChaosCardDef,
    Rarity,
    Trigger,
    Upgrade,
    WhenPlayed,
    base_id,
    is_upgraded,
    upgraded,
)
from app.engine.events.play import card_choices, play_from_hand
from app.engine.events.scheduler import SchedulerState, announce_played, boundary

EMPTY = SchedulerState(pool=())


def card(card_id: str, upgrade: Upgrade | None = None, **kw: Any) -> ChaosCardDef:
    fields: dict[str, Any] = {
        "game": "t",
        "rarity": Rarity.COMMON,
        "trigger": Trigger("never"),
        "duration": 1,
        "when_played": WhenPlayed.SYMMETRIC,
        **kw,
    }
    return ChaosCardDef(id=card_id, upgrade=upgrade, **fields)


def rng(stream: str = "events") -> Rng:
    return Rng.from_seed(bytes(16), stream)


def play(
    hand: tuple[str, ...], catalog: Catalog, choice: int = 0
) -> tuple[SchedulerState, tuple[str, ...]]:
    scheduler, rest, _ = play_from_hand(
        hand,
        0,
        game="t",
        owner=0,
        scheduler=EMPTY,
        catalog=catalog,
        game_state=None,
        rng=rng(),
        secret_rng=rng("secret"),
        choice=choice,
    )
    return scheduler, rest


def test_upgraded_ids_round_trip() -> None:
    assert base_id("chess.lava+") == "chess.lava"
    assert base_id("chess.lava") == "chess.lava"
    assert is_upgraded("chess.lava+")
    assert not is_upgraded("chess.lava")
    assert upgraded("chess.lava") == "chess.lava+"


def test_the_catalog_knows_an_upgraded_card_only_when_it_has_an_upgrade() -> None:
    up = card("t.up", Upgrade(duration=2))
    plain = card("t.plain")
    catalog = Catalog([up, plain])
    assert catalog.has("t.up+")
    assert catalog.get("t.up+") is up
    assert not catalog.has("t.plain+")
    assert not catalog.has("t.missing+")
    with pytest.raises(CatalogError):
        catalog.get("t.plain+")
    # an upgrade is a version of its card, not a card of its own
    assert [c.id for c in catalog.all()] == ["t.plain", "t.up"]


def test_require_upgrades_rejects_a_card_without_one() -> None:
    with pytest.raises(CatalogError, match=r"t\.plain: every card needs an upgrade"):
        Catalog([card("t.up", Upgrade(duration=2)), card("t.plain")], require_upgrades=True)
    assert Catalog([card("t.up", Upgrade(duration=2))], require_upgrades=True).has("t.up+")


def test_a_card_id_never_carries_the_upgrade_mark() -> None:
    with pytest.raises(CatalogError, match=r"t\.up\+: a card id never ends in '\+'"):
        Catalog([card("t.up+")])


@pytest.mark.parametrize(
    ("upgrade", "message"),
    [
        (Upgrade(duration=-1), "upgrade duration must be >= 0"),
        (Upgrade(duration=0), "an upgrade keeps a card instant or lasting"),
        (Upgrade(choices=(19, 25)), "an upgrade with choices needs choose"),
        (Upgrade(choose=lambda c: {"target": c}), "an upgrade with choose needs choices"),
    ],
)
def test_an_upgrade_is_checked_like_a_card(upgrade: Upgrade, message: str) -> None:
    with pytest.raises(CatalogError, match=message):
        Catalog([card("t.up", upgrade)])


def test_a_played_upgraded_card_takes_the_upgrade() -> None:
    def base_params(_: Rng) -> Mapping[str, Any]:
        return {"n": 1}

    def upgraded_params(_: Rng) -> Mapping[str, Any]:
        return {"n": 2}

    def board(_: Rng, game: Any) -> Mapping[str, Any]:
        return {"squares": game["base"]}

    def board_up(_: Rng, game: Any) -> Mapping[str, Any]:
        return {"squares": game["up"]}

    c = card(
        "t.up",
        Upgrade(duration=2, resolve=upgraded_params, resolve_on=board_up),
        resolve=base_params,
        resolve_on=board,
    )
    game = {"base": 2, "up": 6}
    state, fact = announce_played(EMPTY, c, 0, rng(), game_state=game, upgraded=True)
    event = state.pending[0]
    assert (event.card_id, event.remaining, event.upgraded) == ("t.up", 2, True)
    assert event.params == {"n": 2, "squares": 6}
    assert fact.data["upgraded"] is True

    state, fact = announce_played(EMPTY, c, 0, rng(), game_state=game)
    event = state.pending[0]
    assert (event.remaining, event.upgraded, event.params) == (1, False, {"n": 1, "squares": 2})
    assert fact.data["upgraded"] is False


def test_an_upgrade_left_unsaid_keeps_the_base() -> None:
    def base_params(_: Rng) -> Mapping[str, Any]:
        return {"n": 1}

    c = card("t.up", Upgrade(), resolve=base_params, duration=3)
    state, _ = announce_played(EMPTY, c, 0, rng(), upgraded=True)
    event = state.pending[0]
    assert (event.remaining, event.upgraded, event.params) == (3, True, {"n": 1})


def test_a_choice_sets_the_params() -> None:
    def target(_: Rng) -> Mapping[str, Any]:
        return {"target": 21}

    pick = card(
        "t.pick",
        Upgrade(choices=(19, 25), choose=lambda c: {"target": c}),
        resolve=target,
    )
    catalog = Catalog([pick, card("t.plain", Upgrade(duration=2))])
    assert card_choices(catalog, "t.pick+") == (19, 25)
    assert card_choices(catalog, "t.pick") == ()
    assert card_choices(catalog, "t.plain+") == ()

    scheduler, rest = play(("t.pick+",), catalog, choice=25)
    assert rest == ()
    assert scheduler.pending[0].params == {"target": 25}
    assert scheduler.pending[0].upgraded is True

    for hand, choice in ((("t.pick+",), 20), (("t.pick+",), 0), (("t.pick",), 19)):
        with pytest.raises(EngineError) as err:
            play(hand, catalog, choice=choice)
        assert err.value.code == "ILLEGAL_ACTION"
    with pytest.raises(EngineError) as err:
        play(("t.plain+",), catalog, choice=2)
    assert err.value.code == "ILLEGAL_ACTION"


def test_an_upgraded_copy_conflicts_with_the_base_card() -> None:
    c = card("t.up", Upgrade(duration=2))
    catalog = Catalog([c])
    scheduler, _ = play(("t.up",), catalog)
    with pytest.raises(EngineError) as err:
        play_from_hand(
            ("t.up+",),
            0,
            game="t",
            owner=1,
            scheduler=scheduler,
            catalog=catalog,
            game_state=None,
            rng=rng(),
            secret_rng=rng("secret"),
        )
    assert err.value.code == "CARD_NOT_PLAYABLE"


def test_a_played_upgrade_lasts_its_own_duration() -> None:
    catalog = Catalog([card("t.up", Upgrade(duration=2))])
    scheduler, _ = play(("t.up+",), catalog)
    active = boundary(scheduler, (), catalog, rng(), draw=False).state
    assert [(e.card_id, e.remaining) for e in active.active] == [("t.up", 2)]
    once = boundary(active, (), catalog, rng(), draw=False).state
    assert [(e.card_id, e.remaining) for e in once.active] == [("t.up", 1)]
    assert boundary(once, (), catalog, rng(), draw=False).state.active == ()


def test_a_drawn_card_is_never_upgraded() -> None:
    cards = [
        card(f"t.r{i}", Upgrade(duration=2), trigger=Trigger("random"), rarity=rarity)
        for i, rarity in enumerate((Rarity.COMMON, Rarity.RARE, Rarity.LEGENDARY))
    ]
    catalog = Catalog(cards)
    state = SchedulerState(pool=tuple(c.id for c in cards))
    events = rng()
    seen = 0
    for _ in range(200):
        result = boundary(state, (), catalog, events)
        seen += len(result.activated)
        assert all(not e.upgraded for e in (*result.activated, *result.state.pending))
        state = result.state
    assert seen > 0


def test_the_wave_catalog_holds_every_card_rooms_play() -> None:
    """The wave's cards stay out of ``CATALOG`` until each game's table can draw them; the wave
    catalog, which the tests play, holds today's cards too."""
    from app.engine.catalog import CATALOG, WAVE1_CATALOG

    assert {c.id for c in CATALOG.all()} <= {c.id for c in WAVE1_CATALOG.all()}
    assert not any(is_upgraded(c.id) for c in WAVE1_CATALOG.all())
