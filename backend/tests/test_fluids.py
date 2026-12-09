"""A scene set in a fluid, and a seesaw let go tilted.

In a fluid every body is buoyed up by the weight of the fluid it takes the room of and dragged back while it moves, so
two boxes of one size but different masses no longer fall together. A seesaw may start tilted, as far as its low end
resting on its ground: let go, it tips, and what is on it holds, slides or rolls along the tilted plank."""

import json
from math import cos, pi, radians, sin
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.encode import physical_scene
from app.fluids import DEFAULT_VOLUME, FLUIDS, buoyancy, drag, drag_terms, terminal_speed
from app.hints import phrase_template
from app.schemas import Body, Finding, Scene, Surface, Tether, seesaw_tilt, validate_scene
from app.sketch import Sketch, lay_out, read_back
from app.solver import is_classic, solve

SCENES = Path(__file__).resolve().parents[2] / "scenes"


def preset(name: str, **changes) -> Scene:
    return Scene.model_validate({**json.loads((SCENES / name).read_text()), **changes})


def forces_of(answer, body_id: str) -> dict[str, list]:
    out: dict[str, list] = {}
    for force in answer.forces:
        if force.bodyId == body_id:
            out.setdefault(force.type, []).append(force)
    return out


def floor(**fields) -> Surface:
    return Surface(**{"id": "s1", "x": 0, "y": 400, "length": 600, "angleDeg": 0, "muS": 0.5, "muK": 0.4, **fields})


def free(id: str, label: str, mass: float, **fields) -> Body:
    return Body(**{"id": id, "label": label, "mass": mass, "surfaceId": None, "s": 0, "x": 100, "y": 100, **fields})


# The fluids ----------------------------------------------------------------------------------------------------------

def test_a_fluid_buoys_a_body_up_with_the_weight_of_the_fluid_it_takes_the_room_of():
    scene = preset("23-drop-two-boxes.json", medium="water")
    box = scene.bodies[0]
    assert buoyancy(scene, box) == pytest.approx(998 * DEFAULT_VOLUME / 1000 * 9.8)
    assert buoyancy(scene.model_copy(update={"medium": "vacuum"}), box) == 0


def test_drag_is_stokes_slow_and_square_law_fast_and_balances_at_the_terminal_speed():
    scene = Scene(surfaces=[], bodies=[free("b1", "A", 1, shape="ball", volume=1.0)], pulleys=[], ropes=[], appliedForces=[], medium="honey")
    ball = scene.bodies[0]
    b, c = drag_terms(scene, ball)
    density, viscosity = FLUIDS["honey"]
    radius = (3 * 0.001 / (4 * pi)) ** (1 / 3)
    assert b == pytest.approx(3 * pi * viscosity * 2 * radius)
    assert c == pytest.approx(0.5 * density * 0.47 * pi * radius ** 2)
    assert drag(scene, ball, 0) == 0
    top = terminal_speed(5.0, b, c)
    assert b * top + c * top ** 2 == pytest.approx(5.0)
    assert terminal_speed(0, b, c) is None


def test_two_boxes_fall_together_in_a_vacuum_but_the_heavy_one_sinks_faster_in_water():
    vacuum = solve(preset("23-drop-two-boxes.json"))
    assert [m.acceleration for m in vacuum.motion] == [9.8, 9.8]
    assert not any(force.type == "buoyancy" for force in vacuum.forces)
    water = preset("23-drop-two-boxes.json", medium="water")
    assert not is_classic(water)
    answer = solve(water)
    light, heavy = water.bodies
    accelerations = {m.bodyId: m for m in answer.motion}
    lift = 998 * 0.0005 * 9.8
    assert accelerations[light.id].acceleration == pytest.approx(9.8 - lift / 1, abs=1e-3)
    assert accelerations[heavy.id].acceleration == pytest.approx(9.8 - lift / 5, abs=1e-3)
    assert all(m.directionDeg == 270 for m in answer.motion)
    for body in water.bodies:
        buoyed = forces_of(answer, body.id)["buoyancy"][0]
        assert buoyed.angleDeg == 90 and buoyed.exertedBy == "fluid" and buoyed.magnitude == pytest.approx(lift, abs=1e-3)
        assert "drag" not in forces_of(answer, body.id)
    # The hint gives each box its own start and the top speed its drag holds it to.
    assert "no longer fall together" in answer.hint and "never faster than 1.22 m/s" in answer.hint and "3.66 m/s" in answer.hint


def test_in_air_they_fall_almost_together():
    answer = solve(preset("23-drop-two-boxes.json", medium="air"))
    assert all(9.79 < m.acceleration < 9.8 for m in answer.motion)
    assert "almost" in answer.hint


def test_a_body_lighter_than_the_honey_it_takes_the_room_of_rises_and_one_as_heavy_floats():
    rising = Scene(surfaces=[], bodies=[free("b1", "A", 0.2)], pulleys=[], ropes=[], appliedForces=[], medium="honey")
    answer = solve(rising)
    assert answer.motion[0].directionDeg == 90
    assert answer.motion[0].acceleration == pytest.approx((1420 * 0.0005 * 9.8 - 0.2 * 9.8) / 0.2, abs=1e-3)
    assert "rising" in answer.hint
    floating = Scene(surfaces=[], bodies=[free("b1", "A", 0.998, volume=1.0)], pulleys=[], ropes=[], appliedForces=[], medium="water")
    answer = solve(floating)
    assert answer.regime == "static" and "floats" in answer.hint


def test_on_a_floor_in_water_a_block_presses_with_its_weight_less_its_buoyancy():
    scene = Scene(surfaces=[floor()], bodies=[Body(id="b1", label="A", mass=2, surfaceId="s1", s=0.5, x=0, y=0)], pulleys=[], ropes=[], appliedForces=[], medium="water")
    answer = solve(scene)
    normal = forces_of(answer, "b1")["normal"][0]
    assert normal.magnitude == pytest.approx(2 * 9.8 - 998 * 0.0005 * 9.8, abs=1e-3)
    assert answer.regime == "static"


def test_a_block_lighter_than_the_fluid_on_a_floor_floats_off_it():
    scene = Scene(surfaces=[floor()], bodies=[Body(id="b1", label="A", mass=0.2, surfaceId="s1", s=0.5, x=0, y=0)], pulleys=[], ropes=[], appliedForces=[], medium="water")
    answer = solve(scene)
    assert not answer.supported and "floats up" in answer.reason


def test_a_block_sliding_down_a_slope_in_oil_says_the_drag_wears_its_acceleration_down():
    scene = Scene(surfaces=[floor(angleDeg=30, muS=0, muK=0)], bodies=[Body(id="b1", label="A", mass=2, surfaceId="s1", s=0.5, x=0, y=0)],
                  pulleys=[], ropes=[], appliedForces=[], medium="oil")
    answer = solve(scene)
    weight = 2 * 9.8 - 911 * 0.0005 * 9.8
    assert answer.acceleration == pytest.approx(weight * sin(radians(30)) / 2, abs=1e-3)
    assert "at first" in answer.hint and "drag of the oil" in answer.hint


def test_a_car_driving_through_water_feels_the_drag_against_it():
    car = Body(id="b1", label="A", mass=2, surfaceId="s1", s=0.2, x=0, y=0, shape="car", vx=3, vy=0)
    scene = Scene(surfaces=[floor()], bodies=[car], pulleys=[], ropes=[], appliedForces=[], medium="water")
    answer = solve(scene)
    resist = forces_of(answer, "b1")["drag"][0]
    assert resist.angleDeg == 180 and resist.exertedBy == "fluid"
    assert resist.magnitude == pytest.approx(drag(scene, car, 3), abs=1e-3)
    assert answer.motion[0].directionDeg == 180
    assert answer.motion[0].acceleration == pytest.approx(resist.magnitude / 2, abs=1e-3)
    assert "drags it back" in answer.hint


def test_a_ball_thrown_through_air_is_slowed_sideways_as_well():
    ball = free("b1", "A", 0.5, shape="ball", vx=10, vy=0)
    answer = solve(Scene(surfaces=[], bodies=[ball], pulleys=[], ropes=[], appliedForces=[], medium="air"))
    motion = answer.motion[0]
    # Down, and a little back against the throw.
    assert 180 < motion.directionDeg < 270
    assert "drag" in answer.hint


def test_a_pendulum_in_water_hangs_on_its_weight_less_its_buoyancy():
    bob = Body(id="b1", label="A", mass=2, surfaceId=None, s=0, x=200 + 160 * sin(radians(30)), y=100 + 160 * cos(radians(30)), shape="ball")
    scene = Scene(surfaces=[], bodies=[bob], pulleys=[], ropes=[], appliedForces=[], tethers=[Tether(id="t1", bodyId="b1", end="hook", hookX=200, hookY=100)], medium="water")
    answer = solve(scene)
    weight = 2 * 9.8 - 998 * 0.0005 * 9.8
    assert forces_of(answer, "b1")["tension"][0].magnitude == pytest.approx(weight * cos(radians(30)), abs=1e-2)
    assert answer.motion[0].acceleration == pytest.approx(weight / 2 * sin(radians(30)), abs=1e-2)
    light = scene.model_copy(update={"bodies": [bob.model_copy(update={"mass": 0.2})]})
    assert not solve(light).supported


def test_a_volume_must_be_sensible_and_the_medium_one_of_five():
    scene = Scene(surfaces=[], bodies=[free("b1", "A", 1, volume=0)], pulleys=[], ropes=[], appliedForces=[])
    assert [issue.code for issue in validate_scene(scene)] == ["volume_range"]
    with pytest.raises(ValidationError):
        Scene(surfaces=[], bodies=[], pulleys=[], ropes=[], appliedForces=[], medium="mercury")


def test_the_ai_reads_the_fluid_and_each_body_s_buoyancy_and_drag():
    water = physical_scene(preset("23-drop-two-boxes.json", medium="water"))
    assert water["medium"] == {"name": "water", "densityKgPerM3": 998.0, "viscosityPaS": 0.001}
    fluid = water["bodies"][0]["fluid"]
    assert fluid["volumeL"] == DEFAULT_VOLUME and fluid["buoyancyN"] == pytest.approx(4.8902, abs=1e-4)
    assert fluid["dragLinearNsPerM"] > 0 and fluid["dragQuadraticNs2PerM2"] > 0
    assert any("The whole scene is in water" in line for line in water["relations"])
    vacuum = physical_scene(preset("23-drop-two-boxes.json"))
    assert "medium" not in vacuum and "fluid" not in vacuum["bodies"][0]


def test_a_missing_buoyancy_and_a_drag_on_a_body_at_rest_are_explained():
    scene = preset("23-drop-two-boxes.json", medium="water")
    answer = solve(scene)
    missing = Finding(kind="missing", bodyId="b1", forceType="buoyancy", studentForceId=None, expectedAngleDeg=90, expectedMagnitude=4.89)
    assert "(Fb)" in phrase_template(missing, answer, scene)["explanation"]
    wrong = Finding(kind="wrong_magnitude", bodyId="b1", forceType="buoyancy", studentForceId="x", expectedAngleDeg=90, expectedMagnitude=4.89)
    assert "ρVg" in phrase_template(wrong, answer, scene)["explanation"]
    extra = Finding(kind="extra", bodyId="b1", forceType="drag", studentForceId="x", expectedAngleDeg=None, expectedMagnitude=None)
    assert "starts at rest" in phrase_template(extra, answer, scene)["explanation"]
    # Air resistance drawn in a fluid is the fluid's drag; in a vacuum it is left out of the problem.
    wind = Finding(kind="extra", bodyId="b1", forceType="air", studentForceId="x", expectedAngleDeg=None, expectedMagnitude=None)
    assert phrase_template(wind, answer, scene)["explanation"] == "The water's resistance is its drag (Fd), and it drags only on a body moving through it."
    vacuum = preset("23-drop-two-boxes.json")
    assert phrase_template(wind, solve(vacuum), vacuum)["explanation"] == "Air resistance is ignored in this problem."


def test_describe_sets_the_medium_and_a_volume_and_reads_them_back():
    given = Sketch.model_validate({"startsFrom": "nothing", "drawable": True, "reason": None, "g": 9.8, "medium": "oil",
                                   "surfaces": [{"id": "s1", "angleDeg": 0, "risesTo": "right", "muS": 0, "muK": 0, "blocks": [], "joinsPrevious": False}],
                                   "blocks": [{"label": "A", "massKg": 1, "on": None, "onBlock": None, "muS": None, "muK": None, "above": "s1", "heightM": 5, "volumeL": 200000}],
                                   "pulleys": [], "ropes": [], "touching": [], "pushes": [], "springs": [], "tethers": [], "notes": []})
    drawing = lay_out(given)
    assert drawing.scene.medium == "oil" and drawing.scene.bodies[0].volume == 100000
    assert any("volume" in note.text for note in drawing.notes)
    assert validate_scene(drawing.scene) == []
    back = read_back(drawing.scene)
    assert back.medium == "oil" and back.blocks[0].volumeL == 100000


# A seesaw let go tilted ----------------------------------------------------------------------------------------------

def plank(angle: float = 0.0, pivot: float = 0.5, length: float = 400, mass: float = 0.0, mu: tuple[float, float] = (0.5, 0.4)) -> Surface:
    """A seesaw turned to `angle` about its pivot, which stays at (300, 300)."""
    arm = pivot * length
    return Surface(id="s1", x=300 - arm * cos(radians(angle)), y=300 + arm * sin(radians(angle)), length=length, angleDeg=angle,
                   muS=mu[0], muK=mu[1], pivot=pivot, mass=mass)


def loaded(surface: Surface, *loads: tuple[str, float, float, str], medium: str = "vacuum") -> Scene:
    bodies = [Body(id=f"b{index + 1}", label=label, mass=mass, surfaceId="s1", s=s, x=0, y=0, shape=shape)
              for index, (label, mass, s, shape) in enumerate(loads)]
    return Scene(surfaces=[surface], bodies=bodies, pulleys=[], ropes=[], appliedForces=[], medium=medium)


def test_a_seesaw_tilts_at_most_until_its_low_end_rests_on_its_ground():
    low, high = seesaw_tilt(plank())
    # A 10 m plank pivoted in its middle: its 5 m arm, 0.2 m thick, comes down 1.6 m onto the ground.
    assert high == pytest.approx(16.36, abs=0.01) and low == pytest.approx(-high)
    assert validate_scene(loaded(plank(16))) == []
    assert [issue.code for issue in validate_scene(loaded(plank(17)))] == ["seesaw_tilt"]
    # A short arm never reaches the ground: it tilts as far as 45 degrees that way.
    assert seesaw_tilt(plank(pivot=0.1))[1] == 45


def test_a_tilted_seesaw_tips_across_its_plank_and_the_plank_pushes_with_w_cos_theta_plus_m_alpha_x():
    scene = loaded(plank(10, mu=(1.0, 0.8)), ("A", 10, 0.1, "block"), ("B", 2, 0.9, "block"))
    answer = solve(scene)
    theta, x = radians(10), 0.4 * 10
    alpha = cos(theta) * (10 * 9.8 * x - 2 * 9.8 * x) / (10 * x * x + 2 * x * x)
    a, b = {m.bodyId: m for m in answer.motion}["b1"], {m.bodyId: m for m in answer.motion}["b2"]
    assert a.acceleration == pytest.approx(alpha * x, abs=1e-3) and b.acceleration == pytest.approx(alpha * x, abs=1e-3)
    # Across the plank: A down and B up, at right angles to the plank.
    assert a.directionDeg == pytest.approx(280) and b.directionDeg == pytest.approx(100)
    normal = forces_of(answer, "b1")["normal"][0]
    assert normal.angleDeg == pytest.approx(100) and normal.magnitude == pytest.approx(10 * 9.8 * cos(theta) - 10 * alpha * x, abs=1e-3)
    friction = forces_of(answer, "b1")["friction"][0]
    assert friction.regime == "static" and friction.magnitude == pytest.approx(10 * 9.8 * sin(theta), abs=1e-3)
    assert "tips down on A's side" in answer.hint


def test_a_plank_resting_on_its_ground_stays_while_a_ball_rolls_down_it():
    low, high = seesaw_tilt(plank())
    scene = loaded(plank(high), ("A", 10, 0.1, "block"), ("B", 2, 0.9, "ball"))
    answer = solve(scene)
    assert [m.bodyId for m in answer.motion] == ["b2"]
    roll = answer.motion[0]
    assert roll.acceleration == pytest.approx(9.8 * sin(radians(high)) / (1 + 2 / 5), abs=1e-3)
    assert roll.directionDeg == pytest.approx(180 + high, abs=1e-3)
    assert "rests on its ground at its left end" in answer.hint and "B rolls down the plank" in answer.hint


def test_a_block_friction_cannot_hold_slides_down_the_tilted_plank():
    scene = loaded(plank(15, mu=(0.1, 0.1)), ("A", 2, 0.2, "block"), ("B", 2, 0.8, "block"))
    answer = solve(scene)
    friction = forces_of(answer, "b1")["friction"][0]
    assert friction.regime == "kinetic" and "slides down the plank" in answer.hint


def test_a_balanced_tilted_seesaw_stays_where_it_is():
    answer = solve(loaded(plank(8, mass=3), ("A", 2, 0.25, "block"), ("B", 4, 0.625, "block")))
    assert answer.regime == "static" and "stays where it is" in answer.hint


def test_a_seesaw_in_water_turns_on_its_loads_weights_less_their_buoyancy():
    scene = loaded(plank(0), ("A", 2, 0.1, "block"), ("B", 1, 0.9, "block"), medium="water")
    answer = solve(scene)
    lift, x = 998 * 0.0005 * 9.8, 4.0
    alpha = ((2 * 9.8 - lift) - (1 * 9.8 - lift)) * x / (3 * x * x)
    assert {m.bodyId: m for m in answer.motion}["b1"].acceleration == pytest.approx(alpha * x, abs=1e-3)
    assert "less the push of the water" in answer.hint


def test_the_ai_reads_a_tilted_seesaw_and_the_end_that_rests_on_its_ground():
    low, high = seesaw_tilt(plank())
    encoded = physical_scene(loaded(plank(high), ("A", 10, 0.1, "block")))
    assert encoded["surfaces"][0]["seesaw"]["restsOnGround"] == "left"
    assert any("tilted 16.3" in line and "right end up" in line for line in encoded["relations"])
    level = physical_scene(loaded(plank(0), ("A", 10, 0.1, "block")))
    assert "restsOnGround" not in level["surfaces"][0]["seesaw"]
    assert any("a level plank" in line for line in level["relations"])


def test_describe_draws_a_seesaw_tilted_and_keeps_the_tilt_within_its_ground():
    def seesaw(angle: float, rises: str = "left") -> Sketch:
        return Sketch.model_validate({"startsFrom": "nothing", "drawable": True, "reason": None, "g": 9.8,
                                      "surfaces": [{"id": "s1", "angleDeg": angle, "risesTo": rises, "muS": 0.5, "muK": 0.5, "blocks": ["A", "B"], "joinsPrevious": False,
                                                    "seesaw": True, "pivotAt": 0.5, "massKg": 0}],
                                      "blocks": [{"label": "A", "massKg": 10, "on": "s1", "onBlock": None, "muS": None, "muK": None},
                                                 {"label": "B", "massKg": 2, "on": "s1", "onBlock": None, "muS": None, "muK": None}],
                                      "pulleys": [], "ropes": [], "touching": [], "pushes": [], "springs": [], "tethers": [], "notes": []})
    drawing = lay_out(seesaw(10))
    tilted = drawing.scene.surfaces[0]
    assert tilted.angleDeg == -10 and validate_scene(drawing.scene) == []
    assert lay_out(read_back(drawing.scene)).scene == drawing.scene
    steep = lay_out(seesaw(40, "right"))
    assert 0 < steep.scene.surfaces[0].angleDeg <= seesaw_tilt(steep.scene.surfaces[0])[1] + 1e-6
    assert any("as far as its low end" in note.text for note in steep.notes)


def test_the_regime_strip_says_a_load_riding_a_seesaw_goes_down_and_one_sliding_along_it_goes_down_the_plank():
    from app.regimes import RegimeRequest, regime_strip
    # A heavy block that grips the tilted plank rides it down, whatever the friction: one state, "down".
    gripping = loaded(plank(-10, mu=(1.0, 0.8)), ("A", 10, 0.1, "block"), ("B", 2, 0.9, "ball"))
    strip = regime_strip(RegimeRequest(scene=gripping, elementId="s1", field="muS", low=0, high=1.5, scale="linear"))
    assert {(segment.regime, segment.way) for segment in strip.segments} == {("moving", "down")}
    # A level plank's loads go straight up or down too, never "to the left".
    level = loaded(plank(0), ("A", 10, 0.1, "block"), ("B", 2, 0.9, "block"))
    strip = regime_strip(RegimeRequest(scene=level, elementId="b1", field="mass", low=0.1, high=20, scale="log"))
    assert {segment.way for segment in strip.segments if segment.regime == "moving"} <= {"up", "down"}
