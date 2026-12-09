"""The built screen on the product port: index.html settings and no-cache, routes not shadowed."""

import importlib
import json
import re

import pytest
from fastapi.testclient import TestClient

from app import frontend, main
from app.services import grounder_client

PAGE = (
    '<script id="vg-config" type="application/json">__VISUALGROUNDING_CONFIG__</script>'
    '<script src="./assets/index-abc.js"></script>'
)


@pytest.fixture
def client(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text(PAGE)
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-abc.js").write_text("console.log(1)")
    monkeypatch.setenv("STATIC_DIR", str(tmp_path))
    importlib.reload(frontend)
    app = importlib.reload(main).app
    try:
        with TestClient(app) as c:
            yield c
    finally:
        monkeypatch.delenv("STATIC_DIR")
        importlib.reload(frontend)
        importlib.reload(main)


def settings(page: str) -> dict:
    return json.loads(re.search(r'type="application/json">(.*?)</script>', page)[1])


def test_index_html_is_not_cached(client):
    for path in ("/", "/index.html"):
        r = client.get(path)
        assert r.status_code == 200
        assert r.headers["cache-control"] == "no-cache"
        assert settings(r.text) == {"prefix": "", "public_url": ""}
    asset = client.get("/assets/index-abc.js")
    assert asset.status_code == 200 and "cache-control" not in asset.headers


def test_prefix_from_the_proxy(client):
    r = client.get("/", headers={"X-Forwarded-Prefix": "/visualgrounding/"})
    assert settings(r.text) == {"prefix": "/visualgrounding", "public_url": ""}


def test_public_url_for_the_mcp_address(client, monkeypatch):
    monkeypatch.setattr(frontend.images, "PUBLIC_URL", "http://192.0.2.10:8000/")
    r = client.get("/", headers={"X-Forwarded-Prefix": "/visualgrounding"})
    assert settings(r.text) == {
        "prefix": "/visualgrounding",
        "public_url": "http://192.0.2.10:8000",
    }


@pytest.mark.parametrize(
    "raw", ["/../etc", "/a/./b", "/<script>", '/a"b', "/a b", "javascript:x"]
)
def test_malformed_prefix_is_ignored(client, raw):
    r = client.get("/", headers={"X-Forwarded-Prefix": raw})
    assert settings(r.text)["prefix"] == ""


def test_config_cannot_close_the_script_tag():
    assert "<" not in frontend.screen_config("</script>")


def test_routes_are_not_shadowed(client, monkeypatch):
    async def loaded():
        return "loaded"

    monkeypatch.setattr(grounder_client, "model_state", loaded)
    assert client.get("/health").json()["model"] == "loaded"
    assert client.get("/api/v1/files/res_000000000000_alpha.png").json()["code"] == (
        "IMAGE_NOT_FOUND"
    )
    assert client.post("/api/v1/images").json()["code"] == "INVALID_REQUEST"
    mcp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"Accept": "application/json, text/event-stream"},
    )
    assert mcp.json()["result"]["tools"][0]["name"] == "ground"
    missing = client.get("/no-such-page")
    assert missing.status_code == 404 and "text/html" not in missing.headers.get(
        "content-type", ""
    )


def test_not_mounted_without_static_dir():
    assert not frontend.STATIC_DIR
    assert all(getattr(r, "name", "") != "frontend" for r in main.app.routes)
