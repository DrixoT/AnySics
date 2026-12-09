from app.fluids import in_fluid
from app.schemas import Analysis, Finding, Scene, is_heavy, is_round, is_wall

FORCES = {
    "gravity": ("weight", "mg"), "normal": ("normal force", "N"),
    "friction": ("friction", "f"), "tension": ("tension", "T"),
    "applied": ("applied force", "F"), "spring": ("spring force", "Fs"),
    "buoyancy": ("buoyancy", "Fb"), "drag": ("drag", "Fd"),
}

DIRECTIONS = {
    "gravity": "straight down",
    "normal": "straight out of the surface that pushes",
    "friction": "along the surface, against the slide",
    "tension": "along the rope, away from the block",
    "applied": "the way the hand pushes",
    "spring": "along the spring, back toward its natural length",
    "buoyancy": "straight up",
    "drag": "against the way the body moves",
}


# Rolling without slipping takes friction f = k·m·a, with k from I = k·m·r².
ROLLING = {"ball": "2/5·m·a", "cylinder": "1/2·m·a", "ring": "m·a"}


def _agent(value: str, scene: Scene) -> str:
    if value == "earth":
        return "Earth"
    if value == "hand":
        return "hand"
    if value == "fluid":
        return scene.medium
    if value in {surface.id for surface in scene.surfaces}:
        return "surface"
    if value in {rope.id for rope in scene.ropes} | {tether.id for tether in scene.tethers}:
        return "rope"
    if value in {spring.id for spring in scene.springs}:
        return "spring"
    block = next((body for body in scene.bodies if body.id == value), None)
    if block is not None:
        return f"{block.shape} {block.label}"
    return value


def phrase_template(finding: Finding, reference: Analysis, scene: Scene) -> dict[str, str]:
    name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    body = next((body for body in scene.bodies if body.id == finding.bodyId), None)
    thing = body.shape if body is not None else "block"
    rolls = body is not None and is_round(body) and body.surfaceId is not None
    if finding.kind == "missing":
        return {"question": f"Is anything else pushing or pulling on this {thing}?", "explanation": f"The {name} ({sym}) acts here and is missing."}
    if finding.kind == "extra":
        if finding.forceType == "motion":
            explanation = f"Motion is not a force, so no object pushes the {thing} along its path."
        elif finding.forceType == "air" and in_fluid(scene):
            explanation = f"The {scene.medium}'s resistance is its drag (Fd), and it drags only on a body moving through it."
        elif finding.forceType == "air":
            explanation = "Air resistance is ignored in this problem."
        elif finding.forceType == "drag" and in_fluid(scene):
            explanation = f"The {scene.medium} drags only on a body moving through it, and this {thing} starts at rest."
        elif finding.forceType in ("drag", "buoyancy"):
            explanation = "There is no fluid around the bodies here, so nothing buoys them up or drags on them."
        elif finding.forceType == "tension" and (tether := next((t for t in scene.tethers if t.bodyId == finding.bodyId), None)) is not None \
                and not any(f.exertedBy == tether.id for f in reference.forces):
            post = "hook" if tether.end == "hook" else "post"
            explanation = f"The rope to the {post} is slack here, so it does not pull the {thing}."
        else:
            explanation = f"No {name} acts on this {thing} here."
        return {"question": "What object is exerting this force?", "explanation": explanation}
    if finding.kind == "optional":
        if finding.studentForceId:
            if finding.forceType != "applied":
                return {"question": f"Must this {name} ({sym}) act here?", "explanation": "It may act here, but Newton's laws leave its size open, so it is optional."}
            return {"question": "Must a push (F) act here?", "explanation": "No push is given in this scene, so F is your choice: keep it to add a push, or remove it."}
        return {"question": f"Could one more force act on this {thing}?", "explanation": f"A {name} ({sym}) may act here, but Newton's laws leave its size open."}
    if finding.kind == "misdirected":
        direction = "along the surface, against the way its contact point would slide" if rolls and finding.forceType == "friction" \
            else DIRECTIONS.get(finding.forceType, "another way")
        return {"question": f"Which way does the {name} ({sym}) point?", "explanation": f"The {name} points {direction}."}
    if finding.kind == "wrong_agent":
        same = [f for f in reference.forces if f.bodyId == finding.bodyId and f.type == finding.forceType]
        force = next((f for f in same if finding.expectedAngleDeg is not None and abs((f.angleDeg - finding.expectedAngleDeg + 180) % 360 - 180) < 1e-6), same[0] if same else None)
        agent = _agent(force.exertedBy, scene) if force else "the object"
        return {"question": f"Which object exerts the {name} ({sym})?", "explanation": f"The {name} is exerted by the {agent}."}
    value = finding.expectedMagnitude or 0
    surface = next((surface for surface in scene.surfaces if body is not None and surface.id == body.surfaceId), None)
    friction = next((f for f in reference.forces if f.bodyId == finding.bodyId and f.type == "friction"), None)
    if finding.forceType == "spring":
        explanation = f"Fs = k|x|, so Fs is {value:.1f} N here."
    elif finding.forceType == "tension" and reference.regime == "moving" and (pulley := _heavy_pulley(finding, reference, scene)) is not None:
        explanation = f"The {float(pulley.mass):.1f} kg pulley turns, so the rope pulls each side differently, and T is {value:.1f} N here."
    elif finding.forceType == "friction" and rolls and friction is not None and friction.regime == "static":
        explanation = f"Rolling without slipping takes f = {ROLLING[body.shape]}, so f is {value:.1f} N here."
    elif finding.forceType == "normal" and surface is not None and is_wall(surface):
        explanation = f"Only the push presses the {thing} against the wall, so N is {value:.1f} N here."
    elif finding.forceType == "buoyancy":
        explanation = f"Fb = ρVg, the weight of the {scene.medium} the {thing} takes the room of, so Fb is {value:.1f} N here."
    elif finding.forceType == "normal" and surface is not None and in_fluid(scene):
        explanation = f"In the {scene.medium} the {thing} presses with its weight less its buoyancy, so N is {value:.1f} N here."
    elif finding.forceType == "normal" and surface is not None and surface.angleDeg != 0:
        explanation = f"On a slope N = mg cos θ, not mg, so N is {value:.1f} N here."
    else:
        explanation = f"{sym} is {value:.1f} N here."
    return {"question": f"Is {sym} really that size here?", "explanation": explanation}


def _heavy_pulley(finding: Finding, reference: Analysis, scene: Scene):
    """The pulley with mass that the rope pulling on this block runs over, if any."""
    tension = next((f for f in reference.forces if f.bodyId == finding.bodyId and f.type == "tension"
                    and (finding.expectedMagnitude is None or abs(f.magnitude - finding.expectedMagnitude) < 1e-6)), None)
    rope = next((r for r in scene.ropes if tension is not None and r.id == tension.exertedBy), None)
    pulley = next((p for p in scene.pulleys if rope is not None and p.id == rope.pulleyId), None)
    return pulley if pulley is not None and is_heavy(pulley) else None


def templates(findings: list[Finding], reference: Analysis, scene: Scene) -> list[dict[str, str]]:
    return [phrase_template(finding, reference, scene) for finding in findings]
