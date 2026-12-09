from app.schemas import Analysis, Force, StudentForce
from app.hints import templates
from app.solver import compare, solve
from tests.test_solver import b1_scene, spring_scene


def reference() -> Analysis:
    return Analysis(forces=[
        Force(bodyId="a", type="gravity", magnitude=19.6, angleDeg=270, exertedBy="earth"),
        Force(bodyId="a", type="normal", magnitude=16.9744, angleDeg=120, exertedBy="s1"),
    ], supported=True)


def student_force(**overrides) -> StudentForce:
    values = {
        "id": "sf1", "bodyId": "a", "type": "gravity", "exertedBy": "earth",
        "angleDeg": 270, "magnitude": 19.6,
    }
    values.update(overrides)
    return StudentForce.model_validate(values)


def test_missing_reference_force():
    findings = compare(reference(), [])
    assert [(f.kind, f.forceType) for f in findings] == [("missing", "gravity"), ("missing", "normal")]
    assert all(f.studentForceId is None and f.expectedAngleDeg is not None for f in findings)


def test_extra_force_without_reference_match():
    finding = compare(reference(), [student_force(type="tension")])[0]
    assert finding.kind == "extra" and finding.expectedMagnitude is None


def test_applied_force_without_a_scene_push_is_optional():
    finding = compare(reference(), [student_force(type="applied", exertedBy="hand", angleDeg=30)])[0]
    assert finding.kind == "optional" and finding.studentForceId == "sf1"
    assert templates([finding], reference(), b1_scene())[0] == {
        "question": "Must a push (F) act here?",
        "explanation": "No push is given in this scene, so F is your choice: keep it to add a push, or remove it.",
    }


def test_duplicate_applied_force_stays_extra_when_the_scene_has_a_push():
    reference_with_push = reference().model_copy(update={"forces": [
        *reference().forces, Force(bodyId="a", type="applied", magnitude=10, angleDeg=30, exertedBy="hand"),
    ]})
    findings = compare(reference_with_push, [
        student_force(type="applied", exertedBy="hand", angleDeg=30),
        student_force(id="duplicate", type="applied", exertedBy="hand", angleDeg=30),
    ])
    duplicate = next(finding for finding in findings if finding.studentForceId == "duplicate")
    assert duplicate.kind == "extra"


def test_undrawn_optional_reference_force_is_optional_not_missing():
    reference_with_optional = Analysis(supported=True, forces=[
        Force(bodyId="a", type="friction", magnitude=3, angleDeg=0, exertedBy="s1", optional=True),
    ])
    finding = compare(reference_with_optional, [])[0]
    assert finding.kind == "optional" and finding.studentForceId is None
    assert templates([finding], reference_with_optional, b1_scene())[0] == {
        "question": "Could one more force act on this block?",
        "explanation": "A friction (f) may act here, but Newton's laws leave its size open.",
    }


def test_drawn_optional_reference_force_is_marked_optional():
    reference_with_optional = Analysis(supported=True, forces=[
        Force(bodyId="a", type="friction", magnitude=3, angleDeg=0, exertedBy="s1", optional=True),
    ])
    finding = compare(reference_with_optional, [student_force(type="friction", angleDeg=0, exertedBy="s1", magnitude=5)])[0]
    assert finding.kind == "optional" and finding.studentForceId == "sf1"
    assert templates([finding], reference_with_optional, b1_scene())[0] == {
        "question": "Must this friction (f) act here?",
        "explanation": "It may act here, but Newton's laws leave its size open, so it is optional.",
    }


def test_optional_force_direction_and_agent_errors_keep_their_findings():
    reference_with_optional = Analysis(supported=True, forces=[
        Force(bodyId="a", type="friction", magnitude=3, angleDeg=0, exertedBy="s1", optional=True),
    ])
    misdirected = compare(reference_with_optional, [student_force(type="friction", angleDeg=30, exertedBy="s1")])[0]
    wrong_agent = compare(reference_with_optional, [student_force(type="friction", angleDeg=0, exertedBy="s2")])[0]
    assert misdirected.kind == "misdirected"
    assert wrong_agent.kind == "wrong_agent"


def test_misdirected_force():
    finding = compare(reference(), [student_force(angleDeg=250)])[0]
    assert finding.kind == "misdirected"
    assert finding.expectedAngleDeg == 270


def test_wrong_agent():
    finding = compare(reference(), [student_force(exertedBy="moon")])[0]
    assert finding.kind == "wrong_agent"


def test_wrong_magnitude():
    finding = compare(reference(), [student_force(magnitude=22)])[0]
    assert finding.kind == "wrong_magnitude"
    assert finding.expectedMagnitude == 19.6


def test_duplicate_force_is_extra():
    findings = compare(reference(), [student_force(), student_force(id="sf2")])
    assert [f.kind for f in findings] == ["extra", "missing"]
    assert findings[0].studentForceId == "sf2"


def test_motion_force_is_extra():
    finding = compare(reference(), [student_force(type="motion")])[0]
    assert finding.kind == "extra" and finding.forceType == "motion"


def test_air_force_is_extra():
    finding = compare(reference(), [student_force(type="air")])[0]
    assert finding.kind == "extra" and finding.forceType == "air"


def test_normal_with_mg_magnitude_is_wrong_magnitude_on_incline():
    normal = student_force(type="normal", angleDeg=120, exertedBy="s1", magnitude=19.6)
    finding = compare(reference(), [normal])[0]
    assert finding.kind == "wrong_magnitude"
    assert finding.expectedMagnitude == 16.9744


def test_perfect_student_diagram_for_running_example_has_no_findings():
    result = solve(b1_scene())
    student = [StudentForce(
        id=f"student-{index}", bodyId=force.bodyId, type=force.type,
        exertedBy=force.exertedBy, angleDeg=force.angleDeg, magnitude=force.magnitude,
    ) for index, force in enumerate(result.forces)]
    # Each body that accelerates takes its `a` arrow too.
    student += [StudentForce(id=f"a-{motion.bodyId}", bodyId=motion.bodyId, type="acceleration", exertedBy="", angleDeg=motion.directionDeg,
                             magnitude=motion.acceleration if motion.acceleration is not None else result.acceleration) for motion in result.motion]
    assert compare(result, student) == []


def spring_reference():
    return solve(spring_scene())


def student_spring(**overrides):
    values = {"id": "sf-spring", "bodyId": "a", "type": "spring", "exertedBy": "k1", "angleDeg": 180, "magnitude": 30}
    values.update(overrides)
    return StudentForce.model_validate(values)


def test_spring_force_can_be_missing():
    findings = compare(spring_reference(), [])
    spring = next(finding for finding in findings if finding.forceType == "spring")
    assert spring.kind == "missing"


def test_spring_force_can_be_misdirected():
    finding = compare(spring_reference(), [student_spring(angleDeg=0)])[0]
    assert finding.kind == "misdirected" and finding.forceType == "spring"


def test_spring_force_can_have_wrong_agent():
    finding = compare(spring_reference(), [student_spring(exertedBy="hand")])[0]
    assert finding.kind == "wrong_agent" and finding.forceType == "spring"


def test_spring_force_can_have_wrong_magnitude():
    scene = spring_scene()
    reference = solve(scene)
    finding = compare(reference, [student_spring(magnitude=20)])[0]
    assert finding.kind == "wrong_magnitude" and finding.forceType == "spring"
    assert "Fs = k|x|" in templates([finding], reference, scene)[0]["explanation"]


def test_spring_agent_hint_names_the_spring():
    scene = spring_scene()
    reference = solve(scene)
    finding = compare(reference, [student_spring(exertedBy="hand")])[0]
    assert "exerted by the spring" in templates([finding], reference, scene)[0]["explanation"]


def test_spring_force_is_extra_at_natural_length():
    reference = solve(spring_scene(s=0.26))
    finding = compare(reference, [student_spring()])[0]
    assert finding.kind == "extra" and finding.forceType == "spring"


def test_hints_on_a_rolling_ball_speak_of_rolling():
    from tests.test_system import rolling
    scene = rolling()
    reference = solve(scene)
    friction = next(force for force in reference.forces if force.type == "friction")
    drawn = student_force(id="sf2", type="friction", exertedBy="s1", angleDeg=friction.angleDeg, magnitude=8.5)
    wrong = compare(reference, [drawn])
    size = next(finding for finding in wrong if finding.kind == "wrong_magnitude")
    assert templates([size], reference, scene)[0]["explanation"] == "Rolling without slipping takes f = 2/5·m·a, so f is 2.8 N here."
    turned = next(finding for finding in compare(reference, [drawn.model_copy(update={"angleDeg": 210})]) if finding.kind == "misdirected")
    assert templates([turned], reference, scene)[0] == {"question": "Which way would the ball's contact point skid?",
                                                        "explanation": "Friction acts against that skid, so f points up the slope."}
    # Shown the arrow the student drew, the hint says where it pointed instead.
    assert templates([turned], reference, scene, [drawn.model_copy(update={"angleDeg": 210})])[0]["explanation"] == \
        "Friction acts against that skid, so f points up the slope, not down the slope."
    missing = next(finding for finding in wrong if finding.kind == "missing")
    assert templates([missing], reference, scene)[0]["question"] == "What pulls on every object with mass, this ball included?"


def test_a_tension_hint_says_a_turning_pulley_pulls_each_side_differently():
    from tests.test_system import atwood
    scene = atwood(2, 3, 2)
    reference = solve(scene)
    pull = next(force for force in reference.forces if force.type == "tension" and force.bodyId == "a")
    drawn = student_force(id="sf1", bodyId="a", type="tension", exertedBy="r1", angleDeg=pull.angleDeg, magnitude=24.5)
    size = next(finding for finding in compare(reference, [drawn]) if finding.kind == "wrong_magnitude")
    assert templates([size], reference, scene)[0]["explanation"] == "The 2.0 kg pulley turns, so the rope pulls each side differently, and T is 22.9 N here."


def test_a_tension_drawn_on_a_slack_rope_to_a_post_is_explained():
    from tests.test_system import tied
    scene = tied(0)  # the post is at the bottom, and the block slides toward it
    reference = solve(scene)
    drawn = student_force(id="sf1", type="tension", exertedBy="t1", angleDeg=210, magnitude=None)
    extra = next(finding for finding in compare(reference, [drawn]) if finding.kind == "extra")
    assert templates([extra], reference, scene)[0]["explanation"] == "The rope to the post is slack here, so it does not pull the block."


def test_a_rope_to_a_post_is_named_as_a_rope_and_its_share_with_friction_is_left_open():
    from tests.test_system import tied
    scene = tied(1, mu_s=0.3, mu_k=0.2)
    reference = solve(scene)
    wrong = student_force(id="sf1", type="tension", exertedBy="hand", angleDeg=30, magnitude=None)
    finding = next(finding for finding in compare(reference, [wrong]) if finding.kind == "wrong_agent")
    assert templates([finding], reference, scene)[0]["explanation"] == "The tension is exerted by the rope, which pulls along itself."
    # Friction and the rope share the pull: a drawing with the rope alone, at any size, leaves out nothing that is required.
    alone = [student_force(), student_force(id="sf2", type="normal", exertedBy="s1", angleDeg=120, magnitude=None),
             student_force(id="sf3", type="tension", exertedBy="t1", angleDeg=30, magnitude=9.8)]
    assert [(finding.kind, finding.forceType) for finding in compare(reference, alone)] == [
        ("optional", "tension"), ("optional", "friction"),
    ]


def test_angle_tolerance_matches_the_frontend():
    import re
    from pathlib import Path
    from app.solver.compare import ANGLE_TOLERANCE_DEG
    aim = (Path(__file__).resolve().parents[2] / "frontend/src/exercise/aim.ts").read_text()
    assert int(re.search(r"CHECK_ANGLE_DEG = (\d+)", aim).group(1)) == ANGLE_TOLERANCE_DEG
