import pytest

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.draft import plan_turn, reveal
from app.engine.events.hand import award, discard_old, remove_at


def test_draft_turn_covers_exactly_the_middle_third() -> None:
    turns = {plan_turn(Rng.from_seed(bytes([i]) * 16, "draft"), 10) for i in range(200)}
    assert turns == {4, 5, 6}
    assert plan_turn(Rng.from_seed(b"a" * 16, "draft"), 20) in range(7, 14)


def test_reveal_picks_from_the_given_cards() -> None:
    assert reveal(Rng.from_seed(b"a" * 16, "draft"), ["only"]) == "only"
    with pytest.raises(ValueError):
        reveal(Rng.from_seed(b"a" * 16, "draft"), [])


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


def test_discard_refuses_a_negative_index() -> None:
    # A negative index would reach the newest card from the end ("d"), bypassing its protection.
    with pytest.raises(EngineError):
        discard_old(("a", "b", "c", "d"), -1)


def test_remove_at_refuses_a_negative_index() -> None:
    with pytest.raises(EngineError) as exc:
        remove_at(("a", "b"), -1)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_remove_at() -> None:
    assert remove_at(("a", "b"), 1) == ("b", ("a",))
    with pytest.raises(EngineError) as exc:
        remove_at(("a",), 3)
    assert exc.value.code == "CARD_NOT_PLAYABLE"
