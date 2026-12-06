from app.schemas import Analysis, Finding, Scene, is_wall

FORCES = {
    "gravity": ("weight", "mg"), "normal": ("normal force", "N"),
    "friction": ("friction", "f"), "tension": ("tension", "T"),
    "applied": ("applied force", "F"), "spring": ("spring force", "Fs"),
}

DIRECTIONS = {
    "gravity": "straight down",
    "normal": "straight out of the surface that pushes",
    "friction": "along the surface, against the slide",
    "tension": "along the rope, away from the block",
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
    block = next((body for body in scene.bodies if body.id == value), None)
    if block is not None:
        return f"block {block.label}"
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
        same = [f for f in reference.forces if f.bodyId == finding.bodyId and f.type == finding.forceType]
        force = next((f for f in same if finding.expectedAngleDeg is not None and abs((f.angleDeg - finding.expectedAngleDeg + 180) % 360 - 180) < 1e-6), same[0] if same else None)
        agent = _agent(force.exertedBy, scene) if force else "the object"
        return {"question": f"Which object exerts the {name} ({sym})?", "explanation": f"The {name} is exerted by the {agent}."}
    value = finding.expectedMagnitude or 0
    body = next((body for body in scene.bodies if body.id == finding.bodyId), None)
    surface = next((surface for surface in scene.surfaces if body is not None and surface.id == body.surfaceId), None)
    if finding.forceType == "spring":
        explanation = f"Fs = k|x|, so Fs is {value:.1f} N here."
    elif finding.forceType == "normal" and surface is not None and is_wall(surface):
        explanation = f"Only the push presses the block against the wall, so N is {value:.1f} N here."
    elif finding.forceType == "normal" and surface is not None and surface.angleDeg != 0:
        explanation = f"On a slope N = mg cos θ, not mg, so N is {value:.1f} N here."
    else:
        explanation = f"{sym} is {value:.1f} N here."
    return {"question": f"Is {sym} really that size here?", "explanation": explanation}


def templates(findings: list[Finding], reference: Analysis, scene: Scene) -> list[dict[str, str]]:
    return [phrase_template(finding, reference, scene) for finding in findings]
