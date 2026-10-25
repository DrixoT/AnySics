from math import cos, radians, sin, tan

import pytest

from app.schemas import Scene
from app.solver import solve


def scene(*, bodies, surfaces=(), pulleys=(), ropes=(), applied=(), g=9.8) -> Scene:
    return Scene.model_validate({
        "g": g,
        "surfaces": list(surfaces),
        "bodies": list(bodies),
        "pulleys": list(pulleys),
        "ropes": list(ropes),
        "appliedForces": list(applied),
    })


def surface(*, angle=0, mu_s=0.5, mu_k=0.4, id="s1"):
    return {"id": id, "x": 0, "y": 0, "length": 500, "angleDeg": angle, "muS": mu_s, "muK": mu_k}


def body(id="a", label="A", mass=2, surface_id="s1", x=0, y=0):
    return {"id": id, "label": label, "mass": mass, "surfaceId": surface_id, "s": 0.5, "x": x, "y": y}


def b1_scene(*, mass_a=2, mass_b=3, angle=30, mu_s=0.4, mu_k=0.3, applied=()):
    return scene(
        surfaces=[surface(angle=angle, mu_s=mu_s, mu_k=mu_k)],
        bodies=[body(mass=mass_a), body("b", "B", mass_b, None, x=200, y=-100)],
        pulleys=[{"id": "p1", "x": 500 * cos(radians(angle)), "y": -500 * sin(radians(angle))}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        applied=applied,
    )


def assert_close(actual: float | None, expected: float) -> None:
    assert actual == pytest.approx(expected, abs=1e-3)


def test_case_1_flat_block_slides_under_small_push():
    result = solve(scene(
        surfaces=[surface()], bodies=[body()],
        applied=[{"id": "push", "bodyId": "a", "magnitude": 15, "angleDeg": 0}],
    ))
    assert result.supported and result.regime == "moving"
    assert_close(next(f.magnitude for f in result.forces if f.type == "normal"), 19.6)
    assert_close(result.maxStaticFriction, 9.8)
    assert_close(result.drive, 15)
    assert_close(next(f.magnitude for f in result.forces if f.type == "friction"), 7.84)
    assert_close(result.acceleration, 3.58)


def test_case_2_incline_slides_down():
    result = solve(scene(surfaces=[surface(angle=30, mu_s=0.3, mu_k=0.2)], bodies=[body()]))
    assert result.supported and result.regime == "moving"
    assert_close(next(f.magnitude for f in result.forces if f.type == "normal"), 16.974)
    assert_close(result.maxStaticFriction, 5.092)
    assert_close(result.drive, -9.8)
    assert_close(next(f.magnitude for f in result.forces if f.type == "friction"), 3.395)
    assert_close(result.acceleration, 3.2026)
    assert result.motion[0].directionDeg == 210


def test_case_3_running_rope_example():
    result = solve(b1_scene())
    assert result.supported and result.regime == "moving"
    assert_close(next(f.magnitude for f in result.forces if f.type == "normal"), 16.974)
    assert_close(result.drive, 19.6)
    assert_close(result.maxStaticFriction, 6.790)
    assert_close(result.acceleration, 2.9016)
    assert_close(result.tension, 20.695)
    assert [m.directionDeg for m in result.motion] == [30, 270]


def test_case_4_atwood_unequal_masses():
    result = solve(scene(
        bodies=[body("a", "A", 2, None), body("b", "B", 3, None)],
        pulleys=[{"id": "p1", "x": 100, "y": 0}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    ))
    assert result.supported and result.regime == "moving"
    assert_close(result.acceleration, 1.96)
    assert_close(result.tension, 23.52)
    assert [m.directionDeg for m in result.motion] == [90, 270]


def test_case_5_rope_boundary_is_static():
    result = solve(b1_scene(mass_b=1.8, mu_s=0.5, mu_k=0.3))
    assert result.supported and result.regime == "static"
    assert_close(result.drive, 7.84)
    assert_close(result.maxStaticFriction, 8.487)
    assert_close(result.tension, 17.64)
    friction = next(f for f in result.forces if f.type == "friction")
    assert_close(friction.magnitude, 7.84)
    assert friction.angleDeg == 210 and friction.regime == "static"


def test_case_6_flat_block_stays_under_push():
    result = solve(scene(
        surfaces=[surface(mu_s=1.5, mu_k=1.0)], bodies=[body()],
        applied=[{"id": "push", "bodyId": "a", "magnitude": 20, "angleDeg": 0}],
    ))
    assert result.supported and result.regime == "static"
    assert_close(result.maxStaticFriction, 29.4)
    friction = next(f for f in result.forces if f.type == "friction")
    assert_close(friction.magnitude, 20)
    assert friction.angleDeg == 180


def test_case_7_incline_exact_static_boundary():
    result = solve(scene(surfaces=[surface(angle=30, mu_s=tan(30 * 3.141592653589793 / 180), mu_k=0.3)], bodies=[body()]))
    assert result.supported and result.regime == "static"
    assert_close(abs(result.drive), result.maxStaticFriction)
    assert_close(result.acceleration, 0)


def test_case_8_equal_atwood_masses_stay_static():
    result = solve(scene(
        bodies=[body("a", "A", 2, None), body("b", "B", 2, None)],
        pulleys=[{"id": "p1", "x": 100, "y": 0}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    ))
    assert result.supported and result.regime == "static"
    assert_close(result.acceleration, 0)
    assert_close(result.tension, 19.6)
    assert result.motion == []


def test_case_9_upward_applied_force_lifts_block_and_is_unsupported():
    result = solve(scene(
        surfaces=[surface()], bodies=[body(mass=1)],
        applied=[{"id": "push", "bodyId": "a", "magnitude": 20, "angleDeg": 90}],
    ))
    assert not result.supported
    assert result.reason == "The push lifts the block off the surface, so make it smaller or aim it lower."


def test_case_10_normal_on_thirty_degree_incline():
    result = solve(scene(surfaces=[surface(angle=30)], bodies=[body()]))
    normal = next(f for f in result.forces if f.type == "normal")
    assert_close(normal.magnitude, 2 * 9.8 * (3**0.5 / 2))
    assert normal.angleDeg == 120


def test_case_11_flat_block_without_force_has_only_gravity_and_normal():
    result = solve(scene(surfaces=[surface()], bodies=[body()]))
    assert result.supported and result.regime == "static"
    assert {f.type for f in result.forces} == {"gravity", "normal"}
    assert result.motion == []


def test_case_12_flat_table_with_hanging_mass_moves():
    result = solve(b1_scene(mass_a=4, mass_b=1, angle=0, mu_s=0.2, mu_k=0.1))
    assert result.supported and result.regime == "moving"
    assert_close(result.drive, 9.8)
    assert_close(result.maxStaticFriction, 7.84)
    assert_close(result.acceleration, 1.176)
    assert_close(result.tension, 8.624)


def test_unsupported_setup_reports_reason():
    result = solve(scene(bodies=[body("a", "A", 2, None)]))
    assert not result.supported
    assert result.reason == "A hanging block needs a rope over a pulley."


def flat_b1(*, pulley_x, hanging_x, mass_a=2, mass_b=1, mu_s=0.2, mu_k=0.1, applied=()):
    return scene(
        surfaces=[surface(mu_s=mu_s, mu_k=mu_k)],
        bodies=[body(mass=mass_a), body("b", "B", mass_b, None, x=hanging_x, y=100)],
        pulleys=[{"id": "p1", "x": pulley_x, "y": 0}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        applied=applied,
    )


def test_pulley_behind_block_with_push_lifts_hanging_mass():
    result = solve(flat_b1(
        pulley_x=-50, hanging_x=-60,
        applied=[{"id": "push", "bodyId": "a", "magnitude": 30, "angleDeg": 0}],
    ))
    assert result.supported and result.regime == "moving"
    assert_close(result.drive, -20.2)
    assert_close(result.acceleration, 6.08)
    assert_close(result.tension, 15.88)
    directions = {m.bodyId: m.directionDeg for m in result.motion}
    assert directions == {"a": pytest.approx(0), "b": pytest.approx(90)}
    friction = next(f for f in result.forces if f.type == "friction")
    tension_on_a = next(f for f in result.forces if f.type == "tension" and f.bodyId == "a")
    assert_close(friction.angleDeg, 180)
    assert_close(tension_on_a.angleDeg, 180)


def test_push_toward_pulley_that_outruns_the_rope_is_unsupported():
    result = solve(flat_b1(
        pulley_x=600, hanging_x=610, mass_a=1, mu_s=0.5, mu_k=0.4,
        applied=[{"id": "push", "bodyId": "a", "magnitude": 100, "angleDeg": 0}],
    ))
    assert not result.supported
    assert result.reason == "The push would make the rope go slack, so make it smaller."


def test_upward_push_lifts_roped_block_and_is_unsupported():
    result = solve(flat_b1(
        pulley_x=600, hanging_x=610,
        applied=[{"id": "push", "bodyId": "a", "magnitude": 30, "angleDeg": 90}],
    ))
    assert not result.supported
    assert result.reason == "The push lifts the block off the surface, so make it smaller or aim it lower."


def test_force_on_hanging_block_is_unsupported():
    result = solve(scene(
        bodies=[body("a", "A", 2, None, x=-20, y=100), body("b", "B", 3, None, x=20, y=100)],
        pulleys=[{"id": "p1", "x": 0, "y": 0}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        applied=[{"id": "push", "bodyId": "a", "magnitude": 5, "angleDeg": 0}],
    ))
    assert not result.supported
    assert result.reason == "Apply the force to a block resting on a surface."


def test_pulley_left_of_a_flat_block_pulls_it_left():
    result = solve(scene(
        surfaces=[{"id": "s1", "x": 200, "y": 400, "length": 500, "angleDeg": 0, "muS": 0.2, "muK": 0.1}],
        bodies=[body(mass=2), body("b", "B", 1, None, x=150, y=500)],
        pulleys=[{"id": "p1", "x": 170, "y": 400}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    ))
    assert result.supported and result.regime == "moving"
    assert {m.bodyId: m.directionDeg for m in result.motion}["a"] == pytest.approx(180)
