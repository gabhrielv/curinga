from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import Settings
from app.core.errors import AppError
from app.main import create_app


@pytest.fixture
async def scratch(settings: Settings) -> AsyncIterator[tuple[FastAPI, AsyncClient]]:
    """A throwaway app for tests that register routes, so the shared `app` stays untouched."""
    application = create_app(settings)
    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://testserver") as c:
        yield application, c
    await application.state.db.dispose()


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=3)
    password: str = Field(min_length=8)


async def test_404_uses_envelope(client: AsyncClient) -> None:
    r = await client.get("/api/nope")
    assert r.status_code == 404
    assert r.json() == {"error": {"NOT_FOUND": {"message": "Não encontrado."}}}


async def test_messages_follow_accept_language(client: AsyncClient) -> None:
    r = await client.get("/api/nope", headers={"Accept-Language": "en-US,en;q=0.9"})
    assert r.json() == {"error": {"NOT_FOUND": {"message": "Not found."}}}


async def test_405_uses_envelope_and_keeps_the_allow_header(client: AsyncClient) -> None:
    r = await client.delete("/api/health")
    assert r.status_code == 405
    assert list(r.json()["error"]) == ["METHOD_NOT_ALLOWED"]
    assert r.headers["allow"] == "GET"


async def test_app_error_uses_envelope(scratch: tuple[FastAPI, AsyncClient]) -> None:
    app, client = scratch

    @app.post("/api/full")
    async def full() -> None:
        raise AppError("ROOM_FULL", 409)

    r = await client.post("/api/full")
    assert r.status_code == 409
    assert r.json() == {"error": {"ROOM_FULL": {"message": "A sala está cheia."}}}


async def test_422_names_fields(scratch: tuple[FastAPI, AsyncClient]) -> None:
    app, client = scratch

    @app.post("/api/echo")
    async def echo(body: Credentials) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post("/api/echo", json={"username": "a", "password": "x"})
    assert r.status_code == 422
    assert r.json() == {
        "error": {"VALIDATION_ERROR": {"message": "Dados inválidos. (password, username)"}}
    }


async def test_422_names_nested_fields_without_list_indexes(
    scratch: tuple[FastAPI, AsyncClient],
) -> None:
    app, client = scratch

    class Prefs(BaseModel):
        volume: float = Field(ge=0, le=1)

    class Body(BaseModel):
        tags: list[int]
        prefs: Prefs

    @app.post("/api/nested")
    async def nested(body: Body) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post("/api/nested", json={"tags": [1, "x"], "prefs": {"volume": 5}})
    message = r.json()["error"]["VALIDATION_ERROR"]["message"]
    assert message == "Dados inválidos. (prefs.volume, tags)"


async def test_422_malformed_json_gets_the_plain_message(
    scratch: tuple[FastAPI, AsyncClient],
) -> None:
    app, client = scratch

    @app.post("/api/echo")
    async def echo(body: Credentials) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post(
        "/api/echo", content=b'{"username": "a",', headers={"Content-Type": "application/json"}
    )
    assert r.status_code == 422
    assert r.json() == {"error": {"VALIDATION_ERROR": {"message": "Dados inválidos."}}}


async def test_422_never_reflects_client_chosen_keys(scratch: tuple[FastAPI, AsyncClient]) -> None:
    app, client = scratch

    @app.post("/api/echo")
    async def echo(body: Credentials) -> dict[str, str]:
        return {"ok": "yes"}

    hostile = "<img src=x onerror=alert(1)>"
    huge = "k" * 200_000
    r = await client.post(
        "/api/echo",
        json={
            "username": "gabhriel",
            "password": "s3nha-forte",
            hostile: 1,
            huge: 2,
            "is_admin": 3,
        },
    )
    assert r.status_code == 422
    assert r.json() == {"error": {"VALIDATION_ERROR": {"message": "Dados inválidos."}}}


async def test_422_names_the_field_but_not_a_client_chosen_dict_key(
    scratch: tuple[FastAPI, AsyncClient],
) -> None:
    app, client = scratch

    class Scores(BaseModel):
        scores: dict[str, int]

    @app.post("/api/scores")
    async def scores(body: Scores) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post("/api/scores", json={"scores": {"<b>x</b>": "a", "9lives": "b"}})
    assert r.json() == {"error": {"VALIDATION_ERROR": {"message": "Dados inválidos. (scores)"}}}


async def test_422_lists_at_most_ten_fields(scratch: tuple[FastAPI, AsyncClient]) -> None:
    app, client = scratch

    class Wide(BaseModel):
        f00: int
        f01: int
        f02: int
        f03: int
        f04: int
        f05: int
        f06: int
        f07: int
        f08: int
        f09: int
        f10: int
        f11: int

    @app.post("/api/wide")
    async def wide(body: Wide) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post("/api/wide", json={})
    message = r.json()["error"]["VALIDATION_ERROR"]["message"]
    assert message == "Dados inválidos. (f00, f01, f02, f03, f04, f05, f06, f07, f08, f09)"


async def test_500_hides_internals(scratch: tuple[FastAPI, AsyncClient]) -> None:
    app, client = scratch

    @app.get("/api/boom")
    async def boom() -> None:
        raise RuntimeError("secret internals")

    r = await client.get("/api/boom")
    assert r.status_code == 500
    assert r.json() == {"error": {"INTERNAL_ERROR": {"message": "Algo deu errado do nosso lado."}}}
    assert "secret" not in r.text


async def test_health(client: AsyncClient) -> None:
    r = await client.get("/api/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}
