import json
from pathlib import Path

import anthropic
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import llm, main
from app.log import Event
from app.schemas import Scene
from app.solver import solve

PRESET = json.loads((Path(__file__).parents[2] / "scenes" / "03-incline-hanging.json").read_text())
SPRING_PRESET = json.loads((Path(__file__).parents[2] / "scenes" / "07-spring-flat.json").read_text())


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ANYSICS_LLM", "stub")
    monkeypatch.delenv("ANYSICS_ANTHROPIC_KEY", raising=False)
    monkeypatch.setenv("ANYSICS_DB", f"sqlite:///{tmp_path / 'test.db'}")
    with TestClient(main.app) as test_client:
        yield test_client


def rows():
    with Session(main.engine) as session:
        return session.exec(select(Event)).all()


def accelerations(reference, extra: float = 0) -> list[dict]:
    """The student's `a` arrow on each body that accelerates: the right way, its size off by `extra` m/s²."""
    return [{"id": f"a-{motion.bodyId}", "bodyId": motion.bodyId, "type": "acceleration", "exertedBy": "", "angleDeg": motion.directionDeg,
             "magnitude": (motion.acceleration if motion.acceleration is not None else reference.acceleration) + extra} for motion in reference.motion]


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_event_count_stub_only(client, monkeypatch):
    assert client.get("/api/events/count").json() == {"count": 0}
    client.post("/api/events", json=[{"ts": 1.0, "sessionId": "test", "kind": "mode", "payload": {"mode": "build"}}])
    assert client.get("/api/events/count").json() == {"count": 1}
    monkeypatch.setenv("ANYSICS_LLM", "real")
    assert client.get("/api/events/count").status_code == 404


def test_key_check_stub_and_empty(client):
    assert client.post("/api/key/check", headers={"X-Anthropic-Key": "anything"}).json() == {"ok": True}
    assert client.post("/api/key/check").status_code == 401


def test_analyze_stub_and_logs(client):
    response = client.post("/api/analyze", json={"scene": PRESET})
    assert response.status_code == 200
    assert response.json()["answer"]["regime"] == "moving"
    assert response.json()["answer"]["acceleration"] == pytest.approx(2.90, abs=0.02)
    assert [event.kind for event in rows()] == ["analyze"]


def test_analyze_stretched_spring_stub(client):
    response = client.post("/api/analyze", json={"scene": SPRING_PRESET})
    assert response.status_code == 200
    answer = response.json()["answer"]
    assert answer["supported"] and answer["regime"] == "moving"
    # Preset 7 by hand: k·x = 10 N/m × 1.00 m = 10 N toward the post, f = 0.10 × 9.8 = 0.98 N, a = (10 − 0.98)/1.0.
    assert any(force["type"] == "spring" and force["magnitude"] == pytest.approx(10) and force["angleDeg"] == 180 for force in answer["forces"])
    assert answer["acceleration"] == pytest.approx(9.02)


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
    forces = [{"id": f"f{i}", **force.model_dump(exclude={"regime", "optional"})} for i, force in enumerate(reference.forces)] + accelerations(reference)
    forces.append({"id": "motion", "bodyId": "b1", "type": "motion", "exertedBy": "b1", "angleDeg": 30})
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": forces})
    assert response.status_code == 200
    findings = response.json()["findings"]
    assert len(findings) == 1 and findings[0]["kind"] == "extra"
    assert findings[0]["question"]
    assert len(rows()) == 1 and rows()[0].kind == "check"


def test_check_stretched_spring_reports_missing_spring(client):
    response = client.post("/api/check", json={"scene": SPRING_PRESET, "studentForces": []})
    assert response.status_code == 200
    spring = next(item for item in response.json()["findings"] if item["forceType"] == "spring")
    assert spring["kind"] == "missing"


def test_check_unsupported_scene_returns_reason(client):
    unsupported = {"version": 1, "g": 9.8, "surfaces": [], "bodies": [], "pulleys": [], "ropes": [], "appliedForces": []}
    response = client.post("/api/check", json={"scene": unsupported, "studentForces": []})
    assert response.status_code == 200
    assert response.json()["supported"] is False
    assert response.json()["reason"] == response.json()["reference"]["reason"]
    assert response.json()["findings"] == []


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


def test_real_hints_use_llm_phrasing_and_valid_message(client, monkeypatch):
    calls = []

    class Messages:
        def create(self, **kwargs):
            calls.append(kwargs)
            hints = {"hints": [{"question": "Does another force act?", "explanation": "The normal force acts here."} for _ in json.loads(kwargs["messages"][0]["content"])["findings"]]}
            return type("Response", (), {"stop_reason": "end_turn", "content": [
                type("Block", (), {"type": "thinking", "thinking": "", "signature": "sig"})(),
                type("Block", (), {"type": "text", "text": json.dumps(hints)})(),
            ]})()

    class Client:
        messages = Messages()

    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: Client())
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": []}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 200
    assert response.json()["findings"][0]["question"] == "Does another force act?"
    message_content = calls[0]["messages"][0]["content"]
    assert isinstance(message_content, str) or (
        isinstance(message_content, list) and all(block.get("type") == "text" and isinstance(block.get("text"), str) for block in message_content)
    )


def test_real_hint_client_failure_uses_templates(client, monkeypatch):
    class Messages:
        def create(self, **kwargs):
            raise RuntimeError("offline")

    class Client:
        messages = Messages()

    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: Client())
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": []}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 200
    assert response.json()["findings"][0]["question"] == "What pulls on every object with mass, this block included?"


def test_real_key_check_authentication_error_is_401(client, monkeypatch):
    def rejected(*args, **kwargs):
        raise anthropic.AuthenticationError("rejected", response=httpx.Response(401, request=httpx.Request("GET", "https://api.anthropic.com")), body=None)
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", rejected)
    response = client.post("/api/key/check", headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 401
    assert response.json() == {"detail": "Anthropic didn't accept that key, so copy it again in full or make a new one in Console."}
    malformed = client.post("/api/key/check", headers={"X-Anthropic-Key": "not-a-key"})
    assert malformed.json() == {"detail": "That key was rejected. Paste a key that starts with sk-ant."}
    assert client.post("/api/key/check").json() == {"detail": "Add your Anthropic key to continue."}


def test_real_key_check_api_error_is_502(client, monkeypatch):
    def unreachable(*args, **kwargs):
        raise anthropic.APIConnectionError(request=httpx.Request("GET", "https://api.anthropic.com"))
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", unreachable)
    assert client.post("/api/key/check", headers={"X-Anthropic-Key": "sk-ant-test"}).status_code == 502


def test_wrong_agent_template_maps_scene_surface_id(client):
    scene = Scene.model_validate(PRESET)
    reference = solve(scene)
    surface_force = next(force for force in reference.forces if force.exertedBy in {surface.id for surface in scene.surfaces})
    students = [
        {"id": f"f{i}", **(force.model_dump(exclude={"regime", "optional"}) | ({"exertedBy": "hand"} if force.type == surface_force.type and force.bodyId == surface_force.bodyId else {}))}
        for i, force in enumerate(reference.forces)
    ]
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": students})
    wrong_agent = next(item for item in response.json()["findings"] if item["kind"] == "wrong_agent")
    assert "exerted by the surface" in wrong_agent["explanation"]


def test_analyze_authentication_error_is_401(client, monkeypatch):
    def rejected(*args):
        response = httpx.Response(401, request=httpx.Request("POST", "https://api.anthropic.com"))
        raise anthropic.AuthenticationError("rejected", response=response, body=None)

    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "analyze", rejected)
    response = client.post("/api/analyze", json={"scene": PRESET}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 401
    assert response.json() == {"detail": "Anthropic didn't accept that key, so copy it again in full or make a new one in Console."}


def test_analyze_unreachable_error_is_502(client, monkeypatch):
    def unreachable(*args):
        raise anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com"))

    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "analyze", unreachable)
    response = client.post("/api/analyze", json={"scene": PRESET}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 502
    assert response.json() == {"detail": "Anthropic could not be reached. Try again in a moment."}


LIFTED = {"version": 2, "g": 9.8, "surfaces": [{"id": "s1", "x": 0, "y": 0, "length": 500, "angleDeg": 0, "muS": 0.5, "muK": 0.4}],
          "bodies": [{"id": "a", "label": "A", "mass": 1, "surfaceId": "s1", "s": 0.5, "x": 0, "y": 0}],
          "pulleys": [], "ropes": [], "appliedForces": [{"id": "push", "bodyId": "a", "magnitude": 20, "angleDeg": 90}]}


def answering(payloads):
    """A stand-in client that answers each request with the next payload, as JSON text after a thinking block."""
    calls = []

    class Messages:
        def create(self, **kwargs):
            calls.append(kwargs)
            payload = payloads[min(len(calls), len(payloads)) - 1]
            if isinstance(payload, Exception):
                raise payload
            return type("Response", (), {"stop_reason": "end_turn", "content": [
                type("Block", (), {"type": "thinking", "thinking": "", "signature": "sig"})(),
                type("Block", (), {"type": "text", "text": json.dumps(payload)})(),
            ]})()

    class Client:
        messages = Messages()

    return Client(), calls


def test_check_gives_one_line_of_advice_and_says_the_solver_judged(client):
    response = client.post("/api/check", json={"scene": PRESET, "studentForces": []})
    body = response.json()
    assert body["judge"] == "solver" and body["supported"] is True
    assert body["advice"].startswith("Start with the force every object with mass feels")
    assert rows()[0].payload["advice"] == body["advice"]


def test_the_forces_step_judges_directions_and_leaves_sizes_to_the_sizes_step(client):
    reference = solve(Scene.model_validate(PRESET))
    oversized = [{"id": f"f{i}", **force.model_dump(exclude={"regime", "optional"}), "magnitude": force.magnitude + 7} for i, force in enumerate(reference.forces)] \
        + accelerations(reference, 2)
    drawing = client.post("/api/check", json={"scene": PRESET, "studentForces": oversized, "step": "forces"}).json()
    assert drawing["findings"] == []
    assert drawing["advice"].startswith("Every arrow is right") and "Sizes" in drawing["advice"]
    assert rows()[-1].payload["step"] == "forces"
    sizing = client.post("/api/check", json={"scene": PRESET, "studentForces": oversized, "step": "sizes"}).json()
    assert {finding["kind"] for finding in sizing["findings"]} == {"wrong_magnitude"}
    # Without a step, a check judges sizes as before.
    assert client.post("/api/check", json={"scene": PRESET, "studentForces": oversized}).json()["findings"] == sizing["findings"]
    # Taking the axes judges the forces as drawing them does: the sizes stay the Sizes step's.
    assert client.post("/api/check", json={"scene": PRESET, "studentForces": oversized, "step": "axes"}).json()["findings"] == []
    # Where the student says a force acts travels with it.
    placed = [{**oversized[0], "at": {"x": 0, "y": 28}}]
    assert client.post("/api/check", json={"scene": PRESET, "studentForces": placed, "step": "forces"}).status_code == 200


def test_a_scene_the_solver_cannot_settle_is_checked_by_the_ai_with_a_key(client, monkeypatch):
    answer = {"supported": True, "reason": None, "drive": 0, "maxStaticFriction": 0, "regime": "moving", "acceleration": 10.2,
              "tension": None, "hint": "The push beats the weight.", "motion": [{"bodyId": "a", "directionDeg": 90, "acceleration": 10.2}],
              "forces": [{"bodyId": "a", "type": "gravity", "magnitude": 9.8, "angleDeg": 270, "exertedBy": "earth", "regime": None, "optional": False},
                         {"bodyId": "a", "type": "applied", "magnitude": 20, "angleDeg": 90, "exertedBy": "hand", "regime": None, "optional": False}]}
    fake, calls = answering([answer, RuntimeError("no hints today")])
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: fake)
    drawn = [{"id": "w", "bodyId": "a", "type": "gravity", "exertedBy": "earth", "angleDeg": 270, "magnitude": 3},
             {"id": "n", "bodyId": "a", "type": "normal", "exertedBy": "s1", "angleDeg": 90}]

    body = client.post("/api/check", json={"scene": LIFTED, "studentForces": drawn}, headers={"X-Anthropic-Key": "sk-ant-test"}).json()

    assert body["supported"] is True and body["judge"] == "ai"
    # The AI's numbers are not checked, so a weight of the wrong size passes; the normal force is extra, the push missing,
    # and so is the block's acceleration up, which the AI's motion gives.
    assert sorted((row["kind"], row["forceType"]) for row in body["findings"]) == [("extra", "normal"), ("missing", "acceleration"), ("missing", "applied")]
    assert body["advice"].startswith(main.AI_CHECKED)
    assert len(calls) == 2 and calls[0]["system"] == llm.UNSOLVED_SYSTEM
    assert rows()[-1].payload["judge"] == "ai"


def test_without_a_key_or_an_answer_the_solver_reason_stands(client, monkeypatch):
    fake, calls = answering([RuntimeError("offline")])
    monkeypatch.setattr(llm, "client_for_key", lambda key: fake)
    body = client.post("/api/check", json={"scene": LIFTED, "studentForces": []}).json()
    assert body["supported"] is False and body["judge"] is None and body["advice"] is None
    assert body["reason"] == "The push lifts the block off the surface, so make it smaller or aim it lower."
    assert calls == []  # no key, and the stub besides
    monkeypatch.setenv("ANYSICS_LLM", "real")
    body = client.post("/api/check", json={"scene": LIFTED, "studentForces": []}, headers={"X-Anthropic-Key": "sk-ant-test"}).json()
    assert body["supported"] is False and body["reason"].startswith("The push lifts the block off")
    assert len(calls) == 1
