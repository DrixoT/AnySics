"""The five situations the physics engine plays out: dominoes knocked over by a rolling ball, a pendulum on a stand, two
boxes dropped together, a seesaw and a car jumping a gap. Each is laid out from the sketch the AI writes, validated,
solved at the instant it is let go, described to the AI and read back for a change."""

from math import cos, radians, sin

import pytest

from app.encode import physical_scene
from app.schemas import Body, Pieces, Scene, Spring, Surface, Tether, stand_of, swing_of, validate_scene
from app.sketch import FLOOR, Sketch, lay_out, read_back
from app.solver import is_classic, solve


def sketch(**fields) -> Sketch:
    base = {"startsFrom": "nothing", "drawable": True, "reason": None, "g": 9.8, "surfaces": [], "blocks": [], "pulleys": [],
            "ropes": [], "touching": [], "pushes": [], "springs": [], "tethers": [], "notes": []}
    return Sketch.model_validate({**base, **fields})


def block(label: str, mass: float, on: str | None = None, **fields) -> dict:
    return {"label": label, "massKg": mass, "on": on, "onBlock": None, "muS": None, "muK": None, **fields}


def surface(id: str, angle: float, rises: str = "right", blocks=(), joins: bool = False, mu: float = 0.0, **fields) -> dict:
    return {"id": id, "angleDeg": angle, "risesTo": rises, "muS": mu, "muK": mu, "blocks": list(blocks), "joinsPrevious": joins, **fields}


DOMINOES = sketch(surfaces=[surface("s1", 30, "left", ["A"], mu=0.4), surface("s2", 0, joins=True, mu=0.4)],
                  blocks=[block("A", 1, "s1", shape="ball")],
                  pieces=[{"id": "d1", "kind": "dominoes", "on": "s2", "count": 8, "massKg": None, "at": "middle"}])
PENDULUM = sketch(blocks=[block("A", 2, shape="ball")], tethers=[{"id": "t1", "block": "A", "anchor": "stand", "swingDeg": 30, "lengthM": None}])
DROP = sketch(surfaces=[surface("s1", 0)], blocks=[block("A", 1, above="s1", heightM=5), block("B", 5, above="s1", heightM=5)])
SEESAW = sketch(surfaces=[surface("s1", 0, blocks=["A", "B"], mu=0.5, seesaw=True, pivotAt=0.5, massKg=0)],
                blocks=[block("A", 10, "s1"), block("B", 2, "s1", shape="ball")])
JUMP = sketch(surfaces=[surface("s1", 0, blocks=["A"]), surface("s2", 20, joins=True), surface("s3", 0, afterGap=True, gapM=None, heightM=0)],
              blocks=[block("A", 1000, "s1", shape="car", speedMps=15, headingDeg=0)])


@pytest.mark.parametrize("given", [DOMINOES, PENDULUM, DROP, SEESAW, JUMP], ids=["dominoes", "pendulum", "drop", "seesaw", "jump"])
def test_each_situation_lays_out_validates_and_reads_back(given):
    drawing = lay_out(given)
    assert drawing.problems == []
    assert validate_scene(drawing.scene) == []
    assert solve(drawing.scene).supported
    # A change to the board starts from the sketch read back, which lays out to the same scene.
    assert lay_out(read_back(drawing.scene)).scene == drawing.scene


def test_the_dominoes_stand_in_the_path_of_the_ball_that_rolls_down_the_ramp():
    scene = lay_out(DOMINOES).scene
    ramp, floor = scene.surfaces
    ball = scene.bodies[0]
    assert ramp.angleDeg == -30 and floor.x == pytest.approx(ramp.x + ramp.length * cos(radians(30)), abs=0.01)
    # The ball starts near the top of the ramp, the row stands on the floor beyond the ramp's foot.
    assert ball.s < 0.2
    assert [(p.kind, p.surfaceId, p.count, p.mass) for p in scene.pieces] == [("dominoes", floor.id, 8, 0.1)]
    answer = solve(scene)
    assert answer.motion[0].acceleration == pytest.approx(9.8 * 0.5 / 1.4, abs=0.01)
    assert "dominoes" in " ".join(physical_scene(scene)["relations"])


def test_a_pendulum_on_a_stand_is_let_go_from_its_swing():
    scene = lay_out(PENDULUM).scene
    bob, tether = scene.bodies[0], scene.tethers[0]
    assert tether.stand and swing_of(scene, tether) == pytest.approx(30, abs=0.01)
    post_x, foot_y = stand_of(scene, tether)
    assert foot_y == pytest.approx(FLOOR, abs=0.01) and post_x < tether.hookX - 80
    answer = solve(scene)
    tension = next(f for f in answer.forces if f.type == "tension")
    assert tension.magnitude == pytest.approx(2 * 9.8 * cos(radians(30)), abs=0.01)
    # Out to the right of its hook, the rope pulls up and to the left, and the bob starts down and to the left.
    assert tension.angleDeg == pytest.approx(120, abs=0.01)
    assert answer.motion[0].directionDeg == pytest.approx(210, abs=0.01) and answer.motion[0].acceleration == pytest.approx(4.9, abs=0.001)
    assert physical_scene(scene)["tethers"][0]["swingDeg"] == pytest.approx(30, abs=0.01)


def test_two_boxes_dropped_from_the_same_height_fall_together():
    scene = lay_out(DROP).scene
    a, b = scene.bodies
    assert a.y == b.y == pytest.approx(FLOOR - 28 - 200)
    answer = solve(scene)
    assert [m.acceleration for m in answer.motion] == pytest.approx([9.8, 9.8])
    assert "land together" in answer.hint
    assert is_classic(scene) is False


def test_the_seesaw_tips_toward_the_heavy_block():
    scene = lay_out(SEESAW).scene
    plank = scene.surfaces[0]
    assert plank.pivot == 0.5 and plank.y == FLOOR - 64
    heavy, light = scene.bodies
    assert heavy.s < 0.2 and light.s > 0.8
    answer = solve(scene)
    motion = {m.bodyId: m for m in answer.motion}
    assert motion[heavy.id].directionDeg == 270 and motion[light.id].directionDeg == 90
    # alpha = g (m1 - m2) x / ((m1 + m2) x^2): both ends start at the same rate.
    x = (0.5 - heavy.s) * plank.length / 40
    assert motion[heavy.id].acceleration == pytest.approx(9.8 * 8 / 12, abs=0.01)
    assert motion[light.id].acceleration == pytest.approx(motion[heavy.id].acceleration)
    assert x > 0 and "tips down on A's side" in answer.hint


def test_a_level_seesaw_whose_weights_balance_stays_put():
    scene = Scene(surfaces=[Surface(id="s1", x=0, y=400, length=400, angleDeg=0, muS=0, muK=0, pivot=0.5, mass=3)],
                  bodies=[Body(id="b1", label="A", mass=2, surfaceId="s1", s=0.25, x=0, y=0), Body(id="b2", label="B", mass=4, surfaceId="s1", s=0.625, x=0, y=0)],
                  pulleys=[], ropes=[], appliedForces=[])
    answer = solve(scene)
    assert answer.supported and answer.regime == "static" and "balance" in answer.hint


def test_the_car_jumps_a_gap_it_clears_onto_a_platform_long_enough_to_land():
    drawing = lay_out(JUMP)
    run_up, ramp, platform = drawing.scene.surfaces
    car = drawing.scene.bodies[0]
    assert platform.gapFrom == ramp.id and car.vx == 15 and car.vy == 0 and car.s < 0.2
    top_x, top_y = ramp.x + ramp.length * cos(radians(20)), ramp.y - ramp.length * sin(radians(20))
    assert platform.y == pytest.approx(top_y, abs=0.01)
    gap = (platform.x - top_x) / 40
    # Up the frictionless ramp the car slows, then flies v² sin 2θ / g; the gap is half of that and the landing fits.
    v2 = 15 ** 2 - 2 * 9.8 * (ramp.length * sin(radians(20)) / 40)
    reach = v2 * sin(radians(40)) / 9.8
    assert gap == pytest.approx(round(reach / 2, 1), abs=0.01)
    assert platform.length / 40 > reach - gap
    answer = solve(drawing.scene)
    assert answer.motion == [] and "keeps moving to the right at 15.0 m/s" in answer.hint
    assert any("gap" in note.text for note in drawing.notes)


def test_a_car_has_no_friction_along_its_surface():
    scene = Scene(surfaces=[Surface(id="s1", x=0, y=400, length=400, angleDeg=20, muS=0.8, muK=0.6)],
                  bodies=[Body(id="b1", label="A", mass=1000, surfaceId="s1", s=0.5, x=0, y=0, shape="car")], pulleys=[], ropes=[], appliedForces=[])
    answer = solve(scene)
    assert not any(force.type == "friction" for force in answer.forces)
    assert answer.motion[0].acceleration == pytest.approx(9.8 * sin(radians(20)), abs=0.001)


def test_only_a_free_body_starts_moving_and_pieces_keep_clear():
    floor = Surface(id="s1", x=0, y=400, length=500, angleDeg=0, muS=0.3, muK=0.2)
    pushed = Scene(surfaces=[floor], bodies=[Body(id="b1", label="A", mass=1, surfaceId="s1", s=0.2, x=0, y=0, vx=3)],
                   pulleys=[], ropes=[], appliedForces=[], tethers=[Tether(id="t1", bodyId="b1", end=0)])
    assert "speed_tied" in [issue.code for issue in validate_scene(pushed)]
    crowded = Scene(surfaces=[floor], bodies=[Body(id="b1", label="A", mass=1, surfaceId="s1", s=0.5, x=0, y=0)], pulleys=[], ropes=[],
                    appliedForces=[], pieces=[Pieces(id="d1", kind="dominoes", surfaceId="s1", s=0.5, count=4, mass=0.1)])
    assert [issue.code for issue in validate_scene(crowded)] == ["pieces_fit"]


def test_a_block_sliding_on_a_rough_floor_is_played_but_not_solved():
    scene = Scene(surfaces=[Surface(id="s1", x=0, y=400, length=500, angleDeg=0, muS=0.3, muK=0.2)],
                  bodies=[Body(id="b1", label="A", mass=1, surfaceId="s1", s=0.2, x=0, y=0, vx=3)], pulleys=[], ropes=[], appliedForces=[])
    answer = solve(scene)
    assert not answer.supported and "rough surface" in answer.reason


def test_a_car_pulls_a_spring_tied_to_a_post_and_the_spring_slows_it():
    # A 1000 kg car driving away from a post at 5 m/s, its 2000 N/m spring at its natural length.
    given = sketch(surfaces=[surface("s1", 0, blocks=["A"], mu=0.5)], blocks=[block("A", 1000, "s1", shape="car", speedMps=5, headingDeg=0)],
                   springs=[{"id": "k1", "block": "A", "kNPerM": 2000, "anchor": "left", "restM": 2, "stretchM": 0}])
    drawing = lay_out(given)
    assert drawing.problems == [] and validate_scene(drawing.scene) == []
    car = drawing.scene.bodies[0]
    assert car.shape == "car" and car.vx == pytest.approx(5) and drawing.scene.springs[0].end == 0
    assert lay_out(read_back(drawing.scene)).scene == drawing.scene
    # Nothing pulls it yet: its forces balance, so it keeps its speed at the instant it is let go.
    answer = solve(drawing.scene)
    assert answer.supported and answer.regime == "static" and answer.motion == []
    assert "natural length" in answer.hint and "pulls back 2000 N harder for each metre and slows the car" in answer.hint
    # Let go 1 m stretched, the spring already pulls it back: 2000 N on 1000 kg, 2 m/s² toward the post.
    stretched = drawing.scene.model_copy(update={"springs": [drawing.scene.springs[0].model_copy(update={"rest": 1.0})]})
    assert validate_scene(stretched) == []
    pulled = solve(stretched)
    assert pulled.regime == "moving" and pulled.motion[0].directionDeg == pytest.approx(180)
    assert pulled.acceleration == pytest.approx(2.0, abs=1e-6)
    assert "slows it at 2.00 m/s²" in pulled.hint


def test_a_spring_holds_a_moving_body_only_from_a_post_along_its_surface():
    floor = Surface(id="s1", x=0, y=400, length=500, angleDeg=0, muS=0.0, muK=0.0)
    sliding = Scene(surfaces=[floor], bodies=[Body(id="b1", label="A", mass=2, surfaceId="s1", s=0.5, x=0, y=0, vx=3)], pulleys=[], ropes=[],
                    appliedForces=[], springs=[Spring(id="k1", bodyId="b1", end=0, k=10, rest=5.55)])
    assert validate_scene(sliding) == [] and solve(sliding).supported
    # A car never hangs from a spring, and a block that hangs from one starts at rest.
    hung = Scene(surfaces=[], bodies=[Body(id="b1", label="A", mass=2, surfaceId=None, s=0, x=200, y=200, vy=-1)], pulleys=[], ropes=[],
                 appliedForces=[], springs=[Spring(id="k1", bodyId="b1", end="hook", k=20, rest=1.5, hookY=100)])
    assert [issue.code for issue in validate_scene(hung)] == ["speed_tied"]
    car = hung.model_copy(update={"bodies": [hung.bodies[0].model_copy(update={"shape": "car", "vy": 0})]})
    assert [issue.code for issue in validate_scene(car)] == ["car_alone"]
    # Analyze swings the spring's block on its own, so a spring beside dominoes is not worked out.
    beside = sliding.model_copy(update={"surfaces": [floor, Surface(id="s2", x=0, y=600, length=500, angleDeg=0, muS=0.5, muK=0.4)],
                                        "pieces": [Pieces(id="d1", kind="dominoes", surfaceId="s2", s=0.5, count=4, mass=0.1)]})
    assert validate_scene(beside) == []
    answer = solve(beside)
    assert not answer.supported and "spring" in answer.reason


def test_describe_keeps_a_car_on_a_post_spring_but_hangs_only_a_block():
    on_post = lay_out(sketch(surfaces=[surface("s1", 0, blocks=["A"])], blocks=[block("A", 1000, "s1", shape="car", speedMps=4, headingDeg=180)],
                             springs=[{"id": "k1", "block": "A", "kNPerM": 2000, "anchor": "right", "restM": None, "stretchM": 0}]))
    assert on_post.problems == [] and on_post.scene.bodies[0].shape == "car" and on_post.scene.bodies[0].vx == pytest.approx(-4)
    assert not any("left out" == note.kind for note in on_post.notes)
    hanging = lay_out(sketch(blocks=[block("A", 1000, shape="car", speedMps=2, headingDeg=270)],
                             springs=[{"id": "k1", "block": "A", "kNPerM": 2000, "anchor": "ceiling", "restM": None, "stretchM": 0}]))
    assert hanging.problems == [] and validate_scene(hanging.scene) == []
    assert hanging.scene.bodies[0].shape == "block" and not hanging.scene.bodies[0].vy
    assert any("only a block hangs from a spring" in note.text for note in hanging.notes)
    assert any("speed of A is left out" in note.text for note in hanging.notes)
