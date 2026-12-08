"""The general solver on setups beyond the four classic ones, each checked against a hand-worked answer."""

import random
from math import cos, radians, sin, sqrt

import pytest

from app.schemas import Scene
from app.solver import is_classic, solve
from app.solver.compare import compare
from app.schemas import StudentForce
from app.solver.system import solve_system

G = 9.8


def close(actual, expected, tol=1e-3):
    assert actual == pytest.approx(expected, abs=tol)


def scene(**parts) -> Scene:
    data = {"g": G, "surfaces": [], "bodies": [], "pulleys": [], "ropes": [], "appliedForces": [], "springs": []}
    data.update(parts)
    return Scene.model_validate(data)


def flat(id="s1", x=200, y=500, length=500, angle=0, mu_s=0.3, mu_k=0.2):
    return {"id": id, "x": x, "y": y, "length": length, "angleDeg": angle, "muS": mu_s, "muK": mu_k}


def block(id, label, mass, surface="s1", s=0.5, x=0, y=0, **extra):
    return {"id": id, "label": label, "mass": mass, "surfaceId": surface, "s": s, "x": x, "y": y, **extra}


def force_of(result, body, kind, agent=None):
    found = [f for f in result.forces if f.bodyId == body and f.type == kind and (agent is None or f.exertedBy == agent)]
    assert len(found) == 1, found
    return found[0]


def accel(result, body):
    return next((m.acceleration for m in result.motion if m.bodyId == body), 0.0)


# -- rope chains --------------------------------------------------------------------------------------------------------
def test_pull_drags_a_second_block_tied_behind_it():
    result = solve(scene(
        surfaces=[flat()], bodies=[block("a", "A", 2, s=0.6), block("b", "B", 3, s=0.4)],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 30, "angleDeg": 0}],
    ))
    assert result.supported and result.regime == "moving"
    close(result.acceleration, (30 - 0.2 * 49) / 5)  # 4.04 m/s²
    close(result.tension, 3 * 4.04 + 0.2 * 29.4)  # 18.0 N
    close(force_of(result, "b", "tension").magnitude, 18.0)
    assert force_of(result, "b", "tension").angleDeg == 0  # pulled toward A, ahead of it
    assert force_of(result, "a", "tension").angleDeg == 180
    close(result.drive, 30)
    close(result.maxStaticFriction, 0.3 * 49)
    assert {m.bodyId: m.directionDeg for m in result.motion} == {"a": 0, "b": 0}
    assert "accelerate together at 4.04" in result.hint


def test_tied_blocks_at_rest_share_friction_and_leave_it_open():
    result = solve(scene(
        surfaces=[flat()], bodies=[block("a", "A", 2, s=0.6), block("b", "B", 3, s=0.4)],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 10, "angleDeg": 0}],
    ))
    assert result.regime == "static" and result.motion == []
    total = force_of(result, "a", "friction").magnitude + force_of(result, "b", "friction").magnitude
    close(total, 10)
    # Shared in proportion to what each can hold (μs·N), so 2:3 here, and marked as open.
    close(force_of(result, "a", "friction").magnitude, 4)
    assert force_of(result, "a", "friction").optional and force_of(result, "b", "tension").optional
    assert result.hint == "Friction can hold up to 14.7 N, more than the 10.0 N push, so nothing moves."


def test_push_on_the_rear_block_slackens_the_rope():
    result = solve(scene(
        surfaces=[flat(mu_s=0.5, mu_k=0.4)], bodies=[block("a", "A", 2, s=0.6), block("b", "B", 3, s=0.3)],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}],
        appliedForces=[{"id": "f1", "bodyId": "b", "magnitude": 20, "angleDeg": 0}],
    ))
    # B is pushed toward A: the rope goes slack, B slides alone, A feels nothing along the floor.
    close(accel(result, "b"), (20 - 0.4 * 29.4) / 3)
    close(accel(result, "a"), 0)
    assert not [f for f in result.forces if f.type == "tension" and f.magnitude > 0]


def hanging_table_hanging(mass_a=3, mass_b=2, mass_c=1, mu_s=0.2, mu_k=0.1):
    return scene(
        surfaces=[flat(mu_s=mu_s, mu_k=mu_k)],
        bodies=[block("a", "A", mass_a, None, x=180, y=650), block("b", "B", mass_b), block("c", "C", mass_c, None, x=720, y=650)],
        pulleys=[{"id": "p1", "x": 200, "y": 500}, {"id": "p2", "x": 700, "y": 500}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}, {"id": "r2", "fromBodyId": "b", "toBodyId": "c", "pulleyId": "p2"}],
    )


def test_hanging_table_hanging_moves_toward_the_heavier_side():
    result = solve(hanging_table_hanging())
    assert not is_classic(hanging_table_hanging())
    a = (3 * G - 1 * G - 0.1 * 2 * G) / 6  # 2.94 m/s²
    for body in ("a", "b", "c"):
        close(accel(result, body), a)
    directions = {m.bodyId: m.directionDeg for m in result.motion}
    assert directions == {"a": 270, "b": 180, "c": 90}
    close(force_of(result, "a", "tension").magnitude, 3 * (G - a))
    close(force_of(result, "c", "tension").magnitude, 1 * (G + a))
    # B feels both ropes: the left one pulls it left, the right one pulls it right.
    assert force_of(result, "b", "tension", "r1").angleDeg == 180
    assert force_of(result, "b", "tension", "r2").angleDeg == 0
    close(result.drive, 2 * G)
    close(result.maxStaticFriction, 0.2 * 2 * G)


def test_hanging_table_hanging_balanced_stays():
    result = solve(hanging_table_hanging(mass_a=2, mass_c=2))
    assert result.regime == "static"
    close(force_of(result, "a", "tension").magnitude, 2 * G)
    assert not [f for f in result.forces if f.type == "friction"]


def double_incline(mu=0.1, mu_k=0.05):
    left = {"id": "s1", "x": 100, "y": 500, "length": 300, "angleDeg": 30, "muS": mu, "muK": mu_k}
    apex = (100 + 300 * cos(radians(30)), 500 - 300 * sin(radians(30)))
    right = {"id": "s2", "x": apex[0], "y": apex[1], "length": 300, "angleDeg": -45, "muS": mu, "muK": mu_k}
    return scene(
        surfaces=[left, right],
        bodies=[block("a", "A", 2, "s1", s=0.5), block("b", "B", 3, "s2", s=0.5)],
        pulleys=[{"id": "p1", "x": apex[0], "y": apex[1] - 20}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    )


def test_double_incline_pulls_toward_the_steeper_heavier_side():
    result = solve(double_incline())
    down_a, down_b = 2 * G * sin(radians(30)), 3 * G * sin(radians(45))
    normals = 2 * G * cos(radians(30)) + 3 * G * cos(radians(45))
    a = (down_b - down_a - 0.05 * normals) / 5
    close(accel(result, "a"), a)
    close(accel(result, "b"), a)
    directions = {m.bodyId: m.directionDeg for m in result.motion}
    assert directions == {"a": 30, "b": 315}  # A up its slope, B down its slope
    close(force_of(result, "a", "tension").magnitude, 2 * a + down_a + 0.05 * 2 * G * cos(radians(30)))
    close(result.maxStaticFriction, 0.1 * normals)


# -- blocks pushing blocks ------------------------------------------------------------------------------------------------
def pushed_pair(force=20, mu_s=0.2, mu_k=0.1, on="a", angle=0):
    return scene(
        surfaces=[flat(mu_s=mu_s, mu_k=mu_k)],
        bodies=[block("a", "A", 2, s=0.4), block("b", "B", 3, s=0.4 + 56 / 500)],
        appliedForces=[{"id": "f1", "bodyId": on, "magnitude": force, "angleDeg": angle}],
    )


def test_push_moves_two_touching_blocks_and_names_the_contact_force():
    result = solve(pushed_pair())
    a = (20 - 0.1 * 49) / 5  # 3.02 m/s²
    close(accel(result, "a"), a)
    close(accel(result, "b"), a)
    contact = force_of(result, "b", "normal", "a")
    close(contact.magnitude, 3 * a + 0.1 * 29.4)  # 12.0 N
    assert contact.angleDeg == 0
    assert force_of(result, "a", "normal", "b").angleDeg == 180
    assert "A pushes B with 12.0 N" in result.hint


def test_pulling_the_front_block_away_parts_the_blocks():
    result = solve(pushed_pair(on="b", force=20))
    close(accel(result, "b"), (20 - 0.1 * 29.4) / 3)
    close(accel(result, "a"), 0)
    assert not [f for f in result.forces if f.type == "normal" and f.exertedBy in ("a", "b")]


def test_blocks_touching_on_a_slope_with_different_friction():
    # The lower block grips less, so it would run ahead: they part and slide separately.
    surface = flat(angle=30, mu_s=0.1, mu_k=0.1)
    result = solve(scene(surfaces=[surface], bodies=[block("a", "A", 2, s=0.3), block("b", "B", 2, s=0.3 + 56 / 500)]))
    a = G * (sin(radians(30)) - 0.1 * cos(radians(30)))
    close(accel(result, "a"), a)
    close(accel(result, "b"), a)


# -- stacked blocks -------------------------------------------------------------------------------------------------------
def stack(force, on, floor_mu=(0.0, 0.0), top_mu=(0.5, 0.3), top_mass=1, base_mass=4):
    return scene(
        surfaces=[flat(mu_s=floor_mu[0], mu_k=floor_mu[1])],
        bodies=[block("b", "B", base_mass), block("a", "A", top_mass, None, onBodyId="b", muS=top_mu[0], muK=top_mu[1])],
        appliedForces=[{"id": "f1", "bodyId": on, "magnitude": force, "angleDeg": 0}] if force else [],
    )


def test_stacked_blocks_move_together_when_friction_suffices():
    result = solve(stack(10, "b"))
    close(accel(result, "a"), 2.0)
    close(accel(result, "b"), 2.0)
    top = force_of(result, "a", "friction", "b")
    close(top.magnitude, 2.0)
    assert top.angleDeg == 0 and top.regime == "static"
    close(force_of(result, "b", "friction", "a").magnitude, 2.0)
    assert force_of(result, "b", "friction", "a").angleDeg == 180
    close(force_of(result, "b", "normal", "a").magnitude, G)
    assert force_of(result, "b", "normal", "a").angleDeg == 270
    close(force_of(result, "b", "normal", "s1").magnitude, 5 * G)
    assert "move together at 2.00" in result.hint


def test_stacked_top_block_slips_when_the_base_is_pulled_hard():
    result = solve(stack(40, "b"))
    close(accel(result, "a"), 0.3 * G)
    close(accel(result, "b"), (40 - 0.3 * G) / 4)
    assert force_of(result, "a", "friction", "b").regime == "kinetic"
    assert "slips" in result.hint


def test_push_on_the_top_block_slides_it_over_a_base_held_by_the_floor():
    result = solve(stack(6, "a", floor_mu=(0.2, 0.1), top_mu=(0.5, 0.4)))
    close(accel(result, "a"), 6 - 0.4 * G)
    close(accel(result, "b"), 0)
    floor = force_of(result, "b", "friction", "s1")
    close(floor.magnitude, 0.4 * G)
    assert floor.regime == "static" and floor.angleDeg == 180


def test_resting_stack_has_weight_carried_down():
    result = solve(stack(0, "b", floor_mu=(0.3, 0.2)))
    assert result.regime == "static"
    close(force_of(result, "b", "normal", "s1").magnitude, 5 * G)
    assert result.hint == "Friction holds both blocks, so nothing moves."


# -- vertical motion ------------------------------------------------------------------------------------------------------
def test_free_fall():
    result = solve(scene(bodies=[block("a", "A", 2, None, x=400, y=200)]))
    assert result.supported and result.regime == "moving"
    close(result.acceleration, G)
    assert result.motion[0].directionDeg == 270
    assert [f.type for f in result.forces] == ["gravity"]
    assert result.hint == "Only gravity acts, so the block falls at 9.80 m/s²."


def test_a_hand_lifting_a_block_in_the_air():
    result = solve(scene(bodies=[block("a", "A", 2, None, x=400, y=200)], appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 30, "angleDeg": 90}]))
    close(result.acceleration, (30 - 2 * G) / 2)
    assert result.motion[0].directionDeg == 90


def test_a_sideways_push_on_a_block_in_the_air_is_refused():
    result = solve(scene(bodies=[block("a", "A", 2, None, x=400, y=200)], appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 5, "angleDeg": 0}]))
    assert not result.supported and result.reason == "On a block in the air, aim the push straight up or down."


def hook(stretch_m, mass=1.0, k=20.0, rest=1.0):
    y = 400
    top = y - 28
    hook_y = top - (rest + stretch_m) * 40
    return scene(bodies=[block("a", "A", mass, None, x=400, y=y)], springs=[{"id": "k1", "bodyId": "a", "end": "hook", "k": k, "rest": rest, "hookY": hook_y}])


def test_released_at_its_natural_length_a_hanging_spring_block_starts_at_g():
    result = solve(hook(0))
    close(result.acceleration, G)
    assert result.motion[0].directionDeg == 270
    assert not [f for f in result.forces if f.type == "spring"]


def test_hanging_spring_block_at_equilibrium_hangs_still():
    result = solve(hook(G / 20))
    assert result.regime == "static"
    close(force_of(result, "a", "spring").magnitude, G)
    assert force_of(result, "a", "spring").angleDeg == 90


def test_hanging_spring_block_stretched_past_equilibrium_starts_up():
    result = solve(hook(1.0))
    close(result.acceleration, 20 * 1.0 - G)
    assert result.motion[0].directionDeg == 90


# -- the classic setups are unchanged ----------------------------------------------------------------------------------------
def test_classic_scenes_keep_their_solver_and_the_general_one_agrees():
    rng = random.Random(3)
    for _ in range(300):
        angle = rng.choice([0, rng.uniform(0, 70)])
        surface = {"id": "s1", "x": 100, "y": 500, "length": 500, "angleDeg": angle, "muS": 0.4, "muK": 0.3}
        end = (100 + 500 * cos(radians(angle)), 500 - 500 * sin(radians(angle)))
        data = scene(
            surfaces=[surface],
            bodies=[block("a", "A", round(rng.uniform(0.5, 6), 1), s=0.5), block("b", "B", round(rng.uniform(0.5, 6), 1), None, x=end[0] + 20, y=end[1] + 150)],
            pulleys=[{"id": "p1", "x": end[0], "y": end[1]}],
            ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        )
        assert is_classic(data)
        old, new = solve(data), solve_system(data)
        assert old.regime == new.regime
        close(old.acceleration, new.acceleration)
        close(old.tension, new.tension)
        assert sorted((f.bodyId, f.type, round(f.magnitude, 3), f.angleDeg) for f in old.forces) == \
            sorted((f.bodyId, f.type, round(f.magnitude, 3), f.angleDeg) for f in new.forces)


# -- exercise matching with two forces of one kind -----------------------------------------------------------------------------
def test_a_block_with_two_ropes_needs_both_tensions():
    reference = solve(hanging_table_hanging())
    left = force_of(reference, "b", "tension", "r1")
    student = [StudentForce(id="t1", bodyId="b", type="tension", exertedBy="r1", angleDeg=left.angleDeg)]
    findings = [(f.kind, f.bodyId, f.forceType) for f in compare(reference, student)]
    assert ("missing", "b", "tension") in findings
    assert not [f for f in findings if f[0] in ("misdirected", "wrong_agent", "extra") and f[1] == "b"]


def test_two_tensions_drawn_with_swapped_agents_are_named():
    reference = solve(hanging_table_hanging())
    student = [
        StudentForce(id="t1", bodyId="b", type="tension", exertedBy="r2", angleDeg=180),
        StudentForce(id="t2", bodyId="b", type="tension", exertedBy="r1", angleDeg=0),
    ]
    kinds = sorted(f.kind for f in compare(reference, student) if f.bodyId == "b" and f.forceType == "tension")
    assert kinds == ["misdirected", "misdirected"]


def test_open_forces_are_never_missing():
    reference = solve(scene(
        surfaces=[flat()], bodies=[block("a", "A", 2, s=0.6), block("b", "B", 3, s=0.4)],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 10, "angleDeg": 0}],
    ))
    required = [f for f in reference.forces if not f.optional]
    student = [StudentForce(id=f"s{i}", bodyId=f.bodyId, type=f.type, exertedBy=f.exertedBy, angleDeg=f.angleDeg) for i, f in enumerate(required)]
    assert {finding.kind for finding in compare(reference, student)} == {"optional"}


# -- walls --------------------------------------------------------------------------------------------------------------
def against_wall(push=None, angle=90, mu_s=0.5, mu_k=0.4, mass=2):
    """A block resting against a wall: at 90° the wall stands to its right, at -90° to its left."""
    return scene(
        surfaces=[flat(x=400, y=500 if angle > 0 else 200, length=300, angle=angle, mu_s=mu_s, mu_k=mu_k)],
        bodies=[block("a", "A", mass)],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": push[0], "angleDeg": push[1]}] if push else [],
    )


def test_a_push_holds_a_block_against_a_wall_when_friction_suffices():
    result = solve(against_wall((50, 0)))
    assert result.supported and result.regime == "static"
    assert not is_classic(against_wall((50, 0)))
    normal, friction = force_of(result, "a", "normal", "s1"), force_of(result, "a", "friction", "s1")
    close(normal.magnitude, 50)
    assert normal.angleDeg == 180  # the wall on the right pushes the block left
    close(friction.magnitude, 2 * G)  # friction carries the whole weight, straight up
    assert (friction.angleDeg, friction.regime) == (90, "static")
    close(result.maxStaticFriction, 0.5 * 50)


def test_a_weaker_push_lets_the_block_slide_down_the_wall():
    result = solve(against_wall((30, 0)))
    assert result.regime == "moving"
    close(result.acceleration, (2 * G - 0.4 * 30) / 2)  # 3.8 m/s²
    assert result.motion[0].directionDeg == 270
    assert force_of(result, "a", "friction").regime == "kinetic"


def test_with_nothing_pressing_it_a_block_falls_down_the_wall_without_friction():
    result = solve(against_wall())
    close(result.acceleration, G)
    assert not [f for f in result.forces if f.type == "friction"]
    assert "Nothing presses the block against the wall" in result.hint


def test_a_push_away_from_the_wall_is_refused():
    result = solve(against_wall((30, 180)))
    assert not result.supported
    assert result.reason == "The push pulls the block off the wall, so aim it at the wall."


def test_a_wall_on_the_left_mirrors_one_on_the_right():
    right, left = solve(against_wall((30, 0))), solve(against_wall((30, 180), angle=-90))
    close(left.acceleration, right.acceleration)
    assert force_of(left, "a", "normal").angleDeg == 0
    assert left.motion[0].directionDeg == 270


def test_a_push_tilted_up_presses_and_lifts():
    # 40 N at 30° above the horizontal: 34.6 N into the wall, 20 N up against a 19.6 N weight.
    result = solve(against_wall((40, 30)))
    assert result.regime == "static"
    friction = force_of(result, "a", "friction")
    close(friction.magnitude, 40 * sin(radians(30)) - 2 * G)
    assert friction.angleDeg == 270  # it holds the block from rising
    close(force_of(result, "a", "normal").magnitude, 40 * cos(radians(30)))


def test_two_blocks_pressed_against_a_wall_share_its_friction():
    pressed = scene(
        surfaces=[flat(x=400, y=500, length=300, angle=90, mu_s=0.6, mu_k=0.4)],
        bodies=[block("a", "A", 2), block("b", "B", 1, None, onBodyId="a", muS=0.5, muK=0.3)],
        appliedForces=[{"id": "f1", "bodyId": "b", "magnitude": 80, "angleDeg": 0}],
    )
    result = solve(pressed)
    assert result.regime == "static"
    close(force_of(result, "a", "friction", "s1").magnitude, 3 * G)  # the wall holds both
    close(force_of(result, "b", "friction", "a").magnitude, 1 * G)  # A holds B
    close(force_of(result, "a", "normal", "s1").magnitude, 80)


# -- round bodies that roll ---------------------------------------------------------------------------------------------


def rolling(shape="ball", angle=30, mu_s=0.5, mu_k=0.4, mass=2, push=None):
    """A round body on a slope (or a floor, at 0°), with a push at its centre when given."""
    return scene(
        surfaces=[flat(x=100, y=400, length=400, angle=angle, mu_s=mu_s, mu_k=mu_k)],
        bodies=[block("a", "A", mass, shape=shape)],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": push[0], "angleDeg": push[1]}] if push else [],
    )


@pytest.mark.parametrize(("shape", "k"), [("ball", 2 / 5), ("cylinder", 1 / 2), ("ring", 1.0)])
def test_a_round_body_rolls_down_a_slope_slower_than_a_block_slides(shape, k):
    # a = g sin θ / (1 + k), and the friction that turns it is k·m·a, up the slope.
    result = solve(rolling(shape))
    assert not is_classic(rolling(shape))
    a = G * sin(radians(30)) / (1 + k)
    assert result.regime == "moving"
    close(result.acceleration, a)
    assert result.motion[0].directionDeg == 210
    friction = force_of(result, "a", "friction")
    close(friction.magnitude, k * 2 * a)
    assert (friction.angleDeg, friction.regime) == (30, "static")
    assert result.hint == f"Friction gives the {shape} the {k * 2 * a:.1f} N it needs to roll without slipping, less than its {0.5 * 2 * G * cos(radians(30)):.1f} N limit, so it rolls down the slope at {a:.2f} m/s²."


def test_a_round_body_slips_when_friction_cannot_turn_it_fast_enough():
    # It would need 2/7 of mg sin θ = 2.8 N; μs·N is only 1.7 N, so it slips and slides like a block, with kinetic friction.
    result = solve(rolling(mu_s=0.1, mu_k=0.08))
    normal = 2 * G * cos(radians(30))
    close(result.acceleration, G * sin(radians(30)) - 0.08 * normal / 2)
    friction = force_of(result, "a", "friction")
    assert friction.regime == "kinetic"
    close(friction.magnitude, 0.08 * normal)
    assert result.hint.startswith("The ball needs 2.8 N of friction to roll without slipping but can get only 1.7 N, so it slips")


def test_a_round_body_on_ice_slides_without_turning():
    result = solve(rolling("cylinder", mu_s=0, mu_k=0))
    close(result.acceleration, G * sin(radians(30)))
    assert not [force for force in result.forces if force.type == "friction"]
    assert result.hint == "Nothing grips the cylinder, so it slides down the slope at 4.90 m/s² without turning."


def test_a_ball_at_rest_on_a_floor_feels_no_friction():
    result = solve(rolling(angle=0))
    assert result.regime == "static"
    assert not [force for force in result.forces if force.type == "friction"]
    assert result.hint == "Nothing pulls the ball along the surface, so it stays put."


def test_a_push_rolls_a_ball_however_small_and_friction_pulls_back():
    # A block would need more than μs·mg = 9.8 N to move; a ball rolls under any push, at F / (1 + 2/5) m.
    result = solve(rolling(angle=0, push=(5, 0)))
    assert result.regime == "moving"
    close(result.acceleration, 5 / (1.4 * 2))
    friction = force_of(result, "a", "friction")
    close(friction.magnitude, 0.4 * 5 / 1.4)
    assert (friction.angleDeg, friction.regime) == (180, "static")


def test_a_cylinder_pulled_up_a_slope_over_a_pulley_rolls_with_the_hanging_block():
    # 3 kg hangs; the 2 kg cylinder climbs: a = (3g - 2g sin 30) / (3 + 2·3/2), friction pulls the cylinder back down.
    pulled = scene(
        surfaces=[flat(x=100, y=400, length=400, angle=30, mu_s=0.5, mu_k=0.4)],
        bodies=[block("a", "A", 2, s=0.4, shape="cylinder"), block("b", "B", 3, None, x=500, y=300)],
        pulleys=[{"id": "p1", "x": 446, "y": 200}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    )
    result = solve(pulled)
    a = (3 * G - 2 * G * 0.5) / 6
    close(result.acceleration, a)
    close(result.tension, 3 * (G - a))
    friction = force_of(result, "a", "friction")
    close(friction.magnitude, 0.5 * 2 * a)
    assert friction.angleDeg == 210
    assert result.hint == f"The 19.6 N pull is not balanced, so everything accelerates together at {a:.2f} m/s², and A rolls without slipping."


def test_only_a_block_can_hold_a_ball_pressed_against_it_at_rest():
    # The block's friction holds the 5 N push; at rest the ball can give no friction at all, so it only counts the block's.
    pair = scene(
        surfaces=[flat(mu_s=0.5, mu_k=0.4)],
        bodies=[block("a", "A", 2, s=0.4, shape="ball"), block("b", "B", 2, s=0.4 + 56 / 500)],
        appliedForces=[{"id": "f1", "bodyId": "b", "magnitude": 5, "angleDeg": 180}],
    )
    result = solve(pair)
    assert result.regime == "static"
    assert not [force for force in result.forces if force.type == "friction" and force.bodyId == "a"]
    close(force_of(result, "b", "friction").magnitude, 5)
    assert result.hint == "Friction can hold up to 9.8 N, more than the 5.0 N push, so nothing moves."


def test_a_ball_pressed_against_a_wall_rolls_down_it():
    pressed = scene(
        surfaces=[flat(x=400, y=500, length=300, angle=90, mu_s=0.5, mu_k=0.4)],
        bodies=[block("a", "A", 2, shape="ball")],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 40, "angleDeg": 0}],
    )
    result = solve(pressed)
    close(result.acceleration, G / 1.4)
    assert result.motion[0].directionDeg == 270
    friction = force_of(result, "a", "friction")
    assert (friction.angleDeg, friction.regime) == (90, "static")
    assert result.hint.startswith("Friction gives the ball the 5.6 N it needs to roll without slipping")


def test_a_ball_a_cylinder_and_a_ring_race_down_equal_slopes():
    # Each rolls on its own slope at g sin θ / (1 + k): the ball first, the ring last; a block on ice slides past them all.
    lanes = [flat(id=f"s{i}", x=260, y=300 + 210 * i, length=380, angle=20, mu_s=0.5, mu_k=0.4) for i in range(3)]
    race = scene(surfaces=lanes, bodies=[block("a", "A", 2, surface="s0", s=0.85, shape="ball"),
                                         block("b", "B", 2, surface="s1", s=0.85, shape="cylinder"),
                                         block("c", "C", 2, surface="s2", s=0.85, shape="ring")])
    result = solve(race)
    rates = {m.bodyId: m.acceleration for m in result.motion}
    for body, k in (("a", 2 / 5), ("b", 1 / 2), ("c", 1.0)):
        close(rates[body], G * sin(radians(20)) / (1 + k))
    assert result.hint == ("The bodies do not all move together: the ball A rolls at 2.39 m/s², the cylinder B rolls at "
                           "2.23 m/s², the ring C rolls at 1.68 m/s².")
    # On ice the ring slides without turning, and a ball that cannot get enough grip slips.
    icy = scene(surfaces=[*lanes[:2], flat(id="s2", x=260, y=720, length=380, angle=20, mu_s=0, mu_k=0)], bodies=race.model_dump()["bodies"])
    assert solve(icy).hint.endswith("the ring C slides at 3.35 m/s².")
    steep = scene(surfaces=[flat(id=f"s{i}", x=260, y=300 + 210 * i, length=380, angle=60, mu_s=0.1, mu_k=0.1) for i in range(3)],
                  bodies=race.model_dump()["bodies"])
    assert "the ball A slips at" in solve(steep).hint


# -- pulleys with mass --------------------------------------------------------------------------------------------------
def atwood(mass_a, mass_b, pulley_mass):
    return scene(
        bodies=[block("a", "A", mass_a, surface=None, x=468, y=340), block("b", "B", mass_b, surface=None, x=532, y=340)],
        pulleys=[{"id": "p1", "x": 500, "y": 160, "mass": pulley_mass}],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    )


def test_a_pulley_with_mass_takes_half_its_mass_times_a_to_turn():
    # Atwood: a = (mB − mA) g / (mA + mB + M/2), and the rope pulls the side it runs toward harder by M a / 2.
    massless = solve(atwood(2, 3, 0))
    assert is_classic(atwood(2, 3, 0)) and not is_classic(atwood(2, 3, 2))
    result = solve(atwood(2, 3, 2))
    a = (3 - 2) * G / (2 + 3 + 1)
    assert result.supported and result.regime == "moving"
    close(result.acceleration, a)
    assert result.acceleration < massless.acceleration
    pull_a, pull_b = force_of(result, "a", "tension", "r1"), force_of(result, "b", "tension", "r1")
    close(pull_a.magnitude, 2 * (G + a))  # 22.87 N on the rising side
    close(pull_b.magnitude, 3 * (G - a))  # 24.50 N on the falling side
    close(pull_b.magnitude - pull_a.magnitude, 0.5 * 2 * a)
    close(result.tension, pull_a.magnitude)  # the first block's side
    close(result.drive, G)
    assert {m.bodyId: m.directionDeg for m in result.motion} == {"a": 90, "b": 270}
    assert result.hint == ("The 9.8 N pull is not balanced, so the blocks accelerate together at 1.63 m/s², and turning the 2.0 kg "
                           "pulley takes 1.6 N, so the rope pulls B with 24.5 N and A with 22.9 N.")


def test_a_pulley_with_mass_at_rest_pulls_both_sides_alike():
    result = solve(scene(
        surfaces=[flat(mu_s=1.2, mu_k=1.0)], bodies=[block("a", "A", 2, s=0.5), block("b", "B", 2, surface=None, x=720, y=660)],
        pulleys=[{"id": "p1", "x": 700, "y": 500, "mass": 4}], ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    ))
    assert result.regime == "static"
    close(force_of(result, "a", "tension").magnitude, 2 * G)
    close(force_of(result, "b", "tension").magnitude, 2 * G)


def test_a_block_on_a_rough_table_drags_a_pulley_with_mass_round():
    result = solve(scene(
        surfaces=[flat(mu_s=0.3, mu_k=0.2)], bodies=[block("a", "A", 4, s=0.5), block("b", "B", 2, surface=None, x=720, y=660)],
        pulleys=[{"id": "p1", "x": 700, "y": 500, "mass": 4}], ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
    ))
    a = (2 * G - 0.2 * 4 * G) / (4 + 2 + 2)  # 1.47 m/s²
    close(result.acceleration, a)
    close(force_of(result, "a", "tension").magnitude, 4 * a + 0.2 * 4 * G)
    close(force_of(result, "b", "tension").magnitude, 2 * (G - a))
    close(result.drive, 2 * G)
    close(result.maxStaticFriction, 0.3 * 4 * G)


def test_one_side_of_a_rope_over_a_pulley_with_mass_goes_slack_on_its_own():
    # A shoves A toward the pulley faster than the rope can follow: its side goes slack, and B still has to turn the
    # pulley as it falls, so it falls at mB g / (mB + M/2), not at g.
    result = solve(scene(
        surfaces=[flat(mu_s=0, mu_k=0)], bodies=[block("a", "A", 2, s=0.5), block("b", "B", 2, surface=None, x=720, y=660)],
        pulleys=[{"id": "p1", "x": 700, "y": 500, "mass": 4}], ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": 60, "angleDeg": 0}],
    ))
    close(accel(result, "a"), 30)
    close(accel(result, "b"), 2 * G / (2 + 2))
    close(force_of(result, "b", "tension").magnitude, 2 * 2 * G / 4)
    assert not [f for f in result.forces if f.bodyId == "a" and f.type == "tension"]


def test_a_pulley_needs_a_mass_of_zero_or_more():
    result = solve(atwood(2, 3, -1))
    assert not result.supported and result.reason == "Give the pulley a mass of zero or more."


# -- ropes tied to a post -------------------------------------------------------------------------------------------------
def tied(end, angle=30, mu_s=0.0, mu_k=0.0, push=None, mass=2, shape=None):
    extra = {"shape": shape} if shape else {}
    return scene(
        surfaces=[flat(angle=angle, mu_s=mu_s, mu_k=mu_k)], bodies=[block("a", "A", mass, **extra)],
        tethers=[{"id": "t1", "bodyId": "a", "end": end}],
        appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": push[0], "angleDeg": push[1]}] if push else [],
    )


def test_a_rope_to_the_top_of_a_smooth_slope_holds_the_block_with_mg_sin_theta():
    data = tied(1)
    assert not is_classic(data)
    result = solve(data)
    assert result.supported and result.regime == "static" and result.motion == []
    close(result.tension, 2 * G * sin(radians(30)))  # 9.8 N
    pull = force_of(result, "a", "tension", "t1")
    assert pull.angleDeg == 30 and not pull.optional  # up the slope, toward the post
    assert result.hint == "The rope to the post pulls the block up the slope with 9.8 N, just enough to balance the pull down the slope, so it stays put."


def test_a_rope_to_the_bottom_of_the_slope_goes_slack_as_the_block_slides_toward_it():
    result = solve(tied(0))
    assert result.regime == "moving"
    close(result.acceleration, G * sin(radians(30)))
    assert result.motion[0].directionDeg == 210
    assert not [f for f in result.forces if f.type == "tension"]
    close(result.tension, 0)
    assert result.hint == "The 9.8 N pull is not balanced, so the block accelerates at 4.90 m/s², and the rope to the post goes slack."


def test_friction_holds_what_it_can_and_the_rope_takes_the_rest():
    result = solve(tied(1, mu_s=0.3, mu_k=0.2))
    limit = 0.3 * 2 * G * cos(radians(30))  # 5.09 N
    assert result.regime == "static"
    friction, pull = force_of(result, "a", "friction"), force_of(result, "a", "tension", "t1")
    close(friction.magnitude, limit)
    close(pull.magnitude, 2 * G * sin(radians(30)) - limit)  # 4.71 N
    assert friction.angleDeg == 30 and pull.angleDeg == 30
    assert friction.optional and pull.optional  # the laws leave the share open: any split that adds up is right
    assert result.hint == "Friction holds 5.1 N of the 9.8 N pull down the slope, and the rope to the post takes the other 4.7 N, so nothing moves."


def test_a_rope_to_a_post_stays_slack_while_friction_alone_holds_the_block():
    result = solve(tied(1, mu_s=0.8, mu_k=0.6))
    assert result.regime == "static"
    assert not [f for f in result.forces if f.type == "tension"]
    close(force_of(result, "a", "friction").magnitude, 9.8)
    assert not force_of(result, "a", "friction").optional
    assert result.hint == "Friction can hold up to 13.6 N, more than the 9.8 N pull, so nothing moves, and the rope to the post stays slack."


def test_a_rope_to_a_post_pulls_against_a_push_away_but_not_toward_it():
    away = solve(tied(0, angle=0, push=(10, 0)))
    assert away.regime == "static"
    close(force_of(away, "a", "tension", "t1").magnitude, 10)
    assert force_of(away, "a", "tension", "t1").angleDeg == 180
    assert away.hint == "The rope to the post pulls the block to the left with 10.0 N, just enough to balance the push to the right, so it stays put."
    toward = solve(tied(0, angle=0, push=(10, 180)))
    assert toward.regime == "moving"
    close(toward.acceleration, 5)
    assert toward.hint.endswith("so the block accelerates at 5.00 m/s², and the rope to the post goes slack.")


def test_a_rope_to_a_post_holds_a_chain_of_blocks():
    result = solve(scene(
        surfaces=[flat(mu_s=0, mu_k=0)], bodies=[block("a", "A", 2, s=0.3), block("b", "B", 3, s=0.6)],
        ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}], tethers=[{"id": "t1", "bodyId": "a", "end": 0}],
        appliedForces=[{"id": "f1", "bodyId": "b", "magnitude": 12, "angleDeg": 0}],
    ))
    assert result.regime == "static"
    close(force_of(result, "a", "tension", "t1").magnitude, 12)
    close(force_of(result, "b", "tension", "r1").magnitude, 12)
    close(result.tension, 12)  # the first rope's
    assert result.hint == "The rope to the post pulls A to the left with 12.0 N and holds everything still."


def test_a_rope_to_a_post_takes_what_friction_along_a_chain_cannot_hold():
    def chain(push):
        return solve(scene(
            surfaces=[flat(mu_s=0.3, mu_k=0.2)], bodies=[block("a", "A", 2, s=0.3), block("b", "B", 2, s=0.6)],
            ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": None}], tethers=[{"id": "t1", "bodyId": "a", "end": 0}],
            appliedForces=[{"id": "f1", "bodyId": "b", "magnitude": push, "angleDeg": 0}],
        ))
    held = chain(10)  # friction can hold 11.8 N
    assert held.regime == "static" and not [f for f in held.forces if f.exertedBy == "t1"]
    assert held.hint.endswith("so nothing moves, and the rope to the post stays slack.")
    pulled = chain(12)
    close(force_of(pulled, "a", "tension", "t1").magnitude, 12 - 2 * 0.3 * 2 * G)  # 0.24 N
    close(force_of(pulled, "a", "friction").magnitude, 0.3 * 2 * G)
    close(force_of(pulled, "b", "friction").magnitude, 0.3 * 2 * G)
    assert pulled.hint == "Friction cannot hold everything on its own, so the rope to the post pulls A to the left with 0.2 N, and nothing moves."


def test_a_rope_to_the_bottom_post_holds_a_block_a_hanging_one_pulls_up_the_slope():
    top = (200 + 500 * cos(radians(30)), 500 - 500 * sin(radians(30)))
    result = solve(scene(
        surfaces=[flat(angle=30, mu_s=0, mu_k=0)], bodies=[block("a", "A", 2), block("b", "B", 4, None, x=top[0] + 20, y=top[1] + 150)],
        pulleys=[{"id": "p1", "x": top[0], "y": top[1]}], ropes=[{"id": "r1", "fromBodyId": "a", "toBodyId": "b", "pulleyId": "p1"}],
        tethers=[{"id": "t1", "bodyId": "a", "end": 0}],
    ))
    assert result.regime == "static"
    close(force_of(result, "a", "tension", "r1").magnitude, 4 * G)
    close(force_of(result, "a", "tension", "t1").magnitude, 4 * G - 2 * G * sin(radians(30)))  # 29.4 N
    assert force_of(result, "a", "tension", "t1").angleDeg == 210


def test_a_rope_to_a_hook_holds_a_hanging_block_until_a_push_lifts_it():
    def hooked(push=None):
        return scene(bodies=[block("a", "A", 2, None, x=400, y=300)], tethers=[{"id": "t1", "bodyId": "a", "end": "hook", "hookY": 150}],
                     appliedForces=[{"id": "f1", "bodyId": "a", "magnitude": push[0], "angleDeg": push[1]}] if push else [])
    still = solve(hooked())
    assert still.regime == "static"
    close(force_of(still, "a", "tension", "t1").magnitude, 2 * G)
    assert force_of(still, "a", "tension", "t1").angleDeg == 90
    assert still.hint == "The rope to the hook pulls the block up with 19.6 N, just enough to balance the pull down, so it stays put."
    lifted = solve(hooked((30, 90)))
    close(lifted.acceleration, (30 - 2 * G) / 2)
    assert lifted.motion[0].directionDeg == 90
    assert lifted.hint.endswith("so the block accelerates up at 5.20 m/s², and the rope to the hook goes slack.")
    pressed = solve(hooked((10, 270)))
    close(force_of(pressed, "a", "tension", "t1").magnitude, 2 * G + 10)


def test_a_ball_tied_to_the_top_of_a_slope_hangs_on_the_rope_alone():
    result = solve(tied(1, mu_s=0.5, mu_k=0.4, shape="ball"))
    assert result.regime == "static"
    close(force_of(result, "a", "tension", "t1").magnitude, 9.8)
    assert not [f for f in result.forces if f.type == "friction"]  # friction only turns a ball, and it does not turn


@pytest.mark.parametrize("tether, code", [
    ({"id": "t1", "bodyId": "a", "end": "hook", "hookY": 100}, "tether_unknown_ref"),  # a hook for a block on a surface
    ({"id": "t1", "bodyId": "zz", "end": 0}, "tether_unknown_ref"),
    ({"id": "t1", "bodyId": "h", "end": 1}, "tether_unknown_ref"),  # a post for a block in the air
    ({"id": "t1", "bodyId": "h", "end": "hook", "hookY": 290}, "tether_hook"),  # a hook below the block's top
    ({"id": "t1", "bodyId": "h", "end": "hook"}, "tether_hook"),
])
def test_a_rope_to_a_post_needs_a_block_and_a_post_that_fit(tether, code):
    from app.schemas import validate_scene
    data = scene(surfaces=[flat()], bodies=[block("a", "A", 2), block("h", "B", 1, None, x=600, y=300)], tethers=[tether])
    assert [issue.code for issue in validate_scene(data)] == [code]


def test_a_block_is_tied_to_one_post_at_most():
    from app.schemas import validate_scene
    data = scene(surfaces=[flat()], bodies=[block("a", "A", 2)], tethers=[{"id": "t1", "bodyId": "a", "end": 0}, {"id": "t2", "bodyId": "a", "end": 1}])
    assert [issue.code for issue in validate_scene(data)] == ["tether_one"]
    assert solve(data).reason == "Tie a block to one post at most."
