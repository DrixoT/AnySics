"""Where the Anthropic key comes from (the browser, else the server) and what a student reads when Anthropic refuses it."""

import json
from pathlib import Path
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from fastapi.testclient import TestClient

from app import llm, main
from app.schemas import Scene
from app.solver import solve

PRESET = json.loads((Path(__file__).parents[2] / "scenes" / "03-incline-hanging.json").read_text())
CREDITS = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.delenv("ANYSICS_ANTHROPIC_KEY", raising=False)
    monkeypatch.setenv("ANYSICS_DB", f"sqlite:///{tmp_path / 'test.db'}")
    with TestClient(main.app) as test_client:
        yield test_client


def fake_anthropic(monkeypatch) -> list[str]:
    """Replace the Anthropic client with one that answers like the real API and records the key of every call."""
    used: list[str] = []
    answer = solve(Scene.model_validate(PRESET)).model_dump()

    class Models:
        def list(self, **kwargs):
            return []

    class Messages:
        def create(self, **kwargs):
            thinking = SimpleNamespace(type="thinking", thinking="", signature="sig")
            return SimpleNamespace(content=[thinking, SimpleNamespace(type="text", text=json.dumps(answer))], stop_reason="end_turn")

    def client_for_key(key):
        used.append(key)
        return SimpleNamespace(models=Models(), messages=Messages())

    monkeypatch.setattr(llm, "client_for_key", client_for_key)
    return used


def refusal(cls, status: int, message: str = "refused"):
    body = {"type": "error", "error": {"type": "error", "message": message}}
    response = httpx.Response(status, request=httpx.Request("POST", "https://api.anthropic.com/v1/messages"), json=body)
    return cls(f"Error code: {status} - {body}", response=response, body=body)


def test_key_status_says_whether_the_server_has_a_key(client, monkeypatch):
    assert client.get("/api/key/status").json() == {"serverKey": False}
    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", "   ")
    assert client.get("/api/key/status").json() == {"serverKey": False}
    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", "sk-ant-server")
    assert client.get("/api/key/status").json() == {"serverKey": True}


def test_the_server_key_stands_in_when_the_browser_sends_none(client, monkeypatch):
    used = fake_anthropic(monkeypatch)
    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", " sk-ant-server\n")
    assert client.post("/api/key/check").json() == {"ok": True}
    response = client.post("/api/analyze", json={"scene": PRESET})
    assert response.status_code == 200
    assert response.json()["answer"]["regime"] == "moving"
    assert used == ["sk-ant-server", "sk-ant-server"]


def test_the_browser_key_wins_over_the_server_key(client, monkeypatch):
    used = fake_anthropic(monkeypatch)
    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", "sk-ant-server")
    assert client.post("/api/analyze", json={"scene": PRESET}, headers={"X-Anthropic-Key": "sk-ant-browser"}).status_code == 200
    assert used == ["sk-ant-browser"]


def test_an_empty_header_falls_back_and_spaces_are_trimmed(monkeypatch):
    monkeypatch.delenv("ANYSICS_ANTHROPIC_KEY", raising=False)
    assert main._key("  sk-ant-browser \n") == "sk-ant-browser"
    assert main._key("") == ""
    assert main._key(None) == ""
    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", "sk-ant-server")
    assert main._key("   ") == "sk-ant-server"


def test_without_any_key_outside_stub_the_student_is_asked_for_one(client):
    assert client.post("/api/key/check").json() == {"detail": "Add your Anthropic key to continue."}
    assert client.post("/api/analyze", json={"scene": PRESET}).status_code == 401


def test_check_works_without_a_key_and_uses_the_template_hints(client, monkeypatch):
    def no_call(*args):
        raise AssertionError("Check without a key must not call Anthropic")

    monkeypatch.setattr(main.llm, "client_for_key", no_call)
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": []})
    assert response.status_code == 200
    findings = response.json()["findings"]
    assert findings and all(row["question"] and row["explanation"] for row in findings)


def test_a_rejected_server_key_names_its_variable(client, monkeypatch):
    def rejected(*args):
        raise refusal(anthropic.AuthenticationError, 401, "invalid x-api-key")

    monkeypatch.setenv("ANYSICS_ANTHROPIC_KEY", "sk-ant-server")
    monkeypatch.setattr(llm, "analyze", rejected)
    response = client.post("/api/analyze", json={"scene": PRESET})
    assert response.status_code == 401
    assert "ANYSICS_ANTHROPIC_KEY" in response.json()["detail"]


@pytest.mark.parametrize(("error", "status", "detail"), [
    (refusal(anthropic.BadRequestError, 400, CREDITS), 402, "Your Anthropic account is out of credits, so add some in Console under Plans & Billing."),
    (refusal(anthropic.RateLimitError, 429), 429, "The AI is busy right now, so wait a moment and try again."),
    (refusal(anthropic.PermissionDeniedError, 403), 401, "Anthropic won't let that key use the AI model, so check the key's workspace in Console or make a new one."),
    (refusal(anthropic.BadRequestError, 400, "The compiled grammar is too large"), 502, "Anthropic refused the request. The backend log says why."),
    (refusal(anthropic.InternalServerError, 529, "Overloaded"), 502, "Anthropic is having trouble right now, so wait a moment and try again."),
    (anthropic.APITimeoutError(request=httpx.Request("POST", "https://api.anthropic.com")), 502, "Anthropic could not be reached. Try again in a moment."),
])
def test_analyze_tells_the_student_what_to_do_about_each_refusal(client, monkeypatch, error, status, detail):
    def refused(*args):
        raise error

    monkeypatch.setattr(llm, "analyze", refused)
    response = client.post("/api/analyze", json={"scene": PRESET}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert (response.status_code, response.json()) == (status, {"detail": detail})


@pytest.mark.parametrize(("error", "status"), [
    (refusal(anthropic.PermissionDeniedError, 403), 401),
    (refusal(anthropic.RateLimitError, 429), 429),
])
def test_key_check_passes_refusals_through(client, monkeypatch, error, status):
    def refused(key):
        raise error

    monkeypatch.setattr(llm, "client_for_key", refused)
    assert client.post("/api/key/check", headers={"X-Anthropic-Key": "sk-ant-test"}).status_code == status
