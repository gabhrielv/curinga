"""What the page may say, checked without pydantic: the messages of ``app/ws/protocol.py`` and the
bodies of ``app/api``. Anything else raises ``VALIDATION_ERROR``."""

from __future__ import annotations

import json
import uuid
from collections.abc import Callable, Mapping
from typing import Any

from app.core.app_error import AppError
from app.engine.run.creditors import CREDITORS
from app.services.options import parse_options

MAX_MESSAGE_BYTES = 4096
MISSING = object()


def refuse() -> AppError:
    return AppError("VALIDATION_ERROR", 422)


def _need(right: bool) -> None:
    if not right:
        raise refuse()


def parse_json(text: str | None) -> Any:
    try:
        return json.loads(text or "")
    except (ValueError, RecursionError) as exc:
        raise refuse() from exc


def _whole(low: int, high: int | None = None) -> Callable[[Any], int]:
    def read(value: Any) -> int:
        _need(type(value) is int and value >= low and (high is None or value <= high))
        return int(value)

    return read


def _one_of(*choices: str) -> Callable[[Any], str]:
    def read(value: Any) -> str:
        _need(isinstance(value, str) and value in choices)
        return str(value)

    return read


def _action(value: Any) -> dict[str, Any]:
    _need(isinstance(value, dict) and len(value) <= 4)
    return dict(value)


def _match_id(value: Any) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError, TypeError) as exc:
        raise refuse() from exc


def _token(value: Any) -> str:
    _need(isinstance(value, str) and 10 <= len(value) <= 64)
    return str(value)


def _volume(value: Any) -> float | None:
    if value is None:
        return None
    _need(type(value) in (int, float) and 0 <= value <= 1)
    return float(value)


def _switch(value: Any) -> bool | None:
    _need(value is None or isinstance(value, bool))
    return None if value is None else bool(value)


Shape = Mapping[str, Callable[[Any], Any]]


def _read(data: Any, shape: Shape, optional: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Every field of the shape and no other; the optional ones have a default."""
    _need(isinstance(data, dict) and data.keys() <= shape.keys())
    read = {}
    for name, kind in shape.items():
        value = data.get(name, MISSING)
        if value is MISSING:
            _need(optional is not None and name in optional)
            read[name] = (optional or {})[name]
        else:
            read[name] = kind(value)
    return read


MESSAGES: Mapping[str, Shape] = {
    "join_room": {"token": _token},
    "leave_room": {},
    "take_seat": {"seat": _whole(0, 5)},
    "leave_seat": {},
    "update_config": {"config": parse_options},
    "start_match": {},
    "intent": {"match_id": _match_id, "expected_version": _whole(0), "action": _action},
    "join_run": {},
    "run_action": {"expected_version": _whole(0), "action": _action},
    "pause_match": {},
    "resume_match": {},
    "close_room": {},
    "ping": {},
}
SETTINGS: Shape = {"crt": _switch, "volume": _volume, "reduced_motion": _switch}


def read_message(text: str) -> tuple[str, dict[str, Any]]:
    """Its type, and its fields as the services take them."""
    _need(len(text.encode()) <= MAX_MESSAGE_BYTES)
    data = parse_json(text)
    kind = data.get("type") if isinstance(data, dict) else None
    _need(isinstance(kind, str) and kind in MESSAGES)
    fields = {name: value for name, value in data.items() if name != "type"}
    return str(kind), _read(fields, MESSAGES[str(kind)])


def read_new_run(text: str | None) -> dict[str, Any]:
    return _read(
        parse_json(text),
        {
            "creditor": _one_of(*CREDITORS),
            "ascension": _whole(0, 10),
            "infinite": _whole(0, 999),
        },
        optional={"ascension": 0, "infinite": 0},
    )


def read_new_room(text: str | None) -> Any:
    data = parse_json(text)
    _need(isinstance(data, dict) and "config" in data)
    return parse_options(data["config"])


def read_profile(text: str | None) -> tuple[str | None, dict[str, Any] | None]:
    """The language and the settings to change; None leaves them as they are."""
    data = _read(
        parse_json(text),
        {
            "locale": lambda value: None if value is None else _one_of("pt-BR", "en")(value),
            "settings": lambda value: (
                None if value is None else _read(value, SETTINGS, dict.fromkeys(SETTINGS))
            ),
        },
        optional={"locale": None, "settings": None},
    )
    settings = data["settings"]
    if settings is not None:
        settings = {name: value for name, value in settings.items() if value is not None}
    return data["locale"], settings
