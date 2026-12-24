"""Upgraded chaos cards (wave 1 spec §3): the base id with a "+", only ever played from a hand."""

from typing import Any

import pytest

from app.engine.events.catalog import (
    Catalog,
    CatalogError,
    ChaosCardDef,
    Rarity,
    Upgrade,
    WhenPlayed,
    base_id,
    is_upgraded,
    upgraded,
)


def card(card_id: str, upgrade: Upgrade | None = None, **kw: Any) -> ChaosCardDef:
    fields: dict[str, Any] = {
        "game": "t",
        "rarity": Rarity.COMMON,
        "duration": 1,
        "when_played": WhenPlayed.SYMMETRIC,
        **kw,
    }
    return ChaosCardDef(id=card_id, upgrade=upgrade, **fields)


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


def test_an_upgrade_is_checked_like_a_card() -> None:
    with pytest.raises(CatalogError, match="upgrade duration must be >= 0"):
        Catalog([card("t.up", Upgrade(duration=-1))])


def test_an_upgrade_lasts_its_own_duration_or_the_cards() -> None:
    longer, same = card("t.up", Upgrade(duration=2)), card("t.same", Upgrade(), duration=3)
    assert (longer.duration_for(upgraded=False), longer.duration_for(upgraded=True)) == (1, 2)
    assert (same.duration_for(upgraded=False), same.duration_for(upgraded=True)) == (3, 3)


def test_the_catalog_lists_base_cards_only() -> None:
    from app.engine.catalog import CATALOG

    assert not any(is_upgraded(c.id) for c in CATALOG.all())
    assert all(CATALOG.has(upgraded(c.id)) for c in CATALOG.all())
