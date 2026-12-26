from __future__ import annotations

from dataclasses import fields

from app.core.config import Settings
from app.local.config import LocalSettings


def test_the_local_game_runs_with_the_server_s_defaults() -> None:
    for field in fields(LocalSettings):
        assert field.default == Settings.model_fields[field.name].default, field.name
    assert len(fields(LocalSettings)) == 12
