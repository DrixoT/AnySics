from app.schemas import Analysis, Finding, StudentForce


def _angle_difference(first: float, second: float) -> float:
    return abs((float(first) - float(second) + 180) % 360 - 180)


def compare(reference: Analysis, student_forces: list[StudentForce]) -> list[Finding]:
    expected = {(force.bodyId, force.type): force for force in reference.forces}
    seen: set[tuple[str, str]] = set()
    findings: list[Finding] = []

    for student in student_forces:
        key = (student.bodyId, student.type)
        ref = expected.get(key)
        if student.type in {"motion", "air"} or ref is None or key in seen:
            findings.append(Finding(
                kind="extra", bodyId=student.bodyId, forceType=student.type,
                studentForceId=student.id, expectedAngleDeg=None, expectedMagnitude=None,
            ))
            continue
        seen.add(key)
        if _angle_difference(student.angleDeg, ref.angleDeg) > 10:
            kind = "misdirected"
        elif student.exertedBy != ref.exertedBy:
            kind = "wrong_agent"
        elif student.magnitude is not None and (
            (ref.magnitude == 0 and student.magnitude != 0)
            or (ref.magnitude != 0 and abs(student.magnitude - ref.magnitude) / ref.magnitude > 0.05)
        ):
            kind = "wrong_magnitude"
        else:
            continue
        findings.append(Finding(
            kind=kind,
            bodyId=student.bodyId,
            forceType=student.type,
            studentForceId=student.id,
            expectedAngleDeg=ref.angleDeg,
            expectedMagnitude=ref.magnitude,
        ))

    for key, ref in expected.items():
        if key not in seen:
            findings.append(Finding(
                kind="missing",
                bodyId=ref.bodyId,
                forceType=ref.type,
                studentForceId=None,
                expectedAngleDeg=ref.angleDeg,
                expectedMagnitude=ref.magnitude,
            ))
    return findings
