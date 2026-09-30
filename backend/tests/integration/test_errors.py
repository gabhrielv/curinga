from httpx import AsyncClient


async def test_404_uses_envelope(client: AsyncClient) -> None:
    r = await client.get("/api/nope")
    assert r.status_code == 404
    assert r.json() == {"error": {"NOT_FOUND": {"message": "Não encontrado."}}}


async def test_405_uses_envelope(client: AsyncClient) -> None:
    r = await client.delete("/api/health")
    assert r.status_code == 405 and "METHOD_NOT_ALLOWED" in r.json()["error"]


async def test_422_names_fields(app, client: AsyncClient) -> None:  # type: ignore[no-untyped-def]
    from pydantic import BaseModel

    class Body(BaseModel):
        username: str
        password: str

    @app.post("/api/echo")
    async def echo(body: Body) -> dict[str, str]:
        return {"ok": "yes"}

    r = await client.post("/api/echo", json={})
    message = r.json()["error"]["VALIDATION_ERROR"]["message"]
    assert r.status_code == 422 and "username" in message and "password" in message


async def test_500_hides_internals(app, client: AsyncClient) -> None:  # type: ignore[no-untyped-def]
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
