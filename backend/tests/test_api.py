import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import llm, main
from app.log import Event
from app.schemas import Scene
from app.solver import solve

PRESET = json.loads((Path(__file__).parents[2] / "scenes" / "03-incline-hanging.json").read_text())


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ANYSICS_LLM", "stub")
    monkeypatch.setenv("ANYSICS_DB", f"sqlite:///{tmp_path / 'test.db'}")
    with TestClient(main.app) as test_client:
        yield test_client


def rows():
    with Session(main.engine) as session:
        return session.exec(select(Event)).all()


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_key_check_stub_and_empty(client):
    assert client.post("/api/key/check", headers={"X-Anthropic-Key": "anything"}).json() == {"ok": True}
    assert client.post("/api/key/check").status_code == 401


def test_analyze_stub_and_logs(client):
    response = client.post("/api/analyze", json={"scene": PRESET})
    assert response.status_code == 200
    assert response.json()["answer"]["regime"] == "moving"
    assert response.json()["answer"]["acceleration"] == pytest.approx(2.90, abs=0.02)
    assert [event.kind for event in rows()] == ["analyze"]


def test_analyze_requires_key_outside_stub(client, monkeypatch):
    monkeypatch.setenv("ANYSICS_LLM", "real")
    response = client.post("/api/analyze", json={"scene": PRESET})
    assert response.status_code == 401
    assert response.json() == {"detail": "Add your Anthropic key to continue."}


def test_invalid_scene_is_422(client):
    response = client.post("/api/analyze", json={"scene": {"bodies": []}})
    assert response.status_code == 422


def test_unsupported_scene_returns_reference(client):
    unsupported = {"version": 1, "g": 9.8, "surfaces": [], "bodies": [], "pulleys": [], "ropes": [], "appliedForces": []}
    response = client.post("/api/analyze", json={"scene": unsupported})
    assert response.status_code == 200
    assert response.json()["answer"]["supported"] is False
    assert len(rows()) == 1 and rows()[0].kind == "analyze"


def test_check_motion_finding_and_logs(client):
    reference = solve(Scene.model_validate(PRESET))
    forces = [{"id": f"f{i}", **force.model_dump(exclude={"regime"})} for i, force in enumerate(reference.forces)]
    forces.append({"id": "motion", "bodyId": "b1", "type": "motion", "exertedBy": "b1", "angleDeg": 30})
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": forces})
    assert response.status_code == 200
    findings = response.json()["findings"]
    assert len(findings) == 1 and findings[0]["kind"] == "extra"
    assert findings[0]["question"]
    assert len(rows()) == 1 and rows()[0].kind == "check"


def test_client_events_insert_rows(client):
    response = client.post("/api/events", json=[{"ts": 12.5, "sessionId": "s1", "kind": "draw", "payload": {"x": 2}}])
    assert response.status_code == 204
    assert rows()[0].payload == {"x": 2}


def test_malformed_llm_answer_is_502(client, monkeypatch):
    class Messages:
        def create(self, **kwargs):
            return type("Response", (), {"content": []})()

    class Client:
        messages = Messages()

    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: Client())
    response = client.post("/api/analyze", json={"scene": PRESET}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 502
    assert response.json() == {"detail": "The AI answer was malformed. Try again."}
