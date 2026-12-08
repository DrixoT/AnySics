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


def extra_block(id: str, label: str, surface: str | None = "s1", s: float = 0.9, **more) -> dict:
    return {"id": id, "label": label, "mass": 1, "surfaceId": surface, "s": s, "x": 900, "y": 300, **more}


def break_rule(code: str, scene: dict) -> None:
    if code == "too_many_bodies":
        scene["bodies"] += [extra_block(f"x{i}", "C", None) for i in range(3)]
    elif code == "too_many_ropes":
        scene["ropes"] += [{"id": f"r{i}", "fromBodyId": "b1", "toBodyId": "b2", "pulleyId": "p1"} for i in range(2, 5)]
    elif code == "too_many_pulleys":
        scene["pulleys"] += [{"id": f"p{i}", "x": 1, "y": 1} for i in range(1, 5)]
    elif code == "too_many_forces":
        scene["appliedForces"].append({"id": "f1", "bodyId": "b1", "magnitude": 1, "angleDeg": 0})
        scene["appliedForces"].append({"id": "f2", "bodyId": "b1", "magnitude": 1, "angleDeg": 0})
    elif code == "rope_same_body":
        scene["ropes"][0]["toBodyId"] = "b1"
    elif code == "rope_unknown_ref":
        scene["ropes"][0]["toBodyId"] = "missing"
    elif code == "body_two_ropes":
        scene["bodies"] += [extra_block("b3", "C", s=0.1), extra_block("b4", "D", s=0.9)]
        scene["ropes"] += [{"id": "r2", "fromBodyId": "b1", "toBodyId": "b3", "pulleyId": None}, {"id": "r3", "fromBodyId": "b1", "toBodyId": "b4", "pulleyId": None}]
    elif code == "hanging_two_ropes":
        scene["bodies"].append(extra_block("b3", "C", None))
        scene["pulleys"].append({"id": "p2", "x": 800, "y": 160})
        scene["ropes"].append({"id": "r2", "fromBodyId": "b2", "toBodyId": "b3", "pulleyId": "p2"})
    elif code == "pulley_one_rope":
        scene["bodies"].append(extra_block("b3", "C", None))
        scene["ropes"].append({"id": "r2", "fromBodyId": "b2", "toBodyId": "b3", "pulleyId": "p1"})
    elif code == "rope_needs_pulley":
        scene["ropes"][0]["pulleyId"] = None
    elif code == "rope_same_surface":
        scene["bodies"][1].update(surfaceId="s1", s=0.9)
    elif code == "angle_range":
        scene["surfaces"][0]["angleDeg"] = 76
    elif code == "mass_positive":
        scene["bodies"][0]["mass"] = 0
    elif code == "friction_order":
        scene["surfaces"][0]["muK"] = 0.6
    elif code == "unknown_surface":
        scene["bodies"][0]["surfaceId"] = "missing"
    elif code == "blocks_overlap":
        scene["bodies"].append(extra_block("b3", "C", s=scene["bodies"][0]["s"] + 0.01))
    elif code == "stack_unknown":
        scene["bodies"].append(extra_block("b3", "C", None, onBodyId="missing"))
    elif code == "stack_base":
        scene["bodies"].append(extra_block("b3", "C", None, onBodyId="b2"))
    elif code == "stack_one":
        scene["bodies"] += [extra_block("b3", "C", None, onBodyId="b1"), extra_block("b4", "D", None, onBodyId="b1")]
    elif code == "stack_rope":
        scene["bodies"].append(extra_block("b3", "C", None, onBodyId="b1", muS=0.5, muK=0.3))
        scene["ropes"][0]["toBodyId"] = "b3"
    elif code == "force_unknown_body":
        scene["appliedForces"].append({"id": "f1", "bodyId": "missing", "magnitude": 1, "angleDeg": 0})
    elif code == "too_many_springs":
        scene["springs"] = [
            {"id": "k1", "bodyId": "b1", "end": 0, "k": 1, "rest": 1},
            {"id": "k2", "bodyId": "b1", "end": 1, "k": 1, "rest": 1},
        ]
    elif code == "spring_unknown_ref":
        scene["springs"] = [{"id": "k1", "bodyId": "missing", "end": 0, "k": 1, "rest": 1}]
    elif code == "spring_hook":
        scene["bodies"].append(extra_block("b3", "C", None, y=300))
        scene["springs"] = [{"id": "k1", "bodyId": "b3", "end": "hook", "k": 1, "rest": 1, "hookY": 400}]
    elif code == "spring_k":
        scene["springs"] = [{"id": "k1", "bodyId": "b1", "end": 0, "k": 0, "rest": 1}]
    elif code == "stack_round":
        scene["bodies"].append(extra_block("b3", "C", None, onBodyId="b1", shape="ball"))
    elif code == "spring_round":
        scene["bodies"][0]["shape"] = "cylinder"
        scene["springs"] = [{"id": "k1", "bodyId": "b1", "end": 0, "k": 10, "rest": 1}]


RULES = [
    "too_many_bodies", "too_many_ropes", "too_many_pulleys", "too_many_forces",
    "rope_same_body", "rope_unknown_ref", "body_two_ropes", "hanging_two_ropes", "pulley_one_rope",
    "rope_needs_pulley", "rope_same_surface", "angle_range", "mass_positive", "friction_order", "unknown_surface",
    "blocks_overlap", "stack_unknown", "stack_base", "stack_one", "stack_rope", "force_unknown_body",
    "too_many_springs", "spring_unknown_ref", "spring_hook", "spring_k", "stack_round", "spring_round",
]
ROPED = {"too_many_bodies", "too_many_ropes", "rope_same_body", "rope_unknown_ref", "body_two_ropes", "hanging_two_ropes",
         "pulley_one_rope", "rope_needs_pulley", "rope_same_surface", "stack_base", "stack_rope"}


@pytest.mark.parametrize("path", sorted(SCENES.glob("*.json")), ids=lambda path: path.name)
def test_presets_parse_and_validate(path: Path) -> None:
    scene = Scene.model_validate_json(path.read_text())
    assert validate_scene(scene) == []


@pytest.mark.parametrize("code", RULES)
def test_each_rule_has_passing_and_failing_scene(code: str) -> None:
    assert not any(issue.code == code for issue in validate_scene(Scene.model_validate(clean_scene())))
    broken = two_body_scene() if code in ROPED else clean_scene()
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


def test_rope_over_a_pulley_between_two_blocks_on_one_surface_is_refused():
    data = json.loads((SCENES / "03-incline-hanging.json").read_text())
    data["bodies"][1].update({"surfaceId": data["surfaces"][0]["id"], "s": 0.3})
    codes = [issue.code for issue in validate_scene(Scene.model_validate(data))]
    assert codes == ["rope_same_surface"]


def test_a_block_alone_in_the_air_is_valid():
    data = clean_scene()
    data["bodies"][0]["surfaceId"] = None
    assert validate_scene(Scene.model_validate(data)) == []


def test_a_slope_falling_to_the_right_is_valid():
    data = clean_scene()
    data["surfaces"][0]["angleDeg"] = -40
    assert validate_scene(Scene.model_validate(data)) == []


@pytest.mark.parametrize(("angle", "allowed"), [(75, True), (-75, True), (90, True), (-90, True), (80, False), (89.9, False), (120, False)])
def test_a_surface_is_a_slope_up_to_75_degrees_or_an_upright_wall(angle, allowed) -> None:
    scene = clean_scene()
    scene["surfaces"][0]["angleDeg"] = angle
    assert (not any(issue.code == "angle_range" for issue in validate_scene(Scene.model_validate(scene)))) == allowed


def test_a_body_is_a_block_unless_it_says_it_is_round() -> None:
    assert Scene.model_validate(clean_scene()).bodies[0].shape == "block"
    scene = clean_scene()
    scene["bodies"][0]["shape"] = "ring"
    assert validate_scene(Scene.model_validate(scene)) == []
    scene["bodies"][0]["shape"] = "cube"
    with pytest.raises(ValidationError):
        Scene.model_validate(scene)


def test_nothing_sits_on_a_round_body() -> None:
    scene = clean_scene()
    scene["bodies"][0]["shape"] = "ball"
    scene["bodies"].append(extra_block("b3", "C", None, onBodyId="b1"))
    assert [issue.code for issue in validate_scene(Scene.model_validate(scene))] == ["stack_round"]
