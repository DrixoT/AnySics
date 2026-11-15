from app.schemas import Analysis, Finding, Scene

FORCES = {
    "gravity": ("weight", "mg"), "normal": ("normal force", "N"),
    "friction": ("friction", "f"), "tension": ("tension", "T"),
    "applied": ("applied force", "F"), "spring": ("spring force", "Fs"),
}

DIRECTIONS = {
    "gravity": "straight down",
    "normal": "straight out of the surface",
    "friction": "along the surface, against the slide",
    "tension": "along the rope, toward the pulley",
    "applied": "the way the hand pushes",
    "spring": "along the spring, back toward its natural length",
}


def _agent(value: str, scene: Scene) -> str:
    if value == "earth":
        return "Earth"
    if value == "hand":
        return "hand"
    if value in {surface.id for surface in scene.surfaces}:
        return "surface"
    if value in {rope.id for rope in scene.ropes}:
        return "rope"
    if value in {spring.id for spring in scene.springs}:
        return "spring"
    return value


def phrase_template(finding: Finding, reference: Analysis, scene: Scene) -> dict[str, str]:
    name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    if finding.kind == "missing":
        return {"question": "Is anything else pushing or pulling on this block?", "explanation": f"The {name} ({sym}) acts here and is missing."}
    if finding.kind == "extra":
        if finding.forceType == "motion":
            explanation = "Motion is not a force, so no object pushes the block along its path."
        elif finding.forceType == "air":
            explanation = "Air resistance is ignored in this problem."
        else:
            explanation = f"No {name} acts on this block here."
        return {"question": "What object is exerting this force?", "explanation": explanation}
    if finding.kind == "misdirected":
        return {"question": f"Which way does the {name} ({sym}) point?", "explanation": f"The {name} points {DIRECTIONS.get(finding.forceType, 'another way')}."}
    if finding.kind == "wrong_agent":
        force = next((f for f in reference.forces if f.bodyId == finding.bodyId and f.type == finding.forceType), None)
        agent = _agent(force.exertedBy, scene) if force else "the object"
        return {"question": f"Which object exerts the {name} ({sym})?", "explanation": f"The {name} is exerted by the {agent}."}
    value = finding.expectedMagnitude or 0
    inclined = finding.forceType == "normal" and any(
        body.id == finding.bodyId and body.surfaceId is not None and
        next((surface.angleDeg != 0 for surface in scene.surfaces if surface.id == body.surfaceId), False)
        for body in scene.bodies
    )
    if finding.forceType == "spring":
        explanation = f"Fs = k|x|, so Fs is {value:.1f} N here."
    else:
        explanation = f"On a slope N = mg cos θ, not mg, so N is {value:.1f} N here." if inclined else f"{sym} is {value:.1f} N here."
    return {"question": f"Is {sym} really that size here?", "explanation": explanation}


def templates(findings: list[Finding], reference: Analysis, scene: Scene) -> list[dict[str, str]]:
    return [phrase_template(finding, reference, scene) for finding in findings]
