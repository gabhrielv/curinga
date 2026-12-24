import pytest

from app.engine.core.context import RuleContext
from app.engine.events.catalog import (
    ActiveEvent,
    Catalog,
    CatalogError,
    ChaosCardDef,
    Rarity,
    WhenPlayed,
)


def card(card_id: str, **kw: object) -> ChaosCardDef:
    base: dict[str, object] = {
        "id": card_id,
        "game": "test",
        "rarity": Rarity.COMMON,
        "duration": 1,
        "when_played": WhenPlayed.SYMMETRIC,
    }
    base.update(kw)
    return ChaosCardDef(**base)  # type: ignore[arg-type]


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
    assert "hooks" not in meta and meta["drawn"] is False


def test_a_chess_card_is_listed_with_its_own_rarity_and_turns() -> None:
    from app.engine.catalog import CATALOG
    from app.engine.chess.cards import CHESS_DECK

    for mine in CHESS_DECK:
        listed = CATALOG.get(mine.id)
        assert (listed.rarity, listed.duration) == (mine.rarity, mine.turns)
        better = mine.turns if mine.turns_up is None else mine.turns_up
        assert listed.duration_for(upgraded=True) == better
        # the table draws the board cards only
        assert listed.drawn is mine.board


def test_the_21_and_the_poker_never_draw_a_card() -> None:
    """Their cards are dealt into hands and played on a turn (rules versions 9 and 10)."""
    from app.engine.catalog import CATALOG

    assert not any(c.drawn for game in ("blackjack", "poker") for c in CATALOG.for_game(game))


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


def test_the_catalog_has_wave_1_ten_cards_per_game_and_every_card_an_upgrade() -> None:
    """Wave 1 spec §3-§6: ten cards per game, 5 common, 4 rare and 1 legendary. Later cards join
    them, and every one has its upgrade (the catalog refuses a card without one)."""
    from collections import Counter
    from dataclasses import replace

    from app.engine.catalog import CATALOG
    from app.engine.events.catalog import Catalog, CatalogError, ChaosCardDef

    for game, ids in WAVE1_IDS.items():
        cards = CATALOG.for_game(game)
        wave1 = [c for c in cards if c.id.removeprefix(f"{game}.") in ids]
        assert len(wave1) == len(ids) == 10
        assert Counter(c.rarity.value for c in wave1) == {"common": 5, "rare": 4, "legendary": 1}
        assert all(c.upgrade is not None for c in cards)
    bare = replace(CATALOG.get("poker.step_up"), upgrade=None)
    others: list[ChaosCardDef] = [c for c in CATALOG.all() if c.id != "poker.step_up"]
    with pytest.raises(CatalogError, match="every card needs an upgrade"):
        Catalog([*others, bare], require_upgrades=True)
