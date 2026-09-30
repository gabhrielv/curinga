import pytest

from app.engine.core.rng import Pcg32
from app.engine.core.types import EngineError
from app.engine.events.draft import plan_turn, reveal
from app.engine.events.hand import award, discard_old, remove_at


def test_draft_turn_is_in_the_middle_third() -> None:
    for i in range(200):
        turn = plan_turn(Pcg32.from_seed(bytes([i]) * 16, "draft"), 10)
        assert 4 <= turn <= 6
    assert plan_turn(Pcg32.from_seed(b"a" * 16, "draft"), 20) in range(7, 14)


def test_reveal_picks_from_the_given_cards() -> None:
    assert reveal(Pcg32.from_seed(b"a" * 16, "draft"), ["only"]) == "only"
    with pytest.raises(ValueError):
        reveal(Pcg32.from_seed(b"a" * 16, "draft"), [])


def test_fourth_card_always_enters_and_an_old_one_goes() -> None:
    hand, must = award(("a", "b"), "c")
    assert hand == ("a", "b", "c") and not must
    hand, must = award(hand, "d")
    assert hand == ("a", "b", "c", "d") and must
    with pytest.raises(EngineError):
        discard_old(hand, 3)  # the newest card is protected
    assert discard_old(hand, 1) == ("a", "c", "d")
    with pytest.raises(EngineError):
        discard_old(("a", "b", "c"), 0)  # nothing pending


def test_remove_at() -> None:
    assert remove_at(("a", "b"), 1) == ("b", ("a",))
    with pytest.raises(EngineError) as exc:
        remove_at(("a",), 3)
    assert exc.value.code == "CARD_NOT_PLAYABLE"
