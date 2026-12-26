"""The game in the browser is the server's game (spec 2026-12-25 §8): the same seeds and the same
moves, through the API and through ``LocalGame``, give the same answers and the same messages, but
for who I am."""

from __future__ import annotations

import asyncio
import itertools
import json
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AsyncExitStack
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from httpx_ws import AsyncWebSocketSession, aconnect_ws

from app.engine.core.commit import seed_commit
from app.engine.core.rng import Rng
from app.engine.run.rules import RunRules
from app.engine.run.state import to_json
from app.engine.version import RUN_VERSION
from app.local.config import LocalSettings
from app.local.game import LocalGame
from app.scripts.stage_run import SCENES, staged
from app.services.games import adapter_for
from app.services.host import MatchHost
from app.services.store import Store
from tests.conftest import MakeApp
from tests.integration.test_ws import ws_client_for

RUN = uuid.UUID(int=77)
MOVES_OF_CHESS = 4  # then I resign: a whole game says no more
STEPS = 400
# How I play a run: on to the next thing, whatever it is.
WAY = ("decline", "leave", "go", "bless", "accept", "share", "choose", "rest", "sign", "price")


def fixed(monkeypatch: pytest.MonkeyPatch) -> None:
    """Nothing random and no clock: the same numbers for each side."""
    ids, seeds = itertools.count(1), itertools.count(1)
    make = SimpleNamespace(uuid4=lambda: uuid.UUID(int=next(ids)), UUID=uuid.UUID)
    chance = SimpleNamespace(token_bytes=lambda n: next(seeds).to_bytes(n, "big"))
    still = SimpleNamespace(monotonic=lambda: 1_000.0, time=lambda: 500_000.0)
    for module in ("matches", "rooms", "runs"):
        monkeypatch.setattr(f"app.services.{module}.uuid", make)
    for module in ("matches", "runs"):
        monkeypatch.setattr(f"app.services.{module}.secrets", chance)
    for module in ("matches", "host", "runtime"):
        monkeypatch.setattr(f"app.services.{module}.time", still)
    monkeypatch.setattr("app.services.rooms.new_token", lambda: "the-room-of-this-test")
    monkeypatch.setattr("app.ws.endpoint.TokenBucket.take", lambda self: True)


class Side:
    """One of the two games, as the page talks to it."""

    store: Store
    me: uuid.UUID
    name: str
    services: Any  # with rooms, runs and analysis

    async def ask(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        raise NotImplementedError

    async def tell(self, message: dict[str, Any]) -> None:
        raise NotImplementedError

    async def hear(self) -> dict[str, Any]:
        raise NotImplementedError

    def quiet(self) -> bool:
        """Nobody but me has anything to do."""
        hosts: list[MatchHost] = [
            *self.services.rooms.registry.all(),
            *self.services.runs.registry.all(),
        ]
        return not any(host.bot_task is not None or host.lock.locked() for host in hosts)

    async def heard(self) -> list[dict[str, Any]]:
        """Everything said until nobody but me has anything to do. What was said before a ping
        comes before its pong, so it must be quiet already when I ask."""
        told: list[dict[str, Any]] = []
        while True:
            await asyncio.sleep(0)
            await self.services.analysis.queue.join()
            quiet = self.quiet()
            await self.tell({"type": "ping"})
            said = []
            while (message := await asyncio.wait_for(self.hear(), 10))["type"] != "pong":
                said.append(message)
            told += said
            if quiet and not said:
                return told

    def mine_told_apart(self, told: list[Any]) -> list[Any]:
        """The story, with who I am taken out."""
        text = json.dumps(told, ensure_ascii=False)
        text = text.replace(str(self.me), "ME").replace(f'"{self.name}"', '"MY NAME"')
        story: list[Any] = json.loads(text)
        return story


class ServerSide(Side):
    def __init__(self, app: FastAPI, client: Any, ws: AsyncWebSocketSession, me: Any) -> None:
        self.client, self.ws = client, ws
        self.services, self.store = app.state, app.state.store
        self.me, self.name = uuid.UUID(me["id"]), me["username"]

    async def ask(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        r = await self.client.request(method, path, json=body)
        return r.status_code, r.json() if r.content else None

    async def tell(self, message: dict[str, Any]) -> None:
        await self.ws.send_json(message)

    async def hear(self) -> dict[str, Any]:
        said: dict[str, Any] = await self.ws.receive_json()
        return said


class LocalSide(Side):
    def __init__(self, game: LocalGame, said: asyncio.Queue[str]) -> None:
        self.game, self.said = game, said
        self.services, self.store = game, game.store
        self.me, self.name = game.store.player.id, "Você"

    async def ask(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        text = None if body is None else json.dumps(body)
        status, answer = await self.game.request(method, path, text)
        return status, json.loads(answer) if answer else None

    async def tell(self, message: dict[str, Any]) -> None:
        await self.game.receive(1, json.dumps(message))

    async def hear(self) -> dict[str, Any]:
        said: dict[str, Any] = json.loads(await self.said.get())
        return said


Story = Callable[[Side], Awaitable[list[Any]]]


def same(server: list[Any], local: list[Any]) -> None:
    """Told one by one, so a difference shows where the two part."""
    for n, (one, other) in enumerate(zip(server, local, strict=False)):
        assert one == other, f"message {n} of {len(server)} and {len(local)}"
    assert len(server) == len(local), (server + local)[min(len(server), len(local)) :][:1]


@pytest.fixture
async def both(
    make_app: MakeApp, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Callable[[Story], Awaitable[tuple[list[Any], list[Any]]]]]:
    async def on_the_server(story: Story) -> list[Any]:
        app = make_app(bot_delay_seconds=0)
        async with AsyncExitStack() as stack:
            client = await stack.enter_async_context(ws_client_for(app))
            me = (await client.post("/api/auth/guest")).json()
            ws = await stack.enter_async_context(aconnect_ws("/ws", client))
            app.state.analysis.start()
            side = ServerSide(app, client, ws, me)
            try:
                return side.mine_told_apart(await story(side))
            finally:
                await app.state.analysis.stop()
                for host in (*app.state.rooms.registry.all(), *app.state.runs.registry.all()):
                    host.cancel_tasks()

    async def in_the_browser(story: Story) -> list[Any]:
        said: asyncio.Queue[str] = asyncio.Queue()

        async def save(document: str) -> None:
            json.loads(document)

        def send(conn: int, text: str) -> None:
            assert conn == 1
            said.put_nowait(text)

        game = LocalGame(None, save, send, settings=LocalSettings(bot_delay_seconds=0))
        await game.start()
        await game.open(1)
        side = LocalSide(game, said)
        try:
            return side.mine_told_apart(await story(side))
        finally:
            await game.stop()

    async def tell(story: Story) -> tuple[list[Any], list[Any]]:
        told = []
        for side in (on_the_server, in_the_browser):
            with monkeypatch.context() as patch:
                fixed(patch)
                told.append(await asyncio.wait_for(side(story), 60))
        return told[0], told[1]

    yield tell


async def stage(side: Side, scene: str) -> None:
    """My run at this moment, the same on both sides."""
    seed, run = staged(SCENES[scene])
    begun = to_json(RunRules().start(run.creditor, 0, 0, seed))
    async with side.store.unit() as unit:
        assert await unit.add_run(
            id=RUN,
            user_id=side.me,
            creditor=run.creditor,
            ascension=0,
            infinite=0,
            seed=seed,
            commit=seed_commit(seed, str(RUN)),
            run_version=RUN_VERSION,
            state=begun,
        )
        assert await unit.add_step(
            RUN,
            1,
            {"kind": "update", "from": RUN_VERSION, "to": RUN_VERSION, "state": to_json(run)},
            None,
            status="active",
            state=to_json(run),
            result=None,
            run_version=RUN_VERSION,
        )
        await unit.commit()


def my_move(view: dict[str, Any], game: str, turn: int) -> dict[str, Any] | None:
    """What I do at the table: as a bot would, from what I see."""
    if game == "chess" and turn > MOVES_OF_CHESS:
        return {"kind": "resign"}
    adapter = adapter_for(game)
    style = "rock" if game == "poker" else None
    return adapter.bot_decide(view, style, Rng.from_seed(bytes(16), f"me:{turn}"))


async def play_the_match(side: Side, said: list[dict[str, Any]], game: str) -> list[Any]:
    """From the first view to the end; what was said on the way."""
    told = list(said)
    for turn in itertools.count(1):
        assert turn < STEPS
        if any(message["type"] == "match_over" for message in said):
            return told
        view = next(m for m in reversed(told) if m["type"] == "match_view")
        action = my_move(view["view"], game, turn)
        assert action is not None, json.dumps(view)
        await side.tell(
            {
                "type": "intent",
                "match_id": view["match_id"],
                "expected_version": view["version"],
                "action": action,
            }
        )
        said = await side.heard()
        told += said
    raise AssertionError


@pytest.mark.parametrize(
    "config",
    [
        {"game": "blackjack", "seats": 3},
        {"game": "poker", "seats": 2, "blind_speed": "turbo"},
        {"game": "chess", "ai_level": "beginner"},
    ],
    ids=lambda config: config["game"],
)
async def test_a_room_against_the_bots(both: Any, config: dict[str, Any]) -> None:
    async def story(side: Side) -> list[Any]:
        told: list[Any] = [await side.ask("POST", "/api/rooms", {"config": config})]
        token = told[0][1]["token"]
        told.append(await side.ask("GET", f"/api/rooms/{token}"))
        await side.tell({"type": "join_room", "token": token})
        await side.tell({"type": "take_seat", "seat": 0})
        told += await side.heard()
        await side.tell({"type": "start_match"})
        told += await play_the_match(side, await side.heard(), config["game"])
        await side.tell({"type": "pause_match"})  # refused: it is over
        await side.tell({"type": "start_match"})  # and again, with the hands that were left
        return told + await side.heard()

    server, local = await both(story)
    assert len(server) > 5 and any(m["type"] == "match_over" for m in server[2:])
    same(server, local)


@pytest.mark.parametrize("scene", ["blackjack", "poker", "chess", "shop", "rest", "event"])
async def test_a_run(both: Any, scene: str) -> None:
    async def story(side: Side) -> list[Any]:
        await stage(side, scene)
        told: list[Any] = [await side.ask("GET", "/api/runs/current")]
        await side.tell({"type": "join_run"})
        said = await side.heard()
        for _ in range(4):
            told += said
            run = next(m for m in reversed(told) if isinstance(m, dict) and m["type"] == "run_view")
            view = run["run"]["view"]
            if view["phase"] == "fight":
                (table,) = side.services.runs.registry.all()
                told += await play_the_match(side, said, table.match.adapter.game_id)
                run = next(m for m in reversed(told) if m["type"] == "run_view")
                view = run["run"]["view"]
            action = next((a for kind in WAY for a in view["legal"] if a["kind"] == kind), None)
            if action is None:
                break
            told.append(action)
            await side.tell(
                {
                    "type": "run_action",
                    "expected_version": run["run"]["version"],
                    "action": action,
                }
            )
            said = await side.heard()
        told.append(await side.ask("POST", "/api/runs/current/abandon"))
        told += await side.heard()
        told.append(await side.ask("GET", "/api/runs/current"))
        told.append(await side.ask("GET", "/api/runs/progress"))
        return told

    server, local = await both(story)
    assert any(isinstance(m, dict) and m.get("type") == "run_over" for m in server)
    same(server, local)


async def test_what_is_asked_out_of_the_table(both: Any) -> None:
    async def story(side: Side) -> list[Any]:
        run = {"creditor": "casa", "ascension": 0, "infinite": 0}
        return [
            await side.ask("PATCH", "/api/me", {"locale": "pt-BR", "settings": {"volume": 0.5}}),
            await side.ask("PATCH", "/api/me", {"settings": {"reduced_motion": True}}),
            {**(await side.ask("GET", "/api/me"))[1], "is_guest": None},
            await side.ask("GET", "/api/events"),
            await side.ask("GET", "/api/events?game=chess"),
            await side.ask("GET", "/api/runs/current"),
            await side.ask("GET", "/api/runs/progress"),
            await side.ask("POST", "/api/runs", {**run, "ascension": 3}),
            await side.ask("POST", "/api/runs", run),
            await side.ask("POST", "/api/runs", run),
            await side.ask("GET", "/api/runs/current"),
            await side.ask("POST", "/api/runs/current/abandon"),
            await side.ask("POST", "/api/runs/current/abandon"),
            await side.ask("GET", "/api/rooms/there-is-no-such-room"),
            await side.ask("GET", "/api/nothing-here"),
        ]

    server, local = await both(story)
    for told in (server, local):
        for answer in told[:2]:
            answer[1]["is_guest"] = None
    same(server, local)


async def test_what_is_refused(both: Any) -> None:
    """The same envelope and status; the server also names the fields, which nobody reads."""

    async def story(side: Side) -> list[Any]:
        told: list[Any] = []
        for method, path, body in (
            ("POST", "/api/rooms", {"config": {"game": "chess", "seats": 5}}),
            ("POST", "/api/rooms", {}),
            ("POST", "/api/runs", {"creditor": "nobody"}),
            ("POST", "/api/runs", {"creditor": "casa", "ascension": "1"}),
            ("POST", "/api/runs", {"creditor": "casa", "ascension": 11}),
            ("POST", "/api/runs", {"creditor": "casa", "infinite": -1}),
            ("POST", "/api/runs", {"creditor": "casa", "more": 1}),
            ("PATCH", "/api/me", {"locale": "fr"}),
            ("PATCH", "/api/me", {"settings": {"volume": 2}}),
            ("PATCH", "/api/me", {"settings": {"theme": "dark"}}),
            ("PATCH", "/api/me", {"name": "ana"}),
            ("GET", "/api/events?game=go", None),
        ):
            status, answer = await side.ask(method, path, body)
            told.append((status, list(answer["error"])))
        for message in (
            {"type": "what"},
            {"kind": "ping"},
            {"type": "ping", "more": 1},
            {"type": "join_room", "token": "short"},
            {"type": "join_room", "token": "there-is-no-such-room"},
            {"type": "take_seat", "seat": 6},
            {"type": "take_seat", "seat": 0},
            {"type": "update_config", "config": {"game": "go"}},
            {"type": "start_match"},
            {"type": "close_room"},
            {"type": "leave_room"},
            {"type": "join_run"},
            {"type": "run_action", "expected_version": 0, "action": {"kind": "go"}},
            {"type": "run_action", "expected_version": -1, "action": {"kind": "go"}},
            {"type": "intent", "match_id": "x", "expected_version": 0, "action": {}},
            {"type": "intent", "match_id": str(RUN), "expected_version": 0, "action": {}},
        ):
            await side.tell(message)
            told += await side.heard()
        return told

    server, local = await both(story)
    assert len(server) > 25
    same(server, local)
