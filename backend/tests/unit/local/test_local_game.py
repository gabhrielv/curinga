"""What the browser's game adds to the server's: nothing goes on while nobody is there, and it all
comes back from the save."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.local.config import LocalSettings
from app.local.game import LocalGame

CHESS = {"game": "chess", "ai_level": "beginner"}
RUN = {"creditor": "casa"}


class Page:
    """The page: it keeps the save, and hears what each of its tables is told."""

    def __init__(self) -> None:
        self.saved: str | None = None
        self.said: list[tuple[int, dict[str, Any]]] = []
        self.games: list[LocalGame] = []

    async def save(self, document: str) -> None:
        self.saved = document

    def hear(self, conn: int, text: str) -> None:
        self.said.append((conn, json.loads(text)))

    async def load(self, **settings: Any) -> LocalGame:
        """Opens the page (again): a game that knows only what was saved."""
        game = LocalGame(
            self.saved,
            self.save,
            self.hear,
            settings=LocalSettings(**{"bot_delay_seconds": 0, **settings}),
        )
        self.games.append(game)
        await game.start()
        return game

    def last(self, kind: str, conn: int = 1) -> dict[str, Any]:
        return next(m for c, m in reversed(self.said) if c == conn and m["type"] == kind)

    def errors(self) -> list[str]:
        return [code for _, m in self.said if m["type"] == "error" for code in m["error"]]


@pytest.fixture
async def page() -> AsyncIterator[Page]:
    page = Page()
    yield page
    for game in page.games:
        await game.stop()


async def tell(game: LocalGame, conn: int, kind: str, **fields: Any) -> None:
    await game.receive(conn, json.dumps({"type": kind, **fields}))


async def new_room(game: LocalGame, config: dict[str, Any] = CHESS) -> str:
    status, answer = await game.request("POST", "/api/rooms", json.dumps({"config": config}))
    assert status == 201, answer
    return str(json.loads(answer)["token"])


async def at_the_table(game: LocalGame, token: str, conn: int = 1) -> None:
    await game.open(conn)
    await tell(game, conn, "join_room", token=token)


async def playing(game: LocalGame) -> str:
    """A match against the computer, begun."""
    token = await new_room(game)
    await at_the_table(game, token)
    await tell(game, 1, "take_seat", seat=0)
    await tell(game, 1, "start_match")
    return token


async def my_turn(page: Page) -> dict[str, Any]:
    for _ in range(500):
        view = page.last("match_view")
        if view["view"]["you"]["legal"]:
            return view
        await asyncio.sleep(0.01)
    raise AssertionError("my turn never came")


async def test_the_table_stops_when_its_player_goes_and_goes_on_when_they_are_back(
    page: Page,
) -> None:
    game = await page.load(reconnect_grace_seconds=0)
    token = await playing(game)
    before = await my_turn(page)
    (room,) = game.rooms.registry.all()
    await game.close(1)
    assert game.rooms.registry.all() == []
    await asyncio.sleep(0.05)  # on the server, away for longer than the grace loses the match
    assert all(task is None or task.done() for task in room._tasks())

    status, answer = await game.request("GET", f"/api/rooms/{token}", None)
    assert status == 200 and json.loads(answer)["match_in_progress"] is True
    assert game.rooms.registry.all() == []  # asking does not wake it for good
    await at_the_table(game, token, conn=2)
    after = page.last("match_view", conn=2)
    assert (after["match_id"], after["version"]) == (before["match_id"], before["version"])
    assert after["view"] == before["view"]


async def test_a_match_comes_back_when_the_page_opens_again(page: Page) -> None:
    token = await playing(await page.load())
    before = await my_turn(page)
    await page.games[0].stop()  # the tab is closed: nobody says goodbye
    page.said.clear()

    await at_the_table(await page.load(), token)
    after = await my_turn(page)
    assert (after["match_id"], after["version"]) == (before["match_id"], before["version"])
    assert after["view"] == before["view"]


async def test_a_run_comes_back_when_the_page_opens_again(page: Page) -> None:
    game = await page.load()
    status, begun = await game.request("POST", "/api/runs", json.dumps(RUN))
    assert status == 201
    await game.open(1)
    await tell(game, 1, "join_run")
    await tell(game, 1, "run_action", expected_version=0, action={"kind": "bless", "index": 1})
    before = page.last("run_view")
    assert before["run"]["version"] == 1
    await game.stop()
    page.said.clear()

    again = await page.load()
    status, current = await again.request("GET", "/api/runs/current", None)
    assert json.loads(current)["id"] == json.loads(begun)["id"]
    await again.open(1)
    await tell(again, 1, "join_run")
    assert page.last("run_view") == before


async def test_a_new_table_takes_the_place_of_the_last(page: Page) -> None:
    game = await page.load()
    first = await playing(game)
    second = await new_room(game, {"game": "blackjack"})
    assert (await game.request("GET", f"/api/rooms/{first}", None))[0] == 404
    assert (await game.request("GET", f"/api/rooms/{second}", None))[0] == 200


async def test_what_is_said_at_once_is_done_in_order(page: Page) -> None:
    game = await page.load()
    token = await new_room(game)
    await game.open(1)
    await asyncio.gather(
        tell(game, 1, "join_room", token=token),
        tell(game, 1, "take_seat", seat=0),
        tell(game, 1, "start_match"),
        tell(game, 1, "ping"),
    )
    assert page.errors() == []
    assert page.last("match_view")["view"]["game"] == "chess"
    assert "pong" in [m["type"] for _, m in page.said]


async def test_a_message_that_comes_after_its_table_closed_is_nobodys(page: Page) -> None:
    game = await page.load()
    await game.open(1)
    await game.close(1)
    await tell(game, 1, "ping")
    await game.close(1)
    assert page.said == []


async def test_an_error_of_ours_is_told_without_its_details(
    page: Page, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    game = await page.load()

    secret = "seed " + str(1000 + 234)

    async def broken(*_: Any) -> None:
        raise RuntimeError(secret)

    monkeypatch.setattr(game.runs, "current", broken)
    monkeypatch.setattr(game.runs, "join", broken)
    status, answer = await game.request("GET", "/api/runs/current", None)
    assert status == 500 and list(json.loads(answer)["error"]) == ["INTERNAL_ERROR"]
    await game.open(1)
    await tell(game, 1, "join_run")
    assert page.errors() == ["INTERNAL_ERROR"]
    assert "RuntimeError" in caplog.text and "1234" not in caplog.text + answer


async def test_errors_speak_the_players_language(page: Page) -> None:
    game = await page.load()
    said = [json.loads((await game.request("GET", "/api/no", None))[1])]
    await game.request("PATCH", "/api/me", json.dumps({"locale": "en"}))
    said.append(json.loads((await game.request("GET", "/api/no", None))[1]))
    one, other = (answer["error"]["NOT_FOUND"]["message"] for answer in said)
    assert one != other
