"""A room's options read without pydantic (``app/services/options.py``) are the ones the API's
models accept: the two lists of what a room may choose never part."""

from __future__ import annotations

import itertools
from collections.abc import Iterator
from typing import Any, get_args

import pytest
from pydantic import TypeAdapter, ValidationError

from app.core.app_error import AppError
from app.engine.blackjack.events import BLACKJACK_CARDS
from app.services.options import parse_options
from app.services.room_config import (
    AnyRoomConfig,
    BlackjackRoomConfig,
    ChessRoomConfig,
    PokerRoomConfig,
    RoomConfig,
)

api: TypeAdapter[AnyRoomConfig] = TypeAdapter(RoomConfig)
MODELS: dict[str, type[AnyRoomConfig]] = {
    "blackjack": BlackjackRoomConfig,
    "poker": PokerRoomConfig,
    "chess": ChessRoomConfig,
}
CARDS = tuple(card.id for card in BLACKJACK_CARDS)[:3]


def values(model: type[AnyRoomConfig], name: str) -> tuple[Any, ...]:
    """Every value a model's field takes."""
    if name == "seats" and model is not ChessRoomConfig:
        return tuple(range(2, 7))
    if name == "fill_with_bots":
        return (True, False)
    return get_args(model.model_fields[name].annotation)


def every_config() -> Iterator[dict[str, Any]]:
    for game, model in MODELS.items():
        names = [n for n in model.model_fields if n not in ("game", "chosen_events")]
        for chosen in itertools.product(*(values(model, n) for n in names)):
            data = {"game": game, **dict(zip(names, chosen, strict=True))}
            if data["events_mode"] == "chosen":
                data["chosen_events"] = list(CARDS)
            yield data


def test_every_room_is_read_as_the_api_reads_it() -> None:
    seen = 0
    for data in every_config():
        options, model = parse_options(data), api.validate_python(data)
        assert options.model_dump(mode="json") == model.model_dump(mode="json"), data
        for name in type(model).model_fields:
            assert getattr(options, name) == getattr(model, name), (name, data)
        assert parse_options(options.model_dump(mode="json")) == options
        seen += 1
    assert seen > 300


@pytest.mark.parametrize("game", MODELS)
def test_what_is_left_out_has_the_api_s_default(game: str) -> None:
    dump = parse_options({"game": game}).model_dump(mode="json")
    assert dump == MODELS[game]().model_dump(mode="json")
    assert list(dump) == list(MODELS[game]().model_dump(mode="json"))  # and in the same order


@pytest.mark.parametrize("mode", ["chosen", "draft"])
def test_a_poker_room_stored_before_rules_6_opens_with_its_chaos_on(mode: str) -> None:
    old = {"game": "poker", "seats": 3, "events_mode": mode, "chosen_events": ["poker.x"]}
    now = PokerRoomConfig(seats=3, events_mode="random")
    assert parse_options(old).model_dump(mode="json") == now.model_dump(mode="json")


@pytest.mark.parametrize(
    "data",
    [
        None,
        [],
        {},
        {"game": "go"},
        {"game": ["poker"]},
        {"game": "poker", "surprise": 1},
        {"game": "blackjack", "seats": 1},
        {"game": "blackjack", "seats": 7},
        {"game": "blackjack", "seats": None},
        {"game": "blackjack", "total_rounds": 11},
        {"game": "blackjack", "total_rounds": [10]},
        {"game": "blackjack", "events_mode": "wild"},
        {"game": "blackjack", "events_mode": "chosen"},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": []},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["nope"]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": [1]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": CARDS[0]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": [CARDS[0] + "+"]},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": [CARDS[0]] * 21},
        {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["poker.joker"]},
        {"game": "blackjack", "events_mode": "random", "chosen_events": [CARDS[0]]},
        {"game": "blackjack", "fill_with_bots": None},
        {"game": "poker", "events_mode": "random", "chosen_events": ["poker.joker"]},
        {"game": "poker", "starting_chips": 1500},
        {"game": "poker", "hand_limit": 40},
        {"game": "poker", "blind_speed": "warp"},
        {"game": "chess", "seats": 3},
        {"game": "chess", "events_mode": "draft"},
        {"game": "chess", "clock": "1+0"},
        {"game": "chess", "ai_level": "god"},
    ],
)
def test_what_the_api_refuses_is_refused(data: Any) -> None:
    with pytest.raises(ValidationError):
        api.validate_python(data)
    with pytest.raises(AppError) as refused:
        parse_options(data)
    assert (refused.value.code, refused.value.status) == ("VALIDATION_ERROR", 422)
