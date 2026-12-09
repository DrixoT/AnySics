"""The written feedback: directions in words, hints fitted to the arrow drawn, and the advice for the whole diagram."""

from app.directions import direction_words, motion_words
from app.hints import advice_template, diagnosis, situation, templates
from app.schemas import Analysis, Finding, Force, StudentForce
from app.solver import compare, solve
from tests.test_solver import body, scene, surface


def arrow(**values) -> StudentForce:
    return StudentForce.model_validate({"id": "sf1", "bodyId": "a", "exertedBy": "s1", "magnitude": None, **values})


def slope(angle=30, mu_s=0.6, mu_k=0.5):
    """A block at rest on a rough slope: weight, normal force and static friction up the slope."""
    return scene(surfaces=[surface(angle=angle, mu_s=mu_s, mu_k=mu_k)], bodies=[body()])


def test_directions_are_read_off_the_slope_a_body_rests_on():
    on_slope = slope()
    block = on_slope.bodies[0]
    assert direction_words(30, on_slope, block) == "up the slope"
    assert direction_words(210, on_slope, block) == "down the slope"
    assert direction_words(120, on_slope, block) == "straight out of the slope"
    assert direction_words(300, on_slope, block) == "into the slope"
    assert direction_words(270, on_slope, block) == "straight down"
    assert direction_words(90, on_slope, block) == "straight up"
    # Level ground has no slope to read against, and a direction near no plain line is named by its quarter.
    flat = scene(surfaces=[surface()], bodies=[body()])
    assert direction_words(0, flat, flat.bodies[0]) == "to the right"
    assert direction_words(181, flat, flat.bodies[0]) == "to the left"
    assert direction_words(135, flat, flat.bodies[0]) == "up and to the left"
    assert motion_words(on_slope, block, 210) == "slides down the slope"


def test_a_normal_force_drawn_straight_up_on_a_slope_is_told_where_it_points_instead():
    on_slope = slope()
    reference = solve(on_slope)
    drawn = arrow(type="normal", angleDeg=90)
    finding = next(item for item in compare(reference, [drawn]) if item.kind == "misdirected")
    hint = templates([finding], reference, on_slope, [drawn])[0]
    assert hint == {"question": "Which way can the surface push on the block?",
                    "explanation": "A surface pushes straight out of the face it touches, so N points straight out of the slope, not straight up."}


def test_friction_hints_follow_whether_the_block_slides():
    at_rest = slope()
    reference = solve(at_rest)
    drawn = arrow(type="friction", angleDeg=210)
    hint = templates([next(item for item in compare(reference, [drawn]) if item.kind == "misdirected")], reference, at_rest, [drawn])[0]
    assert hint["question"] == "Which way would the block slide if the surface were perfectly smooth?"
    assert hint["explanation"] == "Friction acts against the slide, so f points up the slope, not down the slope."
    sliding = slope(mu_s=0.2, mu_k=0.1)
    reference = solve(sliding)
    assert reference.regime == "moving"
    hint = templates([next(item for item in compare(reference, [drawn]) if item.kind == "misdirected")], reference, sliding, [drawn])[0]
    assert hint["question"] == "Which way is the block sliding?"
    size = next(item for item in compare(reference, [arrow(type="friction", angleDeg=30, magnitude=9)]) if item.kind == "wrong_magnitude")
    assert templates([size], reference, sliding)[0]["explanation"].startswith("Sliding friction is μk times N")
    held = next(item for item in compare(solve(at_rest), [arrow(type="friction", angleDeg=30, magnitude=9)]) if item.kind == "wrong_magnitude")
    assert "only as large as it must be" in templates([held], solve(at_rest), at_rest)[0]["explanation"]


def test_extra_forces_say_why_nothing_exerts_them():
    hanging = scene(bodies=[body("a", "A", 2, None, x=0, y=100)], springs=[])
    smooth = scene(surfaces=[surface(mu_s=0, mu_k=0)], bodies=[body()])
    flat = scene(surfaces=[surface()], bodies=[body()])
    reference = Analysis(supported=True, forces=[Force(bodyId="a", type="gravity", magnitude=19.6, angleDeg=270, exertedBy="earth")])
    normal = compare(reference, [arrow(type="normal", angleDeg=90)])[0]
    assert templates([normal], reference, hanging)[0]["explanation"] == "The block touches no surface, so nothing pushes it with a normal force."
    rub = compare(reference, [arrow(type="friction", angleDeg=0)])[0]
    assert templates([rub], reference, smooth)[0]["explanation"] == "This surface is frictionless, so it cannot rub on the block."
    assert templates([rub], reference, flat)[0]["explanation"] == "Nothing tries to slide the block along the surface, so friction has nothing to resist."
    twice = compare(reference, [arrow(type="gravity", exertedBy="earth", angleDeg=270), arrow(id="sf2", type="gravity", exertedBy="earth", angleDeg=270)])
    assert templates([twice[0]], reference, flat)[0] == {"question": "Which object would exert this second weight?",
                                                         "explanation": "This weight is already drawn on the block, and each force gets one arrow."}


def test_advice_starts_from_the_most_basic_force_still_wrong():
    on_slope = slope()
    reference = solve(on_slope)
    assert advice_template(compare(reference, []), reference, on_slope) == \
        "Start with the force every object with mass feels, then look at what touches block A."
    weight = arrow(type="gravity", exertedBy="earth", angleDeg=270)
    advice = advice_template(compare(reference, [weight]), reference, on_slope, [weight])
    assert advice == "Go around block A and ask what it touches: everything it presses on pushes back."
    motion = arrow(id="sf2", type="motion", exertedBy="a", angleDeg=210)
    assert advice_template(compare(reference, [weight, motion]), reference, on_slope, [weight, motion]).startswith("A force always has an object")


def test_advice_once_every_arrow_is_right():
    on_slope = slope()
    reference = solve(on_slope)
    exact = [arrow(id=f"sf{i}", type=force.type, exertedBy=force.exertedBy, angleDeg=force.angleDeg, magnitude=force.magnitude)
             for i, force in enumerate(reference.forces)]
    assert compare(reference, exact) == []
    assert advice_template([], reference, on_slope, exact) == \
        "Every force is right, sizes included. Go on to Axes to choose your axes, or press Play my forces to see the motion."
    unsized = [force.model_copy(update={"magnitude": None}) for force in exact]
    assert advice_template([], reference, on_slope, unsized).startswith("Every arrow points the right way. Give each force its size")
    assert "sizes are not judged" in advice_template([], reference, on_slope, unsized, judge="ai")


def test_advice_names_the_next_step():
    on_slope = slope()
    reference = solve(on_slope)
    exact = [arrow(id=f"sf{i}", type=force.type, exertedBy=force.exertedBy, angleDeg=force.angleDeg) for i, force in enumerate(reference.forces)]
    # Drawing the forces: sizes come next, in their own step.
    assert advice_template([], reference, on_slope, exact, step="forces") == \
        "Every arrow is right: the right forces, each the right way. Go on to Sizes to give each one its size in newtons."
    # Choosing the axes: the moments come next, then the working on them.
    assert advice_template([], reference, on_slope, exact, step="axes") == \
        "Every force is right. Mark each one's moment about your origin, and press Play my forces to see ΣF = m·a written on your axes."


def test_an_arrow_with_no_agent_named_is_judged_on_its_direction_alone():
    # The checks that showed red flags on right arrows: every arrow pointed the right way and named no object.
    on_slope = slope()
    reference = solve(on_slope)
    unnamed = [arrow(id=f"sf{i}", type=force.type, exertedBy="", angleDeg=force.angleDeg) for i, force in enumerate(reference.forces)]
    assert compare(reference, unnamed) == []
    # So the advice asks for the agents before Sizes; a wrong one named is still flagged.
    assert advice_template([], reference, on_slope, unnamed, step="forces") == \
        "Every arrow points the right way. Tap any arrow with no object named and pick what exerts it, then go on to Sizes."
    named_wrong = [unnamed[0].model_copy(update={"exertedBy": "hand"}), *unnamed[1:]]
    assert [(finding.kind, finding.studentForceId) for finding in compare(reference, named_wrong)] == [("wrong_agent", "sf0")]
    # One pointing the wrong way is still misdirected, named or not.
    turned = [unnamed[0].model_copy(update={"angleDeg": unnamed[0].angleDeg + 90}), *unnamed[1:]]
    assert [finding.kind for finding in compare(reference, turned)] == ["misdirected"]


def accelerations(reference: Analysis, extra: float = 0) -> list[StudentForce]:
    """An `a` arrow on each body that accelerates, the right way, its size off by `extra` m/s²."""
    return [arrow(id=f"a{i}", bodyId=motion.bodyId, type="acceleration", exertedBy="", angleDeg=motion.directionDeg,
                  magnitude=(motion.acceleration if motion.acceleration is not None else reference.acceleration) + extra)
            for i, motion in enumerate(reference.motion)]


def test_the_forces_step_never_flags_a_size():
    # A right arrow with a wrong size gets no flag while the forces are being drawn; the Sizes step judges it.
    sliding = slope(mu_s=0.2, mu_k=0.1)
    reference = solve(sliding)
    wrong = [arrow(id=f"sf{i}", type=force.type, exertedBy=force.exertedBy, angleDeg=force.angleDeg, magnitude=force.magnitude + 5)
             for i, force in enumerate(reference.forces)] + accelerations(reference, 1)
    assert compare(reference, wrong, sizes=False) == []
    assert {finding.kind for finding in compare(reference, wrong)} == {"wrong_magnitude"}


def test_advice_on_sizes_says_whether_the_forces_balance():
    sliding = slope(mu_s=0.2, mu_k=0.1)
    reference = solve(sliding)
    wrong = [arrow(id=f"sf{i}", type=force.type, exertedBy=force.exertedBy, angleDeg=force.angleDeg, magnitude=force.magnitude + 5)
             for i, force in enumerate(reference.forces)] + accelerations(reference)
    findings = compare(reference, wrong)
    assert {finding.kind for finding in findings} == {"wrong_magnitude"}
    assert advice_template(findings, reference, sliding, wrong) == \
        "Your arrows point the right way. Block A slides down the slope, so its forces add up to m·a that way, not to zero."


def test_the_ai_is_told_the_situation_and_each_finding_in_words():
    sliding = slope(mu_s=0.2, mu_k=0.1)
    reference = solve(sliding)
    told = situation(reference, sliding)
    assert told == [{"bodyId": "a", "name": "block A", "massKg": 2.0, "restsOn": "a slope at 30°", "heldBy": [],
                     "motion": f"slides down the slope at {reference.acceleration:.2f} m/s²"}]
    drawn = arrow(type="friction", angleDeg=210, magnitude=3)
    finding: Finding = next(item for item in compare(reference, [drawn]) if item.kind == "misdirected")
    said = diagnosis(finding, reference, sliding, [drawn])
    assert said["about"] == "the friction (f) on block A"
    assert said["drawn"] == "points down the slope, exerted by surface, 3.0 N"
    assert said["correct"].startswith("points up the slope, exerted by surface")
    assert said["baseline"] == templates([finding], reference, sliding, [drawn])[0]
