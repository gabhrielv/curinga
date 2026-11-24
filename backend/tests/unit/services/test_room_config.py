import pytest
from pydantic import ValidationError

from app.services.room_config import BlackjackRoomConfig


def test_chosen_events_refuse_an_upgraded_card() -> None:
    """An upgraded card exists only in a run's hand (wave 1 spec §3), so a room never draws one,
    even when the catalog knows its id."""
    with pytest.raises(ValidationError, match=r"upgraded cards are only for the run"):
        BlackjackRoomConfig(events_mode="chosen", chosen_events=("blackjack.moving_target+",))


def test_chosen_events_still_take_the_base_card() -> None:
    config = BlackjackRoomConfig(events_mode="chosen", chosen_events=("blackjack.moving_target",))
    assert config.chosen_events == ("blackjack.moving_target",)
