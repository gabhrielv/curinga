import uuid

from fastapi import FastAPI
from httpx import AsyncClient

from app.engine.catalog import CATALOG
from app.engine.chess.cards import CHESS_DECK
from tests.conftest import MakeApp, MakeClient

CONFIG = {"config": {"game": "blackjack", "seats": 2}}


async def test_events_catalog_lists_the_ten_21_cards(client: AsyncClient) -> None:
    r = await client.get("/api/events", params={"game": "blackjack"})
    assert r.status_code == 200
    cards = {card["id"]: card for card in r.json() if card["game"] == "blackjack"}
    assert set(cards) == {
        "blackjack.moving_target",
        "blackjack.cursed_card",
        "blackjack.drunk_dealer",
        "blackjack.bust_insurance",
        "blackjack.gala_round",
        "blackjack.five_card_rule",
        "blackjack.white_flag",
        "blackjack.free_split",
        "blackjack.face_up",
        "blackjack.joker",
    }
    rarities = [card["rarity"] for card in cards.values()]
    assert (rarities.count("common"), rarities.count("rare"), rarities.count("legendary")) == (
        5,
        4,
        1,
    )
    assert cards["blackjack.bust_insurance"]["when_played"] == "owner_benefits"
    assert not any(card["drawn"] for card in cards.values())  # the table never draws a 21 card
    chess = (await client.get("/api/events", params={"game": "chess"})).json()
    drawn = {card["id"] for card in chess if card["drawn"]}
    assert "chess.lava" in drawn and "chess.shield" not in drawn


async def test_events_catalog_filters_by_game(client: AsyncClient) -> None:
    poker = (await client.get("/api/events", params={"game": "poker"})).json()
    assert {card["id"] for card in poker} == {
        "poker.wild_card",
        "poker.inverted_hand",
        "poker.spy_card",
        "poker.three_cards",
        # the first wave (rules_version 9)
        "poker.swap",
        "poker.burn",
        "poker.xray",
        "poker.gag",
        "poker.safety_net",
        "poker.step_up",
    }
    rarities = [card["rarity"] for card in poker]
    assert (rarities.count("common"), rarities.count("rare"), rarities.count("legendary")) == (
        5,
        4,
        1,
    )
    everything = (await client.get("/api/events")).json()
    assert {card["game"] for card in everything} == {"blackjack", "poker", "chess"}
    assert {card["id"] for card in everything} == {card.id for card in CATALOG.all()}
    chess = (await client.get("/api/events", params={"game": "chess"})).json()
    assert {card["id"] for card in chess} == {card.id for card in CHESS_DECK}
    assert (await client.get("/api/events", params={"game": "go"})).status_code == 422


async def test_a_guest_creates_a_room_and_anyone_with_the_link_sees_its_summary(
    client: AsyncClient, make_client: MakeClient
) -> None:
    await client.post("/api/auth/guest")
    created = await client.post("/api/rooms", json=CONFIG)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["url"] == f"/r/{body['token']}" and len(body["token"]) >= 43
    stranger = await make_client()
    summary = await stranger.get(f"/api/rooms/{body['token']}")
    assert summary.status_code == 200
    assert summary.json() | {"room_id": None, "host_name": None} == {
        "room_id": None,
        "game": "blackjack",
        "host_name": None,
        "seats_total": 2,
        "seats_taken": 0,
        "match_in_progress": False,
    }
    assert summary.json()["host_name"].startswith("guest_")


async def test_an_unknown_room_link_is_not_found(client: AsyncClient) -> None:
    r = await client.get("/api/rooms/" + "x" * 43)
    assert r.status_code == 404 and r.json() == {
        "error": {"ROOM_NOT_FOUND": {"message": r.json()["error"]["ROOM_NOT_FOUND"]["message"]}}
    }


async def test_creating_a_room_needs_a_session_and_a_trusted_origin(
    client: AsyncClient, make_client: MakeClient
) -> None:
    signed_out = await client.post("/api/rooms", json=CONFIG)
    assert signed_out.status_code == 401 and "UNAUTHENTICATED" in signed_out.json()["error"]
    await client.post("/api/auth/guest")
    foreign = await client.post(
        "/api/rooms", json=CONFIG, headers={"Origin": "https://evil.example"}
    )
    assert foreign.status_code == 403 and "FORBIDDEN" in foreign.json()["error"]


async def test_an_invalid_room_config_is_a_validation_error(client: AsyncClient) -> None:
    await client.post("/api/auth/guest")
    bad = {"config": {"game": "blackjack", "seats": 9}}
    r = await client.post("/api/rooms", json=bad)
    assert r.status_code == 422 and "VALIDATION_ERROR" in r.json()["error"]
    chosen = {"config": {"game": "blackjack", "events_mode": "chosen", "chosen_events": ["nope"]}}
    r = await client.post("/api/rooms", json=chosen)
    assert r.status_code == 422 and "VALIDATION_ERROR" in r.json()["error"]


async def test_room_creation_is_limited_per_user(
    make_app: MakeApp, make_client: MakeClient
) -> None:
    app: FastAPI = make_app(rooms_per_hour=2)
    browser = await make_client(app)
    await browser.post("/api/auth/guest")
    codes = [(await browser.post("/api/rooms", json=CONFIG)).status_code for _ in range(3)]
    assert codes == [201, 201, 429]
    other = await make_client(app)  # same address, another account: its own budget
    await other.post("/api/auth/guest")
    assert (await other.post("/api/rooms", json=CONFIG)).status_code == 201


async def test_there_is_no_replay_route(client: AsyncClient) -> None:
    """Replays left the project (spec F3 §7.4): the old route is just an unknown path."""
    r = await client.get(f"/api/replays/{uuid.uuid4()}")
    assert r.status_code == 404 and "NOT_FOUND" in r.json()["error"]
