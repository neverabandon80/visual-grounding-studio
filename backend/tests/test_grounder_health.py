"""grounder /internal/health without a model (the model packages are not installed for tests)."""

import sys

from fastapi.testclient import TestClient

from grounder import main


def test_starts_loading_without_model_packages():
    assert main.state["model"] == "loading"
    assert "wevisone_vl" not in sys.modules


def test_load_failure_reports_unavailable(monkeypatch):
    monkeypatch.setitem(main.state, "model", "loading")
    monkeypatch.setitem(main.state, "translator", "loading")
    main.load_model()  # wevisone_vl is not installed here, so the import fails
    assert main.state["model"] == "unavailable"
    r = TestClient(main.app).get("/internal/health")
    assert r.json() == {"model": "unavailable", "translator": "unavailable"}


def test_translator_load_failure_keeps_the_model(monkeypatch):
    monkeypatch.setitem(main.state, "model", "loading")
    monkeypatch.setitem(main.state, "translator", "loading")
    monkeypatch.setattr(main.eng, "load_engine", lambda *a: object())
    monkeypatch.setattr(main, "translator", None)
    main.load_model()  # torch is not installed here, so the translator cannot load
    r = TestClient(main.app).get("/internal/health")
    assert r.json() == {"model": "loaded", "translator": "unavailable"}
    assert main.translator is None


def test_translator_off(monkeypatch):
    monkeypatch.setitem(main.state, "translator", "loading")
    monkeypatch.setattr(main, "TRANSLATOR", "")
    main.load_translator()
    assert main.state["translator"] == "unavailable"
