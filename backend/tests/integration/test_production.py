import pytest

from tests.conftest import MakeApp, MakeClient


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
async def test_production_hides_the_api_docs(
    make_app: MakeApp, make_client: MakeClient, path: str
) -> None:
    browser = await make_client(make_app(environment="prod"))
    r = await browser.get(path)
    assert r.status_code == 404 and "NOT_FOUND" in r.json()["error"]


async def test_development_keeps_the_api_docs(make_app: MakeApp, make_client: MakeClient) -> None:
    browser = await make_client(make_app(environment="dev"))
    assert (await browser.get("/openapi.json")).status_code == 200


def test_the_openapi_export_still_works_in_production(make_app: MakeApp) -> None:
    schema = make_app(environment="prod").openapi()
    assert "/api/rooms" in schema["paths"]
