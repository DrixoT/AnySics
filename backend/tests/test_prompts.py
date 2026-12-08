import json
import logging
from pathlib import Path
from types import SimpleNamespace

import pytest

from app import llm
from app.encode import physical_scene
from app.schemas import Analysis, Finding, Scene
from app.solver import compare, solve

SCENES = Path(__file__).parents[2] / "scenes"


def load(name: str) -> Scene:
    return Scene.model_validate(json.loads((SCENES / name).read_text()))


class Recorder:
    """A stand-in Anthropic client that records each request and answers as Claude Sonnet 5.5 does with a JSON
    output format: a thinking block (empty at the default display), then the JSON as text. No payload: thinking only."""

    def __init__(self, payload: dict | None, stop_reason: str = "end_turn"):
        self.calls: list[dict] = []
        self.payload, self.stop_reason = payload, stop_reason
        self.messages = self

    def create(self, **kwargs):
        self.calls.append(kwargs)
        content = [SimpleNamespace(type="thinking", thinking="", signature="sig")]
        if self.payload is not None:
            content.append(SimpleNamespace(type="text", text=json.dumps(self.payload)))
        return SimpleNamespace(content=content, stop_reason=self.stop_reason)


def walk(node):
    """Every schema node (dict) under node, node included."""
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for item in node:
            yield from walk(item)


def use(monkeypatch, recorder: Recorder) -> None:
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: recorder)


def test_analysis_prompt_states_the_frame_the_scene_is_sent_in(monkeypatch):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    recorder = Recorder(reference.model_dump())
    use(monkeypatch, recorder)

    answer = llm.analyze(scene, "sk-ant-test", reference)

    assert answer == reference
    call = recorder.calls[0]
    assert "y points UP" in call["system"]
    assert json.loads(call["messages"][0]["content"]) == physical_scene(scene)
    assert call["output_config"] == {"format": llm.ANALYSIS_FORMAT}
    assert call["max_tokens"] >= 8000  # thinking is on by default on Claude Sonnet 5.5 and counts against max_tokens


def test_no_request_uses_what_claude_sonnet_5_5_rejects(monkeypatch):
    """A tool_choice of "tool" or "any" is a 400 on this model: that is what broke Analyze with a real key."""
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    findings = compare(reference, [])
    recorder = Recorder(reference.model_dump())
    use(monkeypatch, recorder)
    llm.analyze(scene, "sk-ant-test", reference)
    recorder.payload = {"hints": [{"question": "Which way does it pull?", "explanation": "It pulls along the rope."} for _ in findings]}
    llm.phrase(findings, reference, scene, "sk-ant-test")

    assert len(recorder.calls) == 2
    for call in recorder.calls:
        assert call.get("tool_choice", {"type": "auto"})["type"] in ("auto", "none")
        assert not {"temperature", "top_p", "top_k", "output_format"} & set(call)
        assert call.get("thinking", {}).get("type") not in ("disabled", "enabled")
        assert call["messages"][-1]["role"] == "user"  # no assistant prefill
    assert recorder.calls[1]["output_config"] == {"effort": "low", "format": llm.HINT_FORMAT}


@pytest.mark.parametrize("fmt", [llm.ANALYSIS_FORMAT, llm.HINT_FORMAT], ids=["analysis", "hints"])
def test_answer_formats_fit_what_structured_outputs_accept(fmt):
    assert fmt["type"] == "json_schema"
    nodes = list(walk(fmt["schema"]))
    objects = [node for node in nodes if node.get("type") == "object"]
    assert objects and all(node.get("additionalProperties") is False for node in objects)
    # Every field required: no optional parameters (the API allows 24 across a request) and so no field left to a default.
    assert all(node["required"] == list(node["properties"]) for node in objects)
    assert sum("anyOf" in node for node in nodes) <= 16
    unsupported = {"minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength",
                   "maxItems", "uniqueItems", "oneOf", "not", "patternProperties"}
    assert not [key for node in nodes for key in node if key in unsupported]
    # A default would reach the model as a hint in a description, such as "{default: static}" for the regime.
    assert "default" not in json.dumps(fmt["schema"])


def test_the_answer_is_read_after_thinking_and_enum_case_does_not_matter(monkeypatch):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    answer = reference.model_dump()
    answer["regime"] = "Moving"
    answer["forces"] = [{**force, "type": force["type"].capitalize()} for force in answer["forces"]]
    use(monkeypatch, Recorder(answer))

    assert llm.analyze(scene, "sk-ant-test", reference) == reference


def test_an_answer_cut_short_names_its_stop_reason(monkeypatch):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    use(monkeypatch, Recorder(None, stop_reason="max_tokens"))

    with pytest.raises(ValueError, match="max_tokens"):
        llm.analyze(scene, "sk-ant-test", reference)


def test_the_scene_sent_for_analysis_does_not_carry_the_screen_frame(monkeypatch):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    recorder = Recorder(reference.model_dump())
    use(monkeypatch, recorder)

    llm.analyze(scene, "sk-ant-test", reference)

    sent = recorder.calls[0]["messages"][0]["content"]
    # The old prompt said y points up while the numbers it sent were screen pixels (y down): b2 sat at y = 390.
    assert "390" not in sent and "733" not in sent
    assert "points up," not in recorder.calls[0]["system"]


def test_analysis_prompt_explains_every_field_the_answer_must_fill():
    fields = set(Analysis.model_fields) - {"supported", "reason"}
    missing = {name for name in fields if name not in llm.ANALYSIS_SYSTEM}
    assert not missing
    for force_kind in ("gravity", "normal", "friction", "tension", "applied"):
        assert force_kind in llm.ANALYSIS_SYSTEM
    for agent in ('"earth"', '"hand"', "surface id", "rope id"):
        assert agent in llm.ANALYSIS_SYSTEM


def test_hint_request_carries_the_scene_the_correct_forces_and_the_findings():
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    findings = compare(reference, [])
    assert findings

    body = json.loads(llm.hint_request(findings, reference, scene))

    assert body["scene"] == physical_scene(scene)
    assert body["findings"] == [f.model_dump() for f in findings]
    assert {(f["bodyId"], f["type"]) for f in body["correctForces"]} == {(f.bodyId, f.type) for f in reference.forces}
    normal = next(f for f in body["correctForces"] if f["bodyId"] == "b1" and f["type"] == "normal")
    assert normal["magnitudeN"] == pytest.approx(2 * 9.8 * 0.8660254, abs=1e-3)


def test_hint_phrasing_receives_that_request_and_keeps_the_findings_order(monkeypatch):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    findings = compare(reference, [])
    recorder = Recorder({"hints": [
        {"question": f"Question {i}?", "explanation": f"Explanation {i}."} for i, _ in enumerate(findings)
    ]})
    use(monkeypatch, recorder)

    hints = llm.phrase(findings, reference, scene, "sk-ant-test")

    assert [h["question"] for h in hints] == [f"Question {i}?" for i in range(len(findings))]
    call = recorder.calls[0]
    assert json.loads(call["messages"][0]["content"]) == json.loads(llm.hint_request(findings, reference, scene))
    assert "never as an angle in degrees" in call["system"]


def test_findings_are_still_decided_by_the_solver_not_the_model(monkeypatch, caplog):
    scene = load("03-incline-hanging.json")
    reference = solve(scene)
    findings: list[Finding] = compare(reference, [])
    recorder = Recorder({"hints": []})  # wrong length, so the templates answer instead
    use(monkeypatch, recorder)

    with caplog.at_level(logging.WARNING, logger="app.llm"):
        hints = llm.phrase(findings, reference, scene, "sk-ant-test")

    assert len(hints) == len(findings)
    assert hints[0]["question"] == "Is anything else pushing or pulling on this block?"
    assert "fell back to templates" in caplog.text  # a silent fallback hid the forced tool use failure


def test_the_analysis_prompt_says_how_a_round_body_rolls():
    assert "shape ball, cylinder or ring" in llm.ANALYSIS_SYSTEM and "k m a" in llm.ANALYSIS_SYSTEM
    assert "(a round body that rolls is moving)" in llm.ANALYSIS_SYSTEM


def test_the_analysis_prompt_says_how_a_pulley_with_mass_turns():
    assert "massless unless it has massKg" in llm.ANALYSIS_SYSTEM and "1/2 M a" in llm.ANALYSIS_SYSTEM
    assert "on the side of the first block it joins" in llm.ANALYSIS_SYSTEM


def test_the_analysis_prompt_says_how_a_rope_tied_to_a_post_pulls():
    assert "tethers (a massless rope that ties a block to a fixed post" in llm.ANALYSIS_SYSTEM
    assert "never pushes, and is slack" in llm.ANALYSIS_SYSTEM and "only what friction cannot hold" in llm.ANALYSIS_SYSTEM
    assert "exertedBy the rope id or the tether id" in llm.ANALYSIS_SYSTEM
