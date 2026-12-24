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


def test_a_chess_card_is_listed_with_its_own_rarity_and_turns() -> None:
    from app.engine.catalog import CATALOG
    from app.engine.chess.cards import CHESS_DECK

    for mine in CHESS_DECK:
        listed = CATALOG.get(mine.id)
        assert (listed.rarity, listed.duration) == (mine.rarity, mine.turns)
        better = mine.turns if mine.turns_up is None else mine.turns_up
        assert listed.duration_for(upgraded=True) == better
        # the table draws the board cards only
        assert (listed.trigger.kind == "random") is mine.board


def test_catalog_rejects_unknown_trigger_kind() -> None:
    with pytest.raises(CatalogError, match="trigger kind"):
        Catalog([card("a", trigger=Trigger("sometimes"))])  # type: ignore[arg-type]


def test_catalog_rejects_self_incompatibility() -> None:
    with pytest.raises(CatalogError, match="itself"):
        Catalog([card("a", incompatible_with=frozenset({"a"}))])


WAVE1_IDS = {
    "blackjack": {
        "moving_target", "cursed_card", "drunk_dealer", "bust_insurance", "gala_round",
        "white_flag", "free_split", "face_up", "five_card_rule", "joker",
    },
    "poker": {
        "wild_card", "inverted_hand", "spy_card", "three_cards", "swap",
        "burn", "gag", "xray", "safety_net", "step_up",
    },
    "chess": {
        "lava", "ice", "wall", "coronation", "role_swap",
        "shield", "haste", "mutation", "metamorphosis", "fog",
    },
}  # fmt: skip


def test_the_catalog_has_ten_cards_per_game_each_with_an_upgrade() -> None:
    """Wave 1 spec §3-§6: ten cards per game, 5 common, 4 rare and 1 legendary, every one with its
    upgrade (the catalog refuses a card without one)."""
    from collections import Counter
    from dataclasses import replace

    from app.engine.catalog import CATALOG
    from app.engine.events.catalog import Catalog, CatalogError, ChaosCardDef

    for game, ids in WAVE1_IDS.items():
        cards = CATALOG.for_game(game)
        assert {c.id.removeprefix(f"{game}.") for c in cards} == ids
        assert Counter(c.rarity.value for c in cards) == {"common": 5, "rare": 4, "legendary": 1}
        assert all(c.upgrade is not None for c in cards)
    bare = replace(CATALOG.get("poker.step_up"), upgrade=None)
    others: list[ChaosCardDef] = [c for c in CATALOG.all() if c.id != "poker.step_up"]
    with pytest.raises(CatalogError, match="every card needs an upgrade"):
        Catalog([*others, bare], require_upgrades=True)
