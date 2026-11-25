import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.schemas import Scene, validate_scene


SCENES = Path(__file__).resolve().parents[2] / "scenes"


def clean_scene() -> dict:
    return {
        "version": 1,
        "g": 9.8,
        "surfaces": [{"id": "s1", "x": 200, "y": 480, "length": 500, "angleDeg": 0, "muS": 0.5, "muK": 0.4}],
        "bodies": [{"id": "b1", "label": "A", "mass": 2, "surfaceId": "s1", "s": 0.5, "x": 0, "y": 0}],
        "pulleys": [],
        "ropes": [],
        "appliedForces": [],
    }


def two_body_scene() -> dict:
    scene = clean_scene()
    scene["bodies"].append({"id": "b2", "label": "B", "mass": 3, "surfaceId": None, "s": 0, "x": 700, "y": 300})
    scene["pulleys"] = [{"id": "p1", "x": 600, "y": 160}]
    scene["ropes"] = [{"id": "r1", "fromBodyId": "b1", "toBodyId": "b2", "pulleyId": "p1"}]
    return scene


def break_rule(code: str, scene: dict) -> None:
    if code == "too_many_bodies":
        scene["bodies"].append({"id": "b3", "label": "A", "mass": 1, "surfaceId": "s1", "s": 0.2, "x": 0, "y": 0})
    elif code == "too_many_ropes":
        scene["ropes"].append({"id": "r2", "fromBodyId": "b1", "toBodyId": "b2", "pulleyId": "p1"})
    elif code == "too_many_pulleys":
        scene["pulleys"].append({"id": "p1", "x": 1, "y": 1})
        scene["pulleys"].append({"id": "p2", "x": 1, "y": 1})
    elif code == "too_many_forces":
        scene["appliedForces"].append({"id": "f1", "bodyId": "b1", "magnitude": 1, "angleDeg": 0})
        scene["appliedForces"].append({"id": "f2", "bodyId": "b1", "magnitude": 1, "angleDeg": 0})
    elif code == "hanging_without_rope":
        scene["bodies"][0]["surfaceId"] = None
    elif code == "rope_same_body":
        scene["ropes"][0]["toBodyId"] = "b1"
    elif code == "rope_unknown_ref":
        scene["ropes"][0]["toBodyId"] = "missing"
    elif code == "body_two_ropes":
        scene["ropes"].append({"id": "r2", "fromBodyId": "b1", "toBodyId": "b2", "pulleyId": "p1"})
    elif code == "angle_range":
        scene["surfaces"][0]["angleDeg"] = 76
    elif code == "mass_positive":
        scene["bodies"][0]["mass"] = 0
    elif code == "friction_order":
        scene["surfaces"][0]["muK"] = 0.6
    elif code == "unknown_surface":
        scene["bodies"][0]["surfaceId"] = "missing"
    elif code == "force_unknown_body":
        scene["appliedForces"].append({"id": "f1", "bodyId": "missing", "magnitude": 1, "angleDeg": 0})
    elif code == "too_many_springs":
        scene["springs"] = [
            {"id": "k1", "bodyId": "b1", "end": 0, "k": 1, "rest": 1},
            {"id": "k2", "bodyId": "b1", "end": 1, "k": 1, "rest": 1},
        ]
    elif code == "spring_unknown_ref":
        scene["springs"] = [{"id": "k1", "bodyId": "missing", "end": 0, "k": 1, "rest": 1}]
    elif code == "spring_k":
        scene["springs"] = [{"id": "k1", "bodyId": "b1", "end": 0, "k": 0, "rest": 1}]


RULES = [
    "too_many_bodies", "too_many_ropes", "too_many_pulleys", "too_many_forces",
    "hanging_without_rope", "rope_same_body", "rope_unknown_ref", "body_two_ropes",
    "angle_range", "mass_positive", "friction_order", "unknown_surface", "force_unknown_body",
    "too_many_springs", "spring_unknown_ref", "spring_k",
]


@pytest.mark.parametrize("path", sorted(SCENES.glob("*.json")), ids=lambda path: path.name)
def test_presets_parse_and_validate(path: Path) -> None:
    scene = Scene.model_validate_json(path.read_text())
    assert validate_scene(scene) == []


@pytest.mark.parametrize("code", RULES)
def test_each_rule_has_passing_and_failing_scene(code: str) -> None:
    assert not any(issue.code == code for issue in validate_scene(Scene.model_validate(clean_scene())))
    broken = two_body_scene() if code in {"too_many_bodies", "too_many_ropes", "rope_same_body", "rope_unknown_ref", "body_two_ropes"} else clean_scene()
    break_rule(code, broken)
    assert any(issue.code == code for issue in validate_scene(Scene.model_validate(broken)))


def test_structurally_invalid_payload_raises_validation_error() -> None:
    payload = clean_scene()
    del payload["bodies"][0]["mass"]
    with pytest.raises(ValidationError):
        Scene.model_validate(payload)


def test_spring_with_negative_natural_length_is_rejected() -> None:
    payload = clean_scene()
    payload["springs"] = [{"id": "k1", "bodyId": "b1", "end": 0, "k": 1, "rest": -1}]
    with pytest.raises(ValidationError):
        Scene.model_validate(payload)


def test_scene_defaults() -> None:
    scene = Scene.model_validate({"surfaces": [], "bodies": [], "pulleys": [], "ropes": [], "appliedForces": []})
    assert scene.version == 2
    assert scene.g == 9.8
    assert scene.springs == []


def test_version_one_scene_without_springs_still_validates():
    data = clean_scene()
    data.pop("springs", None)
    scene = Scene.model_validate(data)
    assert scene.version == 1
    assert scene.springs == []


def test_rope_between_two_surface_blocks_needs_a_hanging_block():
    data = json.loads((SCENES / "03-incline-hanging.json").read_text())
    data["bodies"][1].update({"surfaceId": data["surfaces"][0]["id"], "s": 0.3})
    codes = [issue.code for issue in validate_scene(Scene.model_validate(data))]
    assert codes == ["rope_needs_hanging"]
