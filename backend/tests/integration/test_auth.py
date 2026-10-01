import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import update

from app.api.deps import SESSION_COOKIE
from app.core.config import Settings
from app.db.models import UserSession
from tests.conftest import MakeApp, MakeClient

STRONG = "s3nha-forte"


async def register(
    client: AsyncClient, username: str = "gabhriel", password: str = "s3nha-forte"
) -> None:
    r = await client.post("/api/auth/register", json={"username": username, "password": password})
    assert r.status_code == 201, r.text


async def me_with_token(client: AsyncClient, token: str | None) -> int:
    """GET /api/me presenting exactly `token` (the jar is emptied first: a cookie set by hand for
    "testserver" would not match the jar's "testserver.local" and would never be sent)."""
    client.cookies.clear()
    r = await client.get("/api/me", headers={"Cookie": f"{SESSION_COOKIE}={token}"})
    return r.status_code


async def test_register_sets_httponly_cookie_and_me_works(client: AsyncClient) -> None:
    r = await client.post(
        "/api/auth/register", json={"username": "gabhriel", "password": "s3nha-forte"}
    )
    assert r.status_code == 201
    cookie = r.headers["set-cookie"]
    assert SESSION_COOKIE in cookie and "HttpOnly" in cookie and "Secure" in cookie
    assert "samesite=lax" in cookie.lower()
    me = await client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["username"] == "gabhriel" and me.json()["is_guest"] is False


async def test_username_is_case_insensitive_unique(client: AsyncClient) -> None:
    await register(client, "Ana_1")
    client.cookies.clear()
    r = await client.post(
        "/api/auth/register", json={"username": "ana_1", "password": "outra-senha"}
    )
    assert r.status_code == 409
    assert r.json() == {"error": {"USERNAME_TAKEN": {"message": "Esse nome de usuário já existe."}}}


async def test_login_wrong_password_uses_envelope(client: AsyncClient) -> None:
    await register(client)
    client.cookies.clear()
    r = await client.post(
        "/api/auth/login",
        json={"username": "gabhriel", "password": "errada123"},
        headers={"Accept-Language": "en"},
    )
    assert r.status_code == 401
    assert r.json() == {
        "error": {"INVALID_CREDENTIALS": {"message": "Wrong username or password."}}
    }


async def test_logout_invalidates_session_server_side(client: AsyncClient) -> None:
    await register(client)
    token = client.cookies.get(SESSION_COOKIE)
    assert await me_with_token(client, token) == 200
    client.cookies.set(SESSION_COOKIE, token)
    assert (await client.post("/api/auth/logout")).status_code == 204
    assert await me_with_token(client, token) == 401


async def test_guest_then_upgrade(client: AsyncClient) -> None:
    r = await client.post("/api/auth/guest")
    assert r.status_code == 201 and r.json()["is_guest"] is True
    up = await client.post(
        "/api/auth/upgrade", json={"username": "virou_gente", "password": "s3nha-forte"}
    )
    assert up.status_code == 200 and up.json()["is_guest"] is False
    again = await client.post(
        "/api/auth/upgrade", json={"username": "outro_nome", "password": "s3nha-forte"}
    )
    assert again.status_code == 409 and "NOT_A_GUEST" in again.json()["error"]


async def test_unsafe_request_without_trusted_origin_is_forbidden(client: AsyncClient) -> None:
    r = await client.post("/api/auth/guest", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and "FORBIDDEN" in r.json()["error"]


async def test_login_rate_limit(client: AsyncClient) -> None:
    for _ in range(5):
        await client.post("/api/auth/login", json={"username": "x_user", "password": "whatever1"})
    r = await client.post("/api/auth/login", json={"username": "x_user", "password": "whatever1"})
    assert r.status_code == 429 and "RATE_LIMITED" in r.json()["error"]


async def test_patch_me_merges_settings(client: AsyncClient) -> None:
    await register(client)
    r = await client.patch("/api/me", json={"locale": "en", "settings": {"crt": False}})
    assert r.status_code == 200 and r.json()["locale"] == "en"
    r = await client.patch("/api/me", json={"settings": {"volume": 0.3}})
    assert r.json()["settings"] == {"crt": False, "volume": 0.3}
    bad = await client.patch("/api/me", json={"locale": "fr"})
    assert bad.status_code == 422 and "VALIDATION_ERROR" in bad.json()["error"]


async def test_login_is_also_limited_per_client_across_usernames(
    make_app: MakeApp, make_client: MakeClient
) -> None:
    client = await make_client(make_app(login_attempts_per_client_per_minute=3))
    for n in range(3):
        r = await client.post("/api/auth/login", json={"username": f"spray{n}", "password": STRONG})
        assert r.status_code == 401
    r = await client.post("/api/auth/login", json={"username": "spray9", "password": STRONG})
    assert r.status_code == 429 and list(r.json()["error"]) == ["RATE_LIMITED"]


async def test_ipv6_clients_are_limited_per_64_prefix(
    make_app: MakeApp, make_client: MakeClient
) -> None:
    app = make_app(guests_per_hour=1)
    first = await make_client(app, host="2001:db8:1:2::1")
    same_prefix = await make_client(app, host="2001:db8:1:2:ffff:ffff:ffff:fffe")
    other_prefix = await make_client(app, host="2001:db8:1:3::1")
    assert (await first.post("/api/auth/guest")).status_code == 201
    assert (await same_prefix.post("/api/auth/guest")).status_code == 429
    assert (await other_prefix.post("/api/auth/guest")).status_code == 201


async def test_guest_accounts_have_their_own_limit(
    make_app: MakeApp, make_client: MakeClient
) -> None:
    client = await make_client(make_app(signups_per_hour=1, guests_per_hour=2))
    await register(client, "first_one")
    again = await client.post("/api/auth/register", json={"username": "second", "password": STRONG})
    assert again.status_code == 429
    for _ in range(2):
        assert (await client.post("/api/auth/guest")).status_code == 201
    assert (await client.post("/api/auth/guest")).status_code == 429


async def test_guest_upgrade_counts_as_a_signup(make_app: MakeApp, make_client: MakeClient) -> None:
    app = make_app(signups_per_hour=1)
    first, second = await make_client(app), await make_client(app)
    for c in (first, second):
        assert (await c.post("/api/auth/guest")).status_code == 201
    up = await first.post("/api/auth/upgrade", json={"username": "first_up", "password": STRONG})
    assert up.status_code == 200
    up = await second.post("/api/auth/upgrade", json={"username": "second_up", "password": STRONG})
    assert up.status_code == 429


def test_rate_limits_must_be_positive() -> None:
    with pytest.raises(ValidationError):
        Settings(guests_per_hour=0)


async def test_concurrent_registrations_of_one_name(make_client: MakeClient) -> None:
    clients = [await make_client() for _ in range(3)]
    responses = await asyncio.gather(
        *(
            c.post("/api/auth/register", json={"username": "racer", "password": STRONG})
            for c in clients
        )
    )
    assert sorted(r.status_code for r in responses) == [201, 409, 409]
    assert all(
        list(r.json()["error"]) == ["USERNAME_TAKEN"] for r in responses if r.status_code == 409
    )


async def test_concurrent_upgrades_to_one_name(make_client: MakeClient) -> None:
    guests = [await make_client() for _ in range(2)]
    for c in guests:
        assert (await c.post("/api/auth/guest")).status_code == 201
    responses = await asyncio.gather(
        *(
            c.post("/api/auth/upgrade", json={"username": "same_name", "password": STRONG})
            for c in guests
        )
    )
    assert sorted(r.status_code for r in responses) == [200, 409]
    assert all(
        list(r.json()["error"]) == ["USERNAME_TAKEN"] for r in responses if r.status_code == 409
    )


async def test_guest_upgrade_rotates_the_session(client: AsyncClient) -> None:
    await client.post("/api/auth/guest")
    guest_token = client.cookies.get(SESSION_COOKIE)
    up = await client.post(
        "/api/auth/upgrade", json={"username": "virou_gente", "password": STRONG}
    )
    new_token = client.cookies.get(SESSION_COOKIE)
    assert up.status_code == 200 and new_token and new_token != guest_token
    assert (await client.get("/api/me")).json()["username"] == "virou_gente"
    assert await me_with_token(client, new_token) == 200
    assert await me_with_token(client, guest_token) == 401


async def test_the_guest_prefix_is_reserved(client: AsyncClient) -> None:
    r = await client.post("/api/auth/register", json={"username": "Guest_Ana", "password": STRONG})
    assert r.status_code == 409 and list(r.json()["error"]) == ["USERNAME_TAKEN"]
    guest = (await client.post("/api/auth/guest")).json()
    for name in ("guest_ana", guest["username"]):
        up = await client.post("/api/auth/upgrade", json={"username": name, "password": STRONG})
        assert up.status_code == 409 and list(up.json()["error"]) == ["USERNAME_TAKEN"]


async def test_guests_cannot_log_in(client: AsyncClient) -> None:
    guest = (await client.post("/api/auth/guest")).json()
    client.cookies.clear()
    r = await client.post(
        "/api/auth/login", json={"username": guest["username"], "password": "timing-equalizer"}
    )
    assert r.status_code == 401 and list(r.json()["error"]) == ["INVALID_CREDENTIALS"]


async def test_expired_sessions_are_rejected(app: FastAPI, client: AsyncClient) -> None:
    await register(client)
    async with app.state.db.session() as db:
        past = datetime.now(UTC) - timedelta(seconds=1)
        await db.execute(update(UserSession).values(expires_at=past))
        await db.commit()
    r = await client.get("/api/me")
    assert r.status_code == 401 and list(r.json()["error"]) == ["UNAUTHENTICATED"]


async def test_a_clashing_guest_name_is_drawn_again(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    draws = iter(["aaaaaaaa", "aaaaaaaa", "bbbbbbbb"])
    monkeypatch.setattr("app.services.auth.secrets.token_hex", lambda _n: next(draws))
    first = await client.post("/api/auth/guest")
    client.cookies.clear()
    second = await client.post("/api/auth/guest")
    assert first.json()["username"] == "guest_aaaaaaaa"
    assert second.status_code == 201 and second.json()["username"] == "guest_bbbbbbbb"


async def test_an_active_session_slides_its_cookie_too(app: FastAPI, client: AsyncClient) -> None:
    """The server extends the session once a day; the browser must keep the cookie as long."""
    await register(client)
    async with app.state.db.session() as db:
        two_days_ago = datetime.now(UTC) - timedelta(days=2)
        await db.execute(update(UserSession).values(last_used_at=two_days_ago))
        await db.commit()
    slid = await client.get("/api/me")
    assert slid.status_code == 200
    cookie = slid.headers.get("set-cookie", "")
    assert cookie.startswith(f"{SESSION_COOKIE}=") and "Max-Age=2592000" in cookie
    assert "set-cookie" not in (await client.get("/api/me")).headers
