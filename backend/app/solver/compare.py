from app.schemas import Analysis, Finding, Force, StudentForce

# How far, in degrees, a student's arrow may point from the real force and still count as right. The frontend's
# CHECK_ANGLE_DEG (exercise/aim.ts) is its twin: the aim snap and "Play my forces" use the same tolerance.
ANGLE_TOLERANCE_DEG = 10


def _angle_difference(first: float, second: float) -> float:
    return abs((float(first) - float(second) + 180) % 360 - 180)


def _finding(kind: str, student: StudentForce | None, ref: Force | None, body_id: str, force_type: str) -> Finding:
    return Finding(
        kind=kind, bodyId=body_id, forceType=force_type,
        studentForceId=student.id if student else None,
        expectedAngleDeg=ref.angleDeg if ref else None,
        expectedMagnitude=ref.magnitude if ref else None,
    )


def compare(reference: Analysis, student_forces: list[StudentForce], sizes: bool = True) -> list[Finding]:
    """The student's forces against the solver's, block by block and kind by kind.

    A block can feel two forces of one kind (two ropes, or the floor's and the top block's normal force on a block
    under another), so each student arrow is matched to the solver force of its kind with the same agent, else to the
    one closest in direction. Forces the laws leave open (`optional`) are never missing, only checked when drawn.
    Without `sizes` (an answer the AI worked out, whose numbers nothing checks) a size is never judged. An arrow whose
    agent the student has not named yet is judged on its direction alone: only a wrong agent named is flagged.
    """
    unmatched = list(reference.forces)
    findings: list[Finding] = []

    for student in student_forces:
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
        elif sizes and student.magnitude is not None and (
            (ref.magnitude == 0 and student.magnitude != 0)
            or (ref.magnitude != 0 and abs(student.magnitude - ref.magnitude) / ref.magnitude > 0.05)
        ):
            kind = "wrong_magnitude"
        else:
            continue
        findings.append(_finding(kind, student, ref, student.bodyId, student.type))

    for ref in unmatched:
        if ref.optional:
            findings.append(_finding("optional", None, ref, ref.bodyId, ref.type))
        else:
            findings.append(_finding("missing", None, ref, ref.bodyId, ref.type))
    return findings
