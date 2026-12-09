import json
from math import cos, radians, sin
from pathlib import Path

import pytest

from app.encode import physical_scene, spring_stretch, toward_pulley
from app.schemas import BODY_SIZE, Scene, validate_scene
from app.sketch import Sketch, lay_out, read_back
from app.solver import solve
from app.solver.system import hook_stretch

SCENES = Path(__file__).parents[2] / "scenes"
PRESETS = sorted(SCENES.glob("*.json"))


def load(path: Path) -> Scene:
    return Scene.model_validate(json.loads(path.read_text()))


def sketch(**parts) -> Sketch:
    base = {"startsFrom": "nothing", "drawable": True, "reason": None, "g": 9.8, "surfaces": [], "blocks": [], "pulleys": [],
            "ropes": [], "touching": [], "pushes": [], "springs": [], "notes": []}
    return Sketch.model_validate({**base, **parts})


def surface(id="s1", angle=0, rises="right", blocks=(), mu=(0, 0), joins=False):
    return {"id": id, "angleDeg": angle, "risesTo": rises, "muS": mu[0], "muK": mu[1], "blocks": list(blocks), "joinsPrevious": joins}


def block(label, mass=2, on=None, on_block=None, mu=(None, None)):
    return {"label": label, "massKg": mass, "on": on, "onBlock": on_block, "muS": mu[0], "muK": mu[1]}


def same_answer(first: Scene, second: Scene) -> None:
    a, b = solve(first), solve(second)
    assert (a.supported, a.regime) == (b.supported, b.regime)
    assert a.acceleration == pytest.approx(b.acceleration, abs=1e-6)
    assert (a.tension or 0) == pytest.approx(b.tension or 0, abs=1e-6)
    assert sorted((m.bodyId, round(m.directionDeg, 3)) for m in a.motion) == sorted((m.bodyId, round(m.directionDeg, 3)) for m in b.motion)
    assert sorted((f.bodyId, f.type, round(f.magnitude, 3), round(f.angleDeg, 2)) for f in a.forces) == \
        sorted((f.bodyId, f.type, round(f.magnitude, 3), round(f.angleDeg, 2)) for f in b.forces)


@pytest.mark.parametrize("path", PRESETS, ids=[path.stem for path in PRESETS])
def test_every_preset_read_back_and_laid_out_again_gives_the_same_answer(path):
    scene = load(path)
    drawing = lay_out(read_back(scene))
    assert drawing.problems == []
    assert validate_scene(drawing.scene) == []
    same_answer(scene, drawing.scene)
    # The relations the AI reads (which way each rope and spring pulls, which blocks touch) are the same.
    assert physical_scene(drawing.scene)["relations"] == physical_scene(scene)["relations"]


def test_a_block_on_an_incline_tied_over_the_top_pulley_to_a_hanging_block():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=30, blocks=["A"], mu=(0.4, 0.3))],
        blocks=[block("A", 2, on="s1"), block("B", 3)],
        pulleys=[{"id": "p1", "surface": "s1", "end": "top"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    ))
    scene = drawing.scene
    assert drawing.problems == []
    s1, (a, b), p1 = scene.surfaces[0], scene.bodies, scene.pulleys[0]
    end = (s1.x + s1.length * cos(radians(30)), s1.y - s1.length * sin(radians(30)))
    assert (p1.x, p1.y) == pytest.approx(end, abs=0.01)  # the pulley sits at the high end
    assert toward_pulley(a, s1, p1) == 1
    assert b.x > p1.x and b.y > p1.y  # B hangs outside the incline, below the pulley
    assert solve(scene).acceleration == pytest.approx(2.90, abs=0.01)  # preset 3's answer


def test_an_incline_rising_to_the_left_puts_its_top_on_the_left():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=40, rises="left", blocks=["A"])],
        blocks=[block("A", on="s1"), block("B")],
        pulleys=[{"id": "p1", "surface": "s1", "end": "top"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    ))
    s1, (a, b), p1 = drawing.scene.surfaces[0], drawing.scene.bodies, drawing.scene.pulleys[0]
    assert s1.angleDeg == -40
    assert (p1.x, p1.y) == (s1.x, s1.y)
    assert b.x < p1.x
    assert "up the slope" in " ".join(physical_scene(drawing.scene)["relations"])


def test_touching_blocks_touch_exactly_and_others_keep_apart():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["A", "B", "C"])],
        blocks=[block("A", on="s1"), block("B", on="s1"), block("C", on="s1")],
        touching=[{"blocks": ["A", "B"]}],
    ))
    s1 = drawing.scene.surfaces[0]
    a, b, c = drawing.scene.bodies
    assert (b.s - a.s) * s1.length == pytest.approx(BODY_SIZE)
    assert (c.s - b.s) * s1.length > BODY_SIZE + 40
    assert "touch" in " ".join(physical_scene(drawing.scene)["relations"])
    assert validate_scene(drawing.scene) == []


def test_a_block_tied_over_an_end_pulley_is_moved_to_that_end_of_its_surface():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["B", "A"])],
        blocks=[block("A", on="s1"), block("B", on="s1"), block("C")],
        pulleys=[{"id": "p1", "surface": "s1", "end": "right"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": None}, {"id": "r2", "blocks": ["B", "C"], "pulley": "p1"}],
    ))
    a, b, c = drawing.scene.bodies
    assert b.s > a.s  # B holds the rope to the right-hand pulley, so it is the right-hand block
    assert drawing.problems == []


def test_a_double_incline_meets_at_its_pulley():
    drawing = lay_out(sketch(
        surfaces=[surface("s1", 30, "right", ["A"], mu=(0.2, 0.15)), surface("s2", 45, "left", ["B"], mu=(0.2, 0.15), joins=True)],
        blocks=[block("A", 2, on="s1"), block("B", 3, on="s2")],
        pulleys=[{"id": "p1", "surface": "s1", "end": "top"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    ))
    s1, s2 = drawing.scene.surfaces
    p1 = drawing.scene.pulleys[0]
    end = (s1.x + s1.length * cos(radians(30)), s1.y - s1.length * sin(radians(30)))
    assert (s2.x, s2.y) == pytest.approx(end, abs=0.02) and (p1.x, p1.y) == pytest.approx(end, abs=0.02)
    assert s2.angleDeg == -45
    assert solve(drawing.scene).acceleration == pytest.approx(1.06, abs=0.01)  # preset 11's answer


def test_two_blocks_hanging_from_one_pulley_hang_from_the_ceiling():
    drawing = lay_out(sketch(
        blocks=[block("A", 2), block("B", 3)],
        pulleys=[{"id": "p1", "surface": None, "end": None}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    ))
    a, b = drawing.scene.bodies
    p1 = drawing.scene.pulleys[0]
    assert a.x < p1.x < b.x and a.y > p1.y
    assert solve(drawing.scene).acceleration == pytest.approx(1.96, abs=0.01)


def test_a_spring_gets_the_stretch_the_text_gave_on_a_post_or_a_ceiling_hook():
    post = lay_out(sketch(
        surfaces=[surface(blocks=["A"])], blocks=[block("A", 1, on="s1")],
        springs=[{"id": "k1", "block": "A", "kNPerM": 20, "anchor": "right", "restM": None, "stretchM": -0.1}],
    )).scene
    found = spring_stretch(post, post.springs[0])
    assert post.springs[0].end == 1 and found[3] == pytest.approx(-0.1, abs=1e-6)
    hook = lay_out(sketch(
        blocks=[block("A", 2)],
        springs=[{"id": "k1", "block": "A", "kNPerM": 20, "anchor": "ceiling", "restM": 1.0, "stretchM": 0.98}],
    )).scene
    assert hook.springs[0].end == "hook" and hook_stretch(hook, hook.springs[0]) == pytest.approx(0.98, abs=1e-9)
    assert solve(hook).regime == "static"  # m g / k of stretch holds it


def test_a_spring_too_short_to_draw_is_lengthened_with_its_stretch_kept():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["A"])], blocks=[block("A", 1, on="s1")],
        springs=[{"id": "k1", "block": "A", "kNPerM": 50, "anchor": "left", "restM": 0.2, "stretchM": -0.1}],
    ))
    scene = drawing.scene
    assert spring_stretch(scene, scene.springs[0])[3] == pytest.approx(-0.1, abs=1e-6)
    assert any("longer" in note.text for note in drawing.notes)


def test_a_stacked_block_sits_on_its_base_with_its_own_friction():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["A"], mu=(0.2, 0.15))],
        blocks=[block("A", 4, on="s1"), block("B", 1, on_block="A", mu=(0.4, 0.3))],
        pushes=[{"id": "f1", "block": "A", "magnitudeN": 20, "angleDeg": 0}],
    ))
    a, b = drawing.scene.bodies
    assert b.onBodyId == a.id and b.surfaceId is None and (b.muS, b.muK) == (0.4, 0.3)
    assert solve(drawing.scene).acceleration == pytest.approx(2.53, abs=0.01)  # preset 13's answer


def test_values_outside_what_anysics_draws_are_brought_in_and_noted():
    drawing = lay_out(sketch(
        g=9.8,
        surfaces=[surface(angle=80, blocks=["A"], mu=(0.2, 0.5))],
        blocks=[block("A", 500000, on="s1"), block("B")],
        pushes=[{"id": "f1", "block": "B", "magnitudeN": 30, "angleDeg": 45}],
    ))
    scene = drawing.scene
    assert scene.surfaces[0].angleDeg == 75
    assert (scene.surfaces[0].muS, scene.surfaces[0].muK) == (0.5, 0.5)
    assert scene.bodies[0].mass == 100000
    assert scene.appliedForces[0].angleDeg == 90  # a block in the air is pushed straight up or down
    texts = " ".join(note.text for note in drawing.notes)
    assert "75°" in texts and "100000 kg" in texts and "straight up" in texts and "μs" in texts
    assert all("—" not in note.text and "–" not in note.text for note in drawing.notes)


def test_notes_point_at_the_scene_elements_they_are_about():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["A"])], blocks=[block("A", on="s1")],
        notes=[{"kind": "assumed", "about": "A", "text": "No mass is given, so A is 2 kg."},
               {"kind": "assumed", "about": "s1", "text": "No friction is given."},
               {"kind": "left out", "about": None, "text": "The 3 m/s start is left out."}],
    ))
    assert [note.elementId for note in drawing.notes] == ["b1", "s1", None]


@pytest.mark.parametrize("parts, expected", [
    ({"blocks": [block("A", on="s9")]}, "not in the sketch"),
    ({"surfaces": [surface(blocks=["A"]), surface("s2", blocks=["B"])], "blocks": [block("A", on="s1"), block("B", on="s2")],
      "ropes": [{"id": "r1", "blocks": ["A", "B"], "pulley": None}]}, "over a pulley"),
    ({"surfaces": [surface(blocks=["A", "B"])], "blocks": [block("A", on="s1"), block("B", on="s1")],
      "pulleys": [{"id": "p1", "surface": "s1", "end": "right"}], "ropes": [{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}]}, "without a pulley"),
    ({"blocks": [block("A")], "springs": [{"id": "k1", "block": "A", "kNPerM": 10, "anchor": "left", "restM": None, "stretchM": 0}]}, "post"),
])
def test_a_sketch_anysics_cannot_draw_names_its_problems(parts, expected):
    drawing = lay_out(sketch(**parts))
    assert any(expected in problem for problem in drawing.problems), drawing.problems


def test_a_scene_built_by_hand_reads_back_in_the_ai_format():
    scene = load(SCENES / "10-hanging-table-hanging.json")
    back = read_back(scene)
    assert [p.model_dump() for p in back.pulleys] == [{"id": "p1", "surface": "s1", "end": "left", "massKg": 0.0}, {"id": "p2", "surface": "s1", "end": "right", "massKg": 0.0}]
    assert back.surfaces[0].blocks == ["B"]
    assert {block.label: block.on for block in back.blocks} == {"A": None, "B": "s1", "C": None}
    assert Sketch.model_validate(back.model_dump()) == back


def test_a_block_listed_on_a_surface_but_said_to_hang_stays_in_the_air_and_goes_back_to_the_ai():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=30, blocks=["A", "B"])],
        blocks=[block("A", on="s1"), block("B")],
        pulleys=[{"id": "p1", "surface": "s1", "end": "top"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
    ))
    assert drawing.scene.bodies[1].surfaceId is None
    assert any("B is in the air" in problem for problem in drawing.problems)


def test_notes_are_one_short_line_without_dashes():
    drawing = lay_out(sketch(
        surfaces=[surface(blocks=["A"])], blocks=[block("A", on="s1")],
        notes=[{"kind": "assumed", "about": "a", "text": "No mass given — so A is 2 kg;\n check it."},
               {"kind": "assumed", "about": None, "text": "x" * 400}],
    ))
    first, second = drawing.notes
    assert first.text == "No mass given, so A is 2 kg; check it." and first.elementId == "b1"
    assert len(second.text) <= 160


def test_a_wall_stands_upright_with_its_blocks_against_it_from_the_foot_up():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=90, rises="left", blocks=["A", "B"], mu=(0.6, 0.4))],
        blocks=[block("A", 2, on="s1"), block("B", 1, on="s1")],
        touching=[{"blocks": ["A", "B"]}],
        pushes=[{"id": "f1", "block": "A", "magnitudeN": 60, "angleDeg": 180}],
    ))
    assert drawing.problems == []
    wall = drawing.scene.surfaces[0]
    assert wall.angleDeg == -90  # standing to the left of its blocks, it runs down from its top
    a, b = drawing.scene.bodies
    assert wall.y + a.s * wall.length > wall.y + b.s * wall.length  # A at the foot, B above it
    assert (a.s - b.s) * wall.length == pytest.approx(BODY_SIZE)
    assert solve(drawing.scene).regime == "static"
    back = read_back(drawing.scene)
    assert [(item.angleDeg, item.risesTo, item.blocks) for item in back.surfaces] == [(90, "left", ["A", "B"])]


def test_a_surface_too_steep_for_a_slope_is_drawn_as_a_wall_and_noted():
    drawing = lay_out(sketch(surfaces=[surface(angle=85, blocks=["A"])], blocks=[block("A", on="s1")]))
    assert drawing.scene.surfaces[0].angleDeg == 90
    assert any("upright wall" in note.text for note in drawing.notes)


def test_a_pulley_on_top_of_a_wall_hangs_its_block_clear_of_the_wall():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=90, blocks=["A"], mu=(0.5, 0.4))],
        blocks=[block("A", 2, on="s1"), block("B", 3)],
        pulleys=[{"id": "p1", "surface": "s1", "end": "top"}],
        ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}],
        pushes=[{"id": "f1", "block": "A", "magnitudeN": 50, "angleDeg": 0}],
    ))
    assert drawing.problems == []
    wall, pulley = drawing.scene.surfaces[0], drawing.scene.pulleys[0]
    hanging = next(body for body in drawing.scene.bodies if body.label == "B")
    assert (pulley.x, pulley.y) == (wall.x, wall.y - wall.length)  # at the top of the wall
    assert hanging.x - BODY_SIZE / 2 > wall.x  # on the far side, clear of the wall
    assert solve(drawing.scene).regime == "static"
    assert [(p.surface, p.end) for p in read_back(drawing.scene).pulleys] == [("s1", "top")]


def test_a_block_pressed_against_a_wall_block_sits_on_it():
    drawing = lay_out(sketch(
        surfaces=[surface(angle=90, blocks=["A"], mu=(0.6, 0.4))],
        blocks=[block("A", 2, on="s1"), block("B", 1, on_block="A", mu=(0.5, 0.3))],
        pushes=[{"id": "f1", "block": "B", "magnitudeN": 80, "angleDeg": 0}],
    ))
    assert drawing.problems == []
    assert solve(drawing.scene).regime == "static"
    assert any("on the side away from the wall" in line for line in physical_scene(drawing.scene)["relations"])


def test_a_round_body_keeps_its_shape_both_ways():
    drawing = lay_out(sketch(surfaces=[surface(angle=25, blocks=["A"], mu=(0.4, 0.4))], blocks=[{**block("A", 1.5, on="s1"), "shape": "ball"}]))
    assert drawing.problems == []
    assert drawing.scene.bodies[0].shape == "ball"
    assert read_back(drawing.scene).blocks[0].shape == "ball"
    assert lay_out(sketch(blocks=[block("A")])).scene.bodies[0].shape == "block"


def test_a_round_body_that_would_stack_or_hang_from_the_spring_is_drawn_as_a_block():
    stacked = lay_out(sketch(surfaces=[surface(blocks=["A"])], blocks=[block("A", on="s1"), {**block("B", 1, on_block="A", mu=(0.4, 0.3)), "shape": "ball"}]))
    assert stacked.problems == []
    assert [body.shape for body in stacked.scene.bodies] == ["block", "block"]
    assert "The ball B is drawn as a block, since only blocks stack." in [note.text for note in stacked.notes]
    sprung = lay_out(sketch(surfaces=[surface(blocks=["A"])], blocks=[{**block("A", on="s1"), "shape": "ring"}],
                            springs=[{"id": "k1", "block": "A", "kNPerM": 50, "anchor": "left", "restM": None, "stretchM": 0.1}]))
    assert sprung.problems == [] and sprung.scene.bodies[0].shape == "block"
    assert "The ring A is drawn as a block, since a spring holds only a block or a car." in [note.text for note in sprung.notes]


def test_a_pulley_with_mass_keeps_it_through_the_layout_and_back():
    drawn = sketch(blocks=[block("A", 3), block("B", 5)], pulleys=[{"id": "p1", "surface": None, "end": None, "massKg": 2}],
                   ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])
    scene = lay_out(drawn).scene
    assert [p.mass for p in scene.pulleys] == [2]
    assert [p.massKg for p in read_back(scene).pulleys] == [2]
    assert solve(scene).acceleration == pytest.approx(9.8 * 2 / 9, abs=1e-4)
    # A sketch from before pulleys had a mass reads as massless; a negative mass is left out with a note.
    assert lay_out(sketch(blocks=[block("A", 3), block("B", 5)], pulleys=[{"id": "p1", "surface": None, "end": None}],
                          ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])).scene.pulleys[0].mass == 0
    negative = lay_out(drawn.model_copy(update={"pulleys": [drawn.pulleys[0].model_copy(update={"massKg": -1})]}))
    assert negative.scene.pulleys[0].mass == 0
    assert "A pulley's mass must be zero or more, so it is massless." in [note.text for note in negative.notes]
