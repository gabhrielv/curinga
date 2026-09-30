import pytest

from app.engine.core.context import RuleContext
from app.engine.core.types import Fact
from app.engine.events.catalog import (
    ActiveEvent,
    Catalog,
    CatalogError,
    ChaosCardDef,
    Rarity,
    Trigger,
    WhenPlayed,
)


def card(card_id: str, **kw: object) -> ChaosCardDef:
    base: dict[str, object] = {
        "id": card_id,
        "game": "test",
        "rarity": Rarity.COMMON,
        "trigger": Trigger("every_n_turns", n=2),
        "duration": 1,
        "when_played": WhenPlayed.SYMMETRIC,
    }
    base.update(kw)
    return ChaosCardDef(**base)  # type: ignore[arg-type]


def test_trigger_kinds() -> None:
    assert Trigger("every_n_turns", n=3).fires(6, [])
    assert not Trigger("every_n_turns", n=3).fires(4, [])
    assert Trigger("on_fact", fact="player_busted").fires(1, [Fact("player_busted")])
    assert not Trigger("never").fires(3, [Fact("x")])


def test_catalog_rejects_duplicates_and_asymmetric_incompatibility() -> None:
    with pytest.raises(CatalogError):
        Catalog([card("a"), card("a")])
    with pytest.raises(CatalogError):
        Catalog([card("a", incompatible_with=frozenset({"b"})), card("b")])
    with pytest.raises(CatalogError):
        Catalog([card("a", incompatible_with=frozenset({"zzz"}))])
    ok = Catalog(
        [
            card("a", incompatible_with=frozenset({"b"})),
            card("b", incompatible_with=frozenset({"a"})),
        ]
    )
    assert [c.id for c in ok.for_game("test")] == ["a", "b"]


def test_rule_context_applies_hooks_in_activation_order() -> None:
    catalog = Catalog(
        [
            card("plus", hooks={"x": lambda v, e, i: v + e.params["n"]}),
            card("times", hooks={"x": lambda v, e, i: v * 10}),
        ]
    )
    active = (ActiveEvent("plus", {"n": 2}, None, 1), ActiveEvent("times", {}, None, 1))
    ctx = RuleContext(active, catalog)
    assert ctx.transform("x", 1) == 30
    assert ctx.transform("untouched", 7) == 7
    assert ctx.is_active("plus") and not ctx.is_active("nope")


def test_metadata_is_public_and_json_friendly() -> None:
    meta = card("a").metadata()
    assert meta["id"] == "a" and meta["i18n_key"] == "events.a"
    assert "hooks" not in meta


def test_catalog_rejects_unknown_trigger_kind() -> None:
    with pytest.raises(CatalogError, match="trigger kind"):
        Catalog([card("a", trigger=Trigger("sometimes"))])  # type: ignore[arg-type]


def test_catalog_rejects_self_incompatibility() -> None:
    with pytest.raises(CatalogError, match="itself"):
        Catalog([card("a", incompatible_with=frozenset({"a"}))])
