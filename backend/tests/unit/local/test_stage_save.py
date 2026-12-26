from __future__ import annotations

import json

import pytest

from app.local.game import LocalGame
from app.scripts.stage_save import main, save_at


async def test_the_save_opens_at_its_scene() -> None:
    async def save(_: str) -> None: ...

    game = LocalGame(await save_at("shop"), save, lambda conn, text: None)
    status, answer = await game.request("GET", "/api/runs/current", None)
    assert status == 200 and json.loads(answer)["debt"] == 12_000


def test_a_scene_that_is_not_there(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["nowhere"]) == 2 and "shop" in capsys.readouterr().err
