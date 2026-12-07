import json
import logging
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import describe, llm, main
from app.log import Event
from app.schemas import Scene, validate_scene
from app.drawn import Frame
from app.sketch import DrawnSketch, Sketch, read_back
from app.solver import solve

SCENES = Path(__file__).parents[2] / "scenes"
INCLINE = {
    "startsFrom": "nothing", "drawable": True, "reason": None, "g": 9.8,
    "surfaces": [{"id": "s1", "angleDeg": 30, "risesTo": "right", "muS": 0.4, "muK": 0.3, "blocks": ["A"], "joinsPrevious": False}],
    "blocks": [{"label": "A", "massKg": 2, "on": "s1", "onBlock": None, "muS": None, "muK": None},
               {"label": "B", "massKg": 3, "on": None, "onBlock": None, "muS": None, "muK": None}],
    "pulleys": [{"id": "p1", "surface": "s1", "end": "top"}],
    "ropes": [{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    "touching": [], "pushes": [], "springs": [],
    "notes": [{"kind": "assumed", "about": "s1", "text": "Only μk is given, so μs is taken as 0.4."}],
}


class Recorder:
    """A stand-in Anthropic client answering, call after call, with the queued payloads (as Claude Sonnet 5.5 does: a
    thinking block, then the answer as text)."""

    def __init__(self, *payloads):
        self.calls: list[dict] = []
        self.payloads = list(payloads)
        self.messages = self

    def create(self, **kwargs):
        self.calls.append(kwargs)
        payload = self.payloads.pop(0)
        text = payload if isinstance(payload, str) else json.dumps(payload)
        return SimpleNamespace(content=[SimpleNamespace(type="thinking", thinking="", signature="sig"), SimpleNamespace(type="text", text=text)], stop_reason="end_turn")


def use(monkeypatch, recorder: Recorder) -> None:
    monkeypatch.setenv("ANYSICS_LLM", "real")
    monkeypatch.setattr(llm, "client_for_key", lambda key: recorder)


def walk(node):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for item in node:
            yield from walk(item)


@pytest.mark.parametrize(("system", "model"), [(describe.SKETCH_SYSTEM, Sketch), (describe.DRAWING_SYSTEM, DrawnSketch)])
def test_the_prompt_ends_with_the_schema_of_the_answer(system, model):
    # A structured output of this schema is refused ("The compiled grammar is too large"), so the prompt carries it.
    assert system.startswith(describe.DESCRIBE_SYSTEM)
    schema = json.loads(system.rsplit("\n", 1)[1])
    assert list(schema["properties"]) == list(model.model_fields)
    nodes = list(walk(schema))
    objects = [node for node in nodes if node.get("type") == "object"]
    assert objects and all(node["required"] == list(node["properties"]) for node in objects)
    assert not [node for node in nodes if isinstance(node.get("title"), str) or "default" in node]
    assert "—" not in system and "–" not in system


def test_the_prompt_explains_every_field_of_the_sketch():
    fields = set(Sketch.model_fields)
    fields |= set(DrawnSketch.model_fields)
    for model in ("SketchSurface", "SketchBlock", "SketchPulley", "SketchRope", "SketchTouch", "SketchPush", "SketchSpring", "SketchTether", "SketchNote",
                  "DrawnPlace", "DrawnPoint"):
        fields |= set(getattr(__import__("app.sketch", fromlist=[model]), model).model_fields)
    missing = {name for name in fields if name not in describe.DESCRIBE_SYSTEM}
    assert not missing
    # Its example sketches are sketches.
    for line in describe.DESCRIBE_SYSTEM.split("Sketch: ")[1:]:
        Sketch.model_validate_json(line.split("\n")[0])
    assert "—" not in describe.DESCRIBE_SYSTEM and "–" not in describe.DESCRIBE_SYSTEM


def test_a_description_is_sketched_by_the_ai_and_laid_out_by_anysics(monkeypatch):
    recorder = Recorder(INCLINE)
    use(monkeypatch, recorder)

    result = describe.describe("A 2 kg block on a 30° incline, μk 0.3, tied over a pulley at the top to a 3 kg mass.", None, "sk-ant-test")

    assert result.drawable and result.attempts == 1
    assert validate_scene(result.scene) == []
    assert solve(result.scene).acceleration == pytest.approx(2.90, abs=0.01)
    assert [(note.kind, note.elementId) for note in result.notes] == [("assumed", "s1")]
    call = recorder.calls[0]
    assert call["model"] == llm.MODEL and call["system"] == describe.SKETCH_SYSTEM
    assert call["output_config"] == {"effort": describe.DESCRIBE_EFFORT}
    assert call["max_tokens"] >= 8000  # thinking counts against max_tokens
    assert json.loads(call["messages"][0]["content"]) == {"text": "A 2 kg block on a 30° incline, μk 0.3, tied over a pulley at the top to a 3 kg mass.", "currentSketch": None}
    assert not {"tool_choice", "temperature", "top_p", "top_k"} & set(call)


def test_the_scene_on_the_board_goes_along_as_a_sketch_so_a_change_can_be_asked(monkeypatch):
    board = Scene.model_validate(json.loads((SCENES / "03-incline-hanging.json").read_text()))
    steeper = json.loads(json.dumps(INCLINE))
    steeper["startsFrom"] = "current"
    steeper["surfaces"][0]["angleDeg"] = 45
    recorder = Recorder(steeper)
    use(monkeypatch, recorder)

    result = describe.describe("Make the slope 45°.", board, "sk-ant-test")

    sent = json.loads(recorder.calls[0]["messages"][0]["content"])
    assert sent["currentSketch"] == read_back(board).model_dump()
    assert result.startsFrom == "current" and result.scene.surfaces[0].angleDeg == 45


def test_enum_case_from_the_ai_does_not_matter(monkeypatch):
    shouty = json.loads(json.dumps(INCLINE))
    shouty["surfaces"][0]["risesTo"] = "Right"
    shouty["surfaces"][0]["blocks"] = ["a"]
    shouty["blocks"][0]["label"], shouty["blocks"][1]["label"] = "a", "b"
    shouty["pulleys"][0]["end"] = "Top"
    shouty["ropes"][0]["blocks"] = ["a", "b"]
    shouty["notes"][0]["kind"] = "Assumed"
    use(monkeypatch, Recorder(shouty))

    result = describe.describe("incline", None, "sk-ant-test")

    assert result.drawable and len(result.scene.bodies) == 2 and result.scene.bodies[1].surfaceId is None


def test_a_sketch_that_cannot_be_drawn_goes_back_to_the_ai_once_with_its_problems(monkeypatch):
    broken = json.loads(json.dumps(INCLINE))
    broken["ropes"][0]["pulley"] = None  # a block on a surface tied straight to a hanging block
    recorder = Recorder(broken, INCLINE)
    use(monkeypatch, recorder)

    result = describe.describe("incline and hanging mass", None, "sk-ant-test")

    assert result.attempts == 2 and validate_scene(result.scene) == []
    second = json.loads(recorder.calls[1]["messages"][0]["content"])
    assert second["previousSketch"] == broken
    assert any("pulley" in problem for problem in second["problems"])


def test_what_is_still_wrong_after_the_second_try_is_left_out_and_said(monkeypatch, caplog):
    broken = json.loads(json.dumps(INCLINE))
    broken["ropes"][0]["pulley"] = None
    use(monkeypatch, Recorder(broken, broken))

    with caplog.at_level(logging.WARNING, logger="app.describe"):
        result = describe.describe("incline and hanging mass", None, "sk-ant-test")

    assert result.drawable and validate_scene(result.scene) == []
    assert result.scene.ropes == []
    assert any(note.kind == "left out" and "pulley" in note.text for note in result.notes)
    assert "kept problems" in caplog.text


def test_a_text_that_is_not_a_situation_is_not_drawn(monkeypatch):
    nothing = {**INCLINE, "drawable": False, "reason": "This is not a mechanics situation.", "surfaces": [], "blocks": [],
               "pulleys": [], "ropes": [], "notes": []}
    use(monkeypatch, Recorder(nothing))

    result = describe.describe("What is the capital of France?", None, "sk-ant-test")

    assert not result.drawable and result.scene is None and result.reason == "This is not a mechanics situation."


def test_a_sketch_wrapped_in_words_or_a_code_fence_is_still_read(monkeypatch):
    use(monkeypatch, Recorder("Here is the sketch {as asked}:\n```json\n" + json.dumps(INCLINE, indent=2) + "\n```\nDone."))

    result = describe.describe("incline and hanging mass", None, "sk-ant-test")

    assert result.drawable and result.attempts == 1 and validate_scene(result.scene) == []


def test_a_reply_without_a_sketch_is_asked_again_once(monkeypatch):
    recorder = Recorder("I would draw an incline with a pulley.", INCLINE)
    use(monkeypatch, recorder)

    result = describe.describe("incline and hanging mass", None, "sk-ant-test")

    assert result.drawable and result.attempts == 2
    second = json.loads(recorder.calls[1]["messages"][0]["content"])
    assert second["problems"] == [describe.NOT_JSON] and "previousSketch" not in second


def test_an_answer_that_is_not_a_sketch_twice_is_an_error(monkeypatch):
    use(monkeypatch, Recorder({"surfaces": "none"}, {"surfaces": "none"}))
    with pytest.raises(describe.DescribeError):
        describe.describe("incline", None, "sk-ant-test")


def test_scenes_analyze_cannot_solve_yet_are_drawn_with_a_note(monkeypatch):
    two_on_a_spring = {**INCLINE, "surfaces": [{**INCLINE["surfaces"][0], "angleDeg": 0, "blocks": ["A", "B"]}],
                       "blocks": [{**INCLINE["blocks"][0]}, {**INCLINE["blocks"][1], "on": "s1"}], "pulleys": [],
                       "ropes": [{"id": "r1", "blocks": ["A", "B"], "pulley": None}],
                       "springs": [{"id": "k1", "block": "A", "kNPerM": 10, "anchor": "left", "restM": None, "stretchM": 0.5}], "notes": []}
    use(monkeypatch, Recorder(two_on_a_spring))

    result = describe.describe("two blocks and a spring", None, "sk-ant-test")

    assert result.drawable and not solve(result.scene).supported
    assert any(note.text.startswith("Analyze can't solve this yet") for note in result.notes)


# The route ----------------------------------------------------------------------------------------------------------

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


def test_stub_mode_reads_a_simple_description_and_logs_it(client):
    response = client.post("/api/describe", json={"text": "A 5 kg block on a 30° incline with μk = 0.2 is tied over a pulley at the top to a hanging 3 kg mass."})
    assert response.status_code == 200
    body = response.json()
    scene = Scene.model_validate(body["scene"])
    assert body["drawable"] and validate_scene(scene) == []
    assert [body.mass for body in scene.bodies] == [5, 3]
    assert scene.surfaces[0].angleDeg == 30 and (scene.surfaces[0].muS, scene.surfaces[0].muK) == (0.2, 0.2)
    assert body["notes"][0]["text"].startswith("Read without the AI")
    [event] = rows()
    assert event.kind == "describe" and event.payload["text"].startswith("A 5 kg block") and event.payload["drawable"]


def test_stub_mode_reads_a_block_held_against_a_wall(client):
    body = client.post("/api/describe", json={"text": "A 2 kg book is pressed against a wall by a horizontal 40 N force, with μs = 0.6 and μk = 0.4."}).json()
    scene = Scene.model_validate(body["scene"])
    assert body["drawable"] and validate_scene(scene) == []
    assert scene.surfaces[0].angleDeg == 90 and scene.appliedForces[0].angleDeg == 0
    assert solve(scene).regime == "static"


def test_stub_mode_reads_a_ball_rolling_down_a_ramp(client):
    body = client.post("/api/describe", json={"text": "A 1.5 kg solid ball rolls down a 25° ramp with a coefficient of friction of 0.4."}).json()
    scene = Scene.model_validate(body["scene"])
    assert body["drawable"] and validate_scene(scene) == []
    assert scene.bodies[0].shape == "ball"
    assert "The ball is A." in [note["text"] for note in body["notes"]]
    assert solve(scene).hint.startswith("Friction gives the ball")


@pytest.mark.parametrize("text", [
    "Two blocks of 3 kg and 5 kg hang over a pulley that is a uniform disc of mass 2 kg.",
    "A 3 kg and a 5 kg mass hang from a 2 kg pulley.",
    "A pulley (M = 2 kg) holds a 3 kg block and a 5 kg block.",
])
def test_stub_mode_reads_a_pulley_with_mass_apart_from_the_blocks(client, text):
    body = client.post("/api/describe", json={"text": text}).json()
    scene = Scene.model_validate(body["scene"])
    assert body["drawable"] and validate_scene(scene) == []
    assert [b.mass for b in scene.bodies] == [3, 5] and [b.shape for b in scene.bodies] == ["block", "block"]
    assert [p.mass for p in scene.pulleys] == [2]
    assert solve(scene).acceleration == pytest.approx(9.8 * 2 / 9, abs=1e-3)


def test_stub_mode_never_takes_a_hanging_block_s_mass_for_the_pulley_s(client):
    body = client.post("/api/describe", json={"text": "A 4 kg block on a table is tied over a pulley to a hanging block of mass 2 kg."}).json()
    scene = Scene.model_validate(body["scene"])
    assert [b.mass for b in scene.bodies] == [4, 2] and [p.mass for p in scene.pulleys] == [0]


def test_stub_mode_says_plainly_what_it_cannot_read(client):
    body = client.post("/api/describe", json={"text": "Explain Newton's third law."}).json()
    assert body == {"drawable": False, "reason": body["reason"], "scene": None, "notes": [], "startsFrom": "nothing"}
    assert "stub mode" in body["reason"].lower()


@pytest.mark.parametrize("text, message", [("   ", "Describe the situation"), ("x" * 2001, "under 2000 characters")])
def test_an_empty_or_long_description_is_refused_with_a_line_for_the_student(client, text, message):
    response = client.post("/api/describe", json={"text": text})
    assert response.status_code == 422 and message in response.json()["detail"]


def test_an_unreadable_board_is_ignored(client):
    response = client.post("/api/describe", json={"text": "A ball is dropped.", "scene": {"bodies": "?"}})
    assert response.status_code == 200 and response.json()["drawable"]


def test_without_a_key_the_ai_path_asks_for_one(client, monkeypatch):
    monkeypatch.setenv("ANYSICS_LLM", "real")
    response = client.post("/api/describe", json={"text": "A ball is dropped."})
    assert response.status_code == 401 and response.json()["detail"] == "Add your Anthropic key to continue."


def test_a_malformed_ai_answer_is_a_502_with_a_line_for_the_student(client, monkeypatch):
    use(monkeypatch, Recorder("not json", "still not json"))
    response = client.post("/api/describe", json={"text": "A ball is dropped."}, headers={"X-Anthropic-Key": "sk-ant-test"})
    assert response.status_code == 502 and "malformed" in response.json()["detail"]


# Drawings -----------------------------------------------------------------------------------------------------------

PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


def test_a_drawing_goes_to_the_ai_as_an_image_with_the_caption_and_without_the_board(monkeypatch):
    recorder = Recorder(INCLINE)
    use(monkeypatch, recorder)
    board = Scene.model_validate(json.loads((SCENES / "03-incline-hanging.json").read_text()))

    labels = [{"text": " 30° ", "x": 120.4, "y": 300}, {"text": "", "x": 1, "y": 1}, "junk"]
    wobbly = [[10, 300], [100.4, 299], [200, 301.2], [300, 300]]
    result = describe.describe("A is 2 kg", board, "sk-ant-test", image=describe.read_image(PNG), labels=labels, strokes=[wobbly, "junk"])

    assert result.drawable
    call = recorder.calls[0]
    [image, text] = call["messages"][0]["content"]
    assert image == {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": PNG.split(",", 1)[1]}}
    # The strokes go along cut down to the points that shape them, and the image's size from its header.
    assert json.loads(text["text"]) == {"text": "A is 2 kg", "currentSketch": None, "labels": [{"text": "30°", "x": 120, "y": 300}],
                                        "imageSize": [1, 1], "strokes": [[[10, 300], [300, 300]]]}
    assert call["system"] == describe.DRAWING_SYSTEM and call["output_config"] == {"effort": describe.DESCRIBE_EFFORT}
    assert "Drawings." in describe.DESCRIBE_SYSTEM


def test_a_drawing_is_built_where_the_ai_says_each_element_was_drawn(monkeypatch):
    # The image sits on the board at (40, 20), at 2 pixels per world unit.
    drawn = {**INCLINE, "drawn": [{"of": "s1", "points": [{"x": 100, "y": 900}, {"x": 966, "y": 400}]},
                                  {"of": "A", "points": [{"x": 500, "y": 600}]},
                                  {"of": "p1", "points": [{"x": 980, "y": 390}]},
                                  {"of": "b", "points": [{"x": 1030, "y": 700}]}]}
    recorder = Recorder(drawn)
    use(monkeypatch, recorder)
    frame = Frame(left=40, top=20, scale=2, width=1200, height=1000)

    result = describe.describe("", None, "sk-ant-test", image=describe.read_image(PNG), frame=frame)

    scene = result.scene
    assert json.loads(recorder.calls[0]["messages"][0]["content"][1]["text"])["imageSize"] == [1200, 1000]
    assert validate_scene(scene) == [] and solve(scene).acceleration == pytest.approx(2.90, abs=0.01)
    [pulley] = scene.pulleys
    assert (pulley.x, pulley.y) == pytest.approx((40 + 980 / 2, 20 + 390 / 2), abs=8)
    hanging = next(body for body in scene.bodies if body.label == "B")
    assert hanging.y == pytest.approx(20 + 700 / 2) and hanging.x > pulley.x
    assert scene.surfaces[0].x == pytest.approx(40 + 100 / 2, abs=8)


def test_an_answer_without_drawn_places_is_still_drawn(monkeypatch):
    use(monkeypatch, Recorder(INCLINE))
    result = describe.describe("", None, "sk-ant-test", image=describe.read_image(PNG), frame=Frame(0, 0, 1, 900, 600))
    assert result.drawable and result.attempts == 1 and validate_scene(result.scene) == []


def test_a_second_try_on_a_drawing_sends_the_drawing_again(monkeypatch):
    broken = {**INCLINE, "ropes": [{"id": "r1", "blocks": ["A", "B"], "pulley": "p9"}]}
    recorder = Recorder(broken, INCLINE)
    use(monkeypatch, recorder)
    result = describe.describe("", None, "sk-ant-test", image=describe.read_image(PNG))
    assert result.attempts == 2
    assert recorder.calls[1]["messages"][0]["content"][0]["type"] == "image"


@pytest.mark.parametrize("data", ["data:image/gif;base64,R0lGOD", "data:image/png,plain", "data:image/png;base64,***"])
def test_a_drawing_that_is_not_a_readable_image_is_refused(data):
    with pytest.raises(ValueError):
        describe.read_image(data)


def test_stub_mode_reads_a_drawing_from_its_strokes_and_logs_it(client):
    table = [[100 + 40 * i, 300] for i in range(11)]
    block = [[225, 249], [275, 249], [275, 299], [225, 299], [225, 252]]
    push = [[276, 274], [300, 274], [330, 274], [360, 274], [350, 268]]
    frame = {"left": -50, "top": 100, "scale": 0.5, "width": 520, "height": 400}
    response = client.post("/api/describe", json={"text": "4 kg, 8 N", "image": PNG, "strokes": [table, block, push], "frame": frame})
    body = response.json()
    assert response.status_code == 200 and body["drawable"] and body["startsFrom"] == "nothing"
    scene = Scene.model_validate(body["scene"])
    assert solve(scene).acceleration == pytest.approx(2.0, abs=0.01)
    # Built where it was drawn: the table's left end at image (100, 300), which is world (-50 + 200, 100 + 600).
    assert (scene.surfaces[0].x, scene.surfaces[0].y) == pytest.approx((150, 700), abs=1)
    assert scene.surfaces[0].length == pytest.approx(800, abs=1)
    [event] = rows()
    assert event.payload["drawn"] and len(event.payload["strokes"]) == 3 and event.payload["frame"] == frame


def test_an_empty_drawing_says_what_to_draw(client):
    body = client.post("/api/describe", json={"text": "", "image": PNG, "strokes": []}).json()
    assert not body["drawable"] and "box" in body["reason"]


def test_a_drawing_too_large_to_send_is_refused(client):
    response = client.post("/api/describe", json={"image": "data:image/png;base64," + "A" * (describe.MAX_IMAGE_CHARS + 1)})
    assert response.status_code == 422 and "too large" in response.json()["detail"]


@pytest.mark.parametrize(("text", "anchor", "tension"), [
    ("A 2 kg block is held at rest on a 30 degree frictionless incline by a rope tied to the top.", "right", 9.8),
    ("A 3 kg block on a frictionless table is tied to the wall by a string and pushed with 10 N.", "left", 10.0),
    ("A 2 kg mass hangs from the ceiling by a rope.", "ceiling", 19.6),
])
def test_stub_mode_reads_a_block_held_by_a_rope_tied_to_a_post(client, text, anchor, tension):
    body = client.post("/api/describe", json={"text": text}).json()
    scene = Scene.model_validate(body["scene"])
    assert body["drawable"] and validate_scene(scene) == [] and len(scene.tethers) == 1
    assert read_back(scene).tethers[0].anchor == anchor
    result = solve(scene)
    assert result.regime == "static" and result.tension == pytest.approx(tension, abs=0.01)


def test_the_ai_s_rope_to_a_post_is_laid_out_beside_its_block(monkeypatch):
    sketch = {**INCLINE, "blocks": INCLINE["blocks"][:1], "pulleys": [], "ropes": [], "notes": [],
              "surfaces": [{**INCLINE["surfaces"][0], "muS": 0, "muK": 0}], "tethers": [{"id": "t1", "block": "a", "anchor": "Top"}]}
    use(monkeypatch, Recorder(sketch))
    result = describe.describe("A 2 kg block held on a smooth 30° incline by a rope tied to the top.", None, "sk-ant-test")
    assert result.drawable and [(t.bodyId, t.end) for t in result.scene.tethers] == [("b1", 1)]
    assert solve(result.scene).tension == pytest.approx(9.8, abs=0.01)
    # The board goes back to the AI with its rope to the post, so a change keeps it.
    assert read_back(result.scene).model_dump()["tethers"] == [{"id": "t1", "block": "A", "anchor": "right", "swingDeg": 0, "lengthM": None}]
