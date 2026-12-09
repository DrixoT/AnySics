"""The student's `a` arrow: each body's acceleration, judged beside its forces and worded for the student."""

import json

from app import llm
from app.hints import ALL_RIGHT, ALL_RIGHT_WITH_A, advice_template, diagnosis, size_advice, templates
from app.schemas import Analysis, Force, Motion, StudentForce
from app.solver import compare, solve
from app.solver.compare import body_acceleration
from tests.test_solver import body, scene, surface


def arrow(**values) -> StudentForce:
    return StudentForce.model_validate({"id": "sf1", "bodyId": "a", "exertedBy": "s1", "magnitude": None, **values})


def acceleration(**values) -> StudentForce:
    return arrow(**{"id": "acc", "type": "acceleration", "exertedBy": "", **values})


def sliding():
    """A block sliding down a 30° slope: it accelerates down the slope."""
    return scene(surfaces=[surface(angle=30, mu_s=0.2, mu_k=0.1)], bodies=[body()])


def resting():
    """A block held by friction on a 30° slope: its forces cancel, so a = 0."""
    return scene(surfaces=[surface(angle=30, mu_s=0.6, mu_k=0.5)], bodies=[body()])


def forces_of(reference: Analysis) -> list[StudentForce]:
    return [arrow(id=f"sf{i}", type=force.type, exertedBy=force.exertedBy, angleDeg=force.angleDeg) for i, force in enumerate(reference.forces)]


def test_a_body_accelerates_only_when_the_answer_moves_it():
    reference = solve(sliding())
    angle, size = body_acceleration(reference, "a")
    assert angle == 210 and size == reference.acceleration > 0
    assert body_acceleration(solve(resting()), "a") is None
    # A body the answer leaves out of its motion keeps its velocity; a motion of zero is no acceleration either.
    moving = Analysis(supported=True, regime="moving", acceleration=2, motion=[Motion(bodyId="a", directionDeg=0), Motion(bodyId="b", directionDeg=90, acceleration=0)])
    assert body_acceleration(moving, "a") == (0, 2) and body_acceleration(moving, "b") is None and body_acceleration(moving, "c") is None


def test_an_accelerating_body_without_its_a_misses_it_after_its_forces():
    reference = solve(sliding())
    findings = compare(reference, [])
    assert [(finding.kind, finding.forceType) for finding in findings][-1] == ("missing", "acceleration")
    missing = findings[-1]
    assert missing.studentForceId is None and missing.expectedAngleDeg == 210 and missing.expectedMagnitude == reference.acceleration
    # Every force right but no a: the a is all that is left, and the advice says how to draw it.
    drawn = forces_of(reference)
    findings = compare(reference, drawn)
    assert [(finding.kind, finding.forceType) for finding in findings] == [("missing", "acceleration")]
    assert advice_template(findings, reference, sliding(), drawn, step="forces") == \
        "Add up the forces on block A: they don't cancel out, so draw its acceleration too (tap block A and pick a)."
    hint = templates(findings, reference, sliding(), drawn)[0]
    assert hint == {"question": "Do the forces on the block cancel out, or do they add up to a net force?",
                    "explanation": "They add up to a net force down the slope, so the block accelerates that way, and its acceleration (a) is missing."}


def test_the_a_arrow_is_judged_on_its_direction_and_in_sizes_on_its_size():
    reference = solve(sliding())
    drawn = forces_of(reference)
    # Within the forces' 10° the a is right; beyond, it is misdirected, and the hint says where it points instead.
    assert compare(reference, [*drawn, acceleration(angleDeg=218)]) == []
    [turned] = compare(reference, [*drawn, acceleration(angleDeg=270)])
    assert (turned.kind, turned.studentForceId, turned.expectedAngleDeg) == ("misdirected", "acc", 210)
    assert templates([turned], reference, sliding(), [*drawn, acceleration(angleDeg=270)])[0] == {
        "question": "Which way do the forces on the block add up to?",
        "explanation": "The acceleration points the way the net force does, so a points down the slope, not straight down."}
    assert advice_template([turned], reference, sliding(), drawn) == "Add up the forces on block A: its acceleration points the way their sum does."
    # Its size, in m/s², is judged only with the sizes, as a force's is: 5% either way.
    size = reference.acceleration
    assert compare(reference, [*drawn, acceleration(angleDeg=210, magnitude=size * 1.04)]) == []
    [wrong] = compare(reference, [*drawn, acceleration(angleDeg=210, magnitude=size * 1.5)])
    assert (wrong.kind, wrong.expectedMagnitude) == ("wrong_magnitude", size)
    assert compare(reference, [*drawn, acceleration(angleDeg=210, magnitude=size * 1.5)], sizes=False) == []
    assert templates([wrong], reference, sliding())[0]["explanation"] == f"The acceleration is the net force over the mass, a = ΣF/m, so a is {size:.2f} m/s² here."
    assert advice_template([wrong], reference, sliding(), drawn) == "Your arrows point the right way. The size of a is the net force on block A over its mass."


def test_an_a_on_a_body_whose_forces_cancel_is_extra():
    reference = solve(resting())
    drawn = forces_of(reference)
    assert compare(reference, drawn) == []
    [extra] = compare(reference, [*drawn, acceleration(angleDeg=210)])
    assert (extra.kind, extra.forceType, extra.expectedAngleDeg) == ("extra", "acceleration", None)
    assert templates([extra], reference, resting())[0] == {"question": "Do the forces on the block cancel out?",
                                                           "explanation": "They cancel, so the block stays at rest and a = 0, which takes no a arrow."}
    assert advice_template([extra], reference, resting(), drawn) == "Check whether the forces on block A cancel out: if they do, it has no acceleration to draw."
    # A body already moving keeps its steady speed; a second a on a body that accelerates is extra too.
    rolling = scene(surfaces=[surface(mu_s=0, mu_k=0)], bodies=[{**body(), "vx": 2}])
    steady = next(item for item in compare(solve(rolling), [acceleration(angleDeg=0)]) if item.forceType == "acceleration")
    assert templates([steady], solve(rolling), rolling)[0]["explanation"] == "They cancel, so the block keeps its steady speed and a = 0, which takes no a arrow."
    reference = solve(sliding())
    [second] = compare(reference, [*forces_of(reference), acceleration(angleDeg=210), acceleration(id="acc2", angleDeg=210)])
    assert (second.kind, second.studentForceId) == ("extra", "acc2")
    assert templates([second], reference, sliding())[0]["question"] == "How many accelerations can the block have at once?"


def test_the_advice_counts_the_a_once_every_arrow_is_right():
    reference = solve(sliding())
    drawn = [*forces_of(reference), acceleration(angleDeg=210)]
    assert compare(reference, drawn) == []
    # The a has no object behind it, so it never asks for one.
    assert advice_template([], reference, sliding(), drawn, step="forces") == ALL_RIGHT_WITH_A
    assert advice_template([], solve(resting()), resting(), forces_of(solve(resting())), step="forces") == ALL_RIGHT
    sized = [force.model_copy(update={"magnitude": 1.0}) for force in drawn]
    assert size_advice(sized) == "Every force is right, sizes included. Go on to Axes to choose your axes, or press Play my forces to see the motion."
    assert size_advice([*sized[:-1], drawn[-1]]) == "Every arrow points the right way. Give a its size in m/s², the net force over the mass, then check again to test it."
    assert size_advice(drawn).endswith("Give each force its size in newtons and a its size in m/s², then check again to test the numbers.")
    assert size_advice([*drawn[:-1], sized[-1]]) == "Every arrow points the right way. Give each force its size in newtons, then check again to test the numbers."


def test_a_wrong_force_comes_before_the_a():
    reference = solve(sliding())
    weight = arrow(type="gravity", exertedBy="earth", angleDeg=270)
    assert advice_template(compare(reference, [weight]), reference, sliding(), [weight]) == \
        "Go around block A and ask what it touches: everything it presses on pushes back."


def test_the_ai_is_told_about_the_a_arrow_in_words():
    reference = solve(sliding())
    drawn = [*forces_of(reference), acceleration(angleDeg=270, magnitude=4)]
    [finding] = compare(reference, drawn)
    said = diagnosis(finding, reference, sliding(), drawn)
    assert said["about"] == "the acceleration (a) of block A"
    assert said["drawn"] == "points straight down, 4.00 m/s²"
    assert said["correct"] == f"points down the slope, {reference.acceleration:.2f} m/s²"
    assert said["baseline"] == templates([finding], reference, sliding(), drawn)[0]
    told = json.loads(llm.hint_request([finding], reference, sliding(), drawn))
    student_a = next(item for item in told["studentForces"] if item["type"] == "acceleration")
    assert student_a["accelerationMs2"] == 4 and "exertedBy" not in student_a and "magnitudeN" not in student_a
    assert "acceleration (a)" in llm.HINT_SYSTEM
    still = next(item for item in compare(solve(resting()), [acceleration(angleDeg=210)]) if item.forceType == "acceleration")
    assert diagnosis(still, solve(resting()), resting(), [acceleration(angleDeg=210)])["correct"] == "none: its forces cancel, so a = 0"


def test_the_ai_answers_motion_is_judged_too():
    answer = Analysis(supported=True, regime="moving", acceleration=10.2, motion=[Motion(bodyId="a", directionDeg=90, acceleration=10.2)],
                      forces=[Force(bodyId="a", type="gravity", magnitude=9.8, angleDeg=270, exertedBy="earth")])
    assert [(finding.kind, finding.forceType) for finding in compare(answer, [arrow(type="gravity", exertedBy="earth", angleDeg=270)], sizes=False)] == \
        [("missing", "acceleration")]
    assert compare(answer, [arrow(type="gravity", exertedBy="earth", angleDeg=270), acceleration(angleDeg=95, magnitude=1)], sizes=False) == []
