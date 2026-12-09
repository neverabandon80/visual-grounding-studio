"""GET /health follows the model server's state (fake grounder, no model)."""

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import grounder_client

client = TestClient(app)


def fake_grounder(monkeypatch, handler):
    real = httpx.AsyncClient

    def make(**kwargs):
        return real(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(grounder_client.httpx, "AsyncClient", make)


@pytest.mark.parametrize(
    ("grounder_model", "code", "status"),
    [
        ("loaded", 200, "ok"),
        ("loading", 503, "degraded"),
        ("unavailable", 503, "degraded"),
    ],
)
def test_health_follows_grounder(monkeypatch, grounder_model, code, status):
    fake_grounder(
        monkeypatch, lambda req: httpx.Response(200, json={"model": grounder_model})
    )
    r = client.get("/health")
    assert r.status_code == code
    assert r.json() == {"status": status, "model": grounder_model, "queue_length": 0}
    assert r.headers["cache-control"] == "no-cache"


def test_health_grounder_unreachable(monkeypatch):
    def refuse(req):
        raise httpx.ConnectError("refused", request=req)

    fake_grounder(monkeypatch, refuse)
    r = client.get("/health")
    assert r.status_code == 503
    assert r.json() == {"status": "degraded", "model": "unavailable", "queue_length": 0}


def test_health_grounder_error(monkeypatch):
    fake_grounder(monkeypatch, lambda req: httpx.Response(500))
    r = client.get("/health")
    assert r.status_code == 503
    assert r.json()["model"] == "unavailable"
