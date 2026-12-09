from app.schemas import Analysis, Finding, Force, StudentForce

# How far, in degrees, a student's arrow may point from the real force and still count as right. The frontend's
# CHECK_ANGLE_DEG (exercise/aim.ts) is its twin: the aim snap and "Play my forces" use the same tolerance.
ANGLE_TOLERANCE_DEG = 10
# How far, as a fraction, a typed size may be from the real one and still count as right.
SIZE_TOLERANCE = 0.05
# The student's arrow for a body's acceleration (symbol a): no force, so it has no agent and never joins a sum of forces.
ACCELERATION = "acceleration"


def body_acceleration(reference: Analysis, body_id: str) -> tuple[float, float] | None:
    """A body's real acceleration at the start, as (direction in degrees, size in m/s²); None when it is zero.

    The answer lists a body in `motion` only while it accelerates (`regime` "moving"); a body it leaves out keeps its
    velocity, at rest or at a steady speed, so a = 0.
    """
    if reference.regime != "moving":
        return None
    motion = next((item for item in reference.motion if item.bodyId == body_id), None)
    if motion is None:
        return None
    size = motion.acceleration if motion.acceleration is not None else reference.acceleration
    return (float(motion.directionDeg), abs(float(size))) if abs(float(size)) > 1e-6 else None


def _angle_difference(first: float, second: float) -> float:
    return abs((float(first) - float(second) + 180) % 360 - 180)


def _finding(kind: str, student: StudentForce | None, ref: Force | None, body_id: str, force_type: str) -> Finding:
    return Finding(
        kind=kind, bodyId=body_id, forceType=force_type,
        studentForceId=student.id if student else None,
        expectedAngleDeg=ref.angleDeg if ref else None,
        expectedMagnitude=ref.magnitude if ref else None,
    )


def _wrong_size(drawn: float | None, real: float) -> bool:
    return drawn is not None and ((real == 0 and drawn != 0) or (real != 0 and abs(drawn - real) / real > SIZE_TOLERANCE))


def _accelerations(reference: Analysis, student_forces: list[StudentForce], sizes: bool) -> list[Finding]:
    """The student's `a` arrows against each body's real acceleration: one per accelerating body, pointing within
    ANGLE_TOLERANCE_DEG of it (the way the net force points) and, with `sizes`, a typed size within SIZE_TOLERANCE. An
    accelerating body with no `a` misses it; an `a` on a body whose forces cancel (a = 0), or a second one, is extra."""
    findings: list[Finding] = []
    drawn: set[str] = set()
    for student in student_forces:
        if student.type != ACCELERATION:
            continue
        real = body_acceleration(reference, student.bodyId)
        if real is None or student.bodyId in drawn:
            findings.append(Finding(kind="extra", bodyId=student.bodyId, forceType=ACCELERATION, studentForceId=student.id,
                                    expectedAngleDeg=None, expectedMagnitude=None))
            continue
        drawn.add(student.bodyId)
        angle, size = real
        if _angle_difference(student.angleDeg, angle) > ANGLE_TOLERANCE_DEG:
            kind = "misdirected"
        elif sizes and _wrong_size(student.magnitude, size):
            kind = "wrong_magnitude"
        else:
            continue
        findings.append(Finding(kind=kind, bodyId=student.bodyId, forceType=ACCELERATION, studentForceId=student.id,
                                expectedAngleDeg=angle, expectedMagnitude=size))
    for motion in reference.motion:
        real = body_acceleration(reference, motion.bodyId)
        if real is not None and motion.bodyId not in drawn:
            drawn.add(motion.bodyId)
            findings.append(Finding(kind="missing", bodyId=motion.bodyId, forceType=ACCELERATION, studentForceId=None,
                                    expectedAngleDeg=real[0], expectedMagnitude=real[1]))
    return findings


def compare(reference: Analysis, student_forces: list[StudentForce], sizes: bool = True) -> list[Finding]:
    """The student's forces against the solver's, block by block and kind by kind.

    A block can feel two forces of one kind (two ropes, or the floor's and the top block's normal force on a block
    under another), so each student arrow is matched to the solver force of its kind with the same agent, else to the
    one closest in direction. Forces the laws leave open (`optional`) are never missing, only checked when drawn.
    Without `sizes` (an answer the AI worked out, whose numbers nothing checks) a size is never judged. An arrow whose
    agent the student has not named yet is judged on its direction alone: only a wrong agent named is flagged. The
    student's `a` arrows are judged against each body's acceleration (see `_accelerations`), after the forces.
    """
    unmatched = list(reference.forces)
    findings: list[Finding] = []

    for student in student_forces:
        if student.type == ACCELERATION:
            continue
        candidates = [ref for ref in unmatched if ref.bodyId == student.bodyId and ref.type == student.type]
        if student.type in {"motion", "air"} or not candidates:
            has_applied_reference = any(ref.bodyId == student.bodyId and ref.type == "applied" for ref in reference.forces)
            kind = "optional" if student.type == "applied" and not has_applied_reference else "extra"
            findings.append(_finding(kind, student, None, student.bodyId, student.type))
            continue
        ref = next((item for item in candidates if item.exertedBy == student.exertedBy), None) \
            or min(candidates, key=lambda item: _angle_difference(student.angleDeg, item.angleDeg))
        unmatched.remove(ref)
        if _angle_difference(student.angleDeg, ref.angleDeg) > ANGLE_TOLERANCE_DEG:
            kind = "misdirected"
        elif student.exertedBy and student.exertedBy != ref.exertedBy:
            kind = "wrong_agent"
        elif ref.optional:
            findings.append(_finding("optional", student, ref, student.bodyId, student.type))
            continue
        elif sizes and _wrong_size(student.magnitude, ref.magnitude):
            kind = "wrong_magnitude"
        else:
            continue
        findings.append(_finding(kind, student, ref, student.bodyId, student.type))

    for ref in unmatched:
        if ref.optional:
            findings.append(_finding("optional", None, ref, ref.bodyId, ref.type))
        else:
            findings.append(_finding("missing", None, ref, ref.bodyId, ref.type))
    return findings + _accelerations(reference, student_forces, sizes)
