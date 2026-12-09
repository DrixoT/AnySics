"""The written hints: what a finding says when the AI does not word it (no key, the stub, or a reply that fails its
checks), and the baseline the AI is shown and asked to improve on.

A question nudges the student toward what to look at without giving the answer away; an explanation gives the physics
in one short sentence, with directions in words read off the diagram (straight down, up the slope), and names the idea
behind a common mistake (motion is not a force, N is mg only on level ground). `advice_template` is the one next step
for the whole diagram, and `situation` and `diagnosis` put in words what the AI is told about the scene and each finding.
"""

from app.directions import angle_gap, direction_words, motion_words, support_surface
from app.fluids import in_fluid
from app.schemas import Analysis, Body, Finding, Force, Scene, StudentForce, friction_pair, is_car, is_heavy, is_round, is_wall
from app.solver.compare import ACCELERATION, body_acceleration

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

# The order a student is taught to look for forces in: the weight, then what touches the body, what is tied to it, the
# hand, and the fluid around it. The advice starts from the first of these still wrong.
ORDER = ("gravity", "normal", "friction", "tension", "spring", "applied", "buoyancy", "drag")
# Arrows a student may draw that are no force at all: a "force of motion" and a wind.
NOT_FORCES = ("motion", "air")
KINDS = ("missing", "extra", "misdirected", "wrong_agent", "wrong_magnitude", "optional")


def _forces(student_forces) -> list[StudentForce]:
    """The arrows that are forces: an object exerts each one, and each has a size in newtons. The `a` arrow is neither."""
    return [force for force in student_forces or () if force.type not in NOT_FORCES and force.type != ACCELERATION]


def _accelerations_drawn(student_forces) -> list[StudentForce]:
    return [force for force in student_forces or () if force.type == ACCELERATION]


def _body(scene: Scene, body_id: str | None) -> Body | None:
    return next((body for body in scene.bodies if body.id == body_id), None)


def body_name(body: Body | None) -> str:
    """A body as the diagram labels it: "block A", "ball B"."""
    return f"{body.shape} {body.label}" if body is not None else "the body"


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _agent(value: str, scene: Scene) -> str:
    if value == "earth":
        return "Earth"
    if value == "hand":
        return "hand"
    if value == "fluid":
        return scene.medium
    surface = next((surface for surface in scene.surfaces if surface.id == value), None)
    if surface is not None:
        return "wall" if is_wall(surface) else "surface"
    if value in {rope.id for rope in scene.ropes} | {tether.id for tether in scene.tethers}:
        return "rope"
    if value in {spring.id for spring in scene.springs}:
        return "spring"
    block = _body(scene, value)
    if block is not None:
        return body_name(block)
    return value or "object"


def _reference_force(finding: Finding, reference: Analysis) -> Force | None:
    """The correct force a finding is about: on its body, of its kind, at the angle and size it expects."""
    same = [force for force in reference.forces if force.bodyId == finding.bodyId and force.type == finding.forceType]
    for force in same:
        if finding.expectedAngleDeg is not None and angle_gap(force.angleDeg, finding.expectedAngleDeg) < 1e-6 and (
                finding.expectedMagnitude is None or abs(force.magnitude - finding.expectedMagnitude) < 1e-6):
            return force
    return same[0] if same else None


def _student(finding: Finding, student_forces) -> StudentForce | None:
    return next((force for force in student_forces or () if force.id == finding.studentForceId), None)


def _on_slope(scene: Scene, body: Body | None) -> bool:
    surface = support_surface(scene, body)
    return surface is not None and not is_wall(surface) and float(surface.angleDeg) % 180 != 0


def _missing(finding: Finding, reference: Analysis, scene: Scene, body: Body | None) -> dict[str, str]:
    thing = body.shape if body is not None else "block"
    force = _reference_force(finding, reference)
    words = direction_words(force.angleDeg, scene, body) if force is not None else None
    agent = _agent(force.exertedBy, scene) if force is not None else "surface"
    kind = finding.forceType
    if kind == "gravity":
        return {"question": f"What pulls on every object with mass, this {thing} included?",
                "explanation": f"Earth pulls the {thing} straight down with its weight (mg), and that arrow is missing."}
    if kind == "normal" and words:
        return {"question": f"What does the {thing} touch, and does it push back?",
                "explanation": f"The {agent} pushes it {words} with a normal force (N), and that arrow is missing."}
    if kind == "friction" and words:
        if body is not None and is_round(body) and force.regime == "static":
            return {"question": f"What keeps the {thing} from skidding as it rolls?",
                    "explanation": f"The {agent} grips it at its contact point with friction (f), pointing {words}, and that arrow is missing."}
        question = f"Which way would the {thing} slide if the {agent} were perfectly smooth?" if force.regime != "kinetic" \
            else f"The {thing} slides, so what rubs against it?"
        return {"question": question,
                "explanation": f"The {agent} rubs on it with friction (f), pointing {words} against the slide, and that arrow is missing."}
    if kind == "tension" and words:
        return {"question": f"Is anything tied to the {thing}?",
                "explanation": f"The rope pulls it {words} with tension (T), and that arrow is missing."}
    if kind == "spring" and words:
        return {"question": f"Is the spring stretched or squeezed, and what does that do to the {thing}?",
                "explanation": f"The spring acts on it {words} (Fs), back toward its natural length, and that arrow is missing."}
    if kind == "applied" and words:
        return {"question": f"Is someone pushing or pulling the {thing}?",
                "explanation": f"The hand pushes it {words} (F), and that arrow is missing."}
    if kind == "buoyancy":
        return {"question": f"What does the {scene.medium} do to a body sunk in it?",
                "explanation": f"The {scene.medium} pushes it straight up with buoyancy (Fb), and that arrow is missing."}
    if kind == "drag" and words:
        return {"question": f"The {thing} moves through the {scene.medium}, so what holds it back?",
                "explanation": f"The {scene.medium} drags on it {words} (Fd), against its motion, and that arrow is missing."}
    name, sym = FORCES.get(kind, (kind, kind))
    return {"question": f"Is anything else pushing or pulling on this {thing}?", "explanation": f"The {name} ({sym}) acts here and is missing."}


def _extra(finding: Finding, reference: Analysis, scene: Scene, body: Body | None) -> str:
    thing = body.shape if body is not None else "block"
    kind = finding.forceType
    name, _ = FORCES.get(kind, (kind, kind))
    if kind == "motion":
        return f"Motion is not a force, so no object pushes the {thing} along its path."
    if kind == "air" and in_fluid(scene):
        return f"The {scene.medium}'s resistance is its drag (Fd), and it drags only on a body moving through it."
    if kind == "air":
        return "Air resistance is ignored in this problem."
    if any(force.bodyId == finding.bodyId and force.type == kind for force in reference.forces):
        return f"This {name} is already drawn on the {thing}, and each force gets one arrow."
    if kind == "drag" and in_fluid(scene):
        return f"The {scene.medium} drags only on a body moving through it, and this {thing} starts at rest."
    if kind in ("drag", "buoyancy"):
        return "There is no fluid around the bodies here, so nothing buoys them up or drags on them."
    if kind == "tension" and (tether := next((t for t in scene.tethers if t.bodyId == finding.bodyId), None)) is not None:
        post = "hook" if tether.end == "hook" else "post"
        return f"The rope to the {post} is slack here, so it does not pull the {thing}."
    if kind == "tension":
        tied = any(finding.bodyId in (rope.fromBodyId, rope.toBodyId) for rope in scene.ropes)
        return f"The rope is slack here, so it does not pull the {thing}." if tied else f"No rope is tied to the {thing}, so nothing pulls it with tension."
    if kind == "spring":
        attached = any(spring.bodyId == finding.bodyId for spring in scene.springs)
        return f"The spring is at its natural length, so it neither pulls nor pushes the {thing}." if attached \
            else f"No spring is attached to the {thing}, so nothing acts on it with a spring force."
    surface = support_surface(scene, body)
    touches = body is not None and (body.onBodyId is not None or surface is not None or any(other.onBodyId == body.id for other in scene.bodies))
    if kind == "normal" and not touches:
        return f"The {thing} touches no surface, so nothing pushes it with a normal force."
    if kind == "friction":
        if body is not None and is_car(body):
            return "A car rolls on free wheels, so its surface gives it no friction along it."
        if not touches:
            return f"The {thing} touches no surface, so nothing rubs on it."
        stacked = body is not None and body.onBodyId is not None
        if (stacked and friction_pair(body) == (0, 0)) or (not stacked and surface is not None and friction_pair(surface) == (0, 0)):
            return f"This surface is frictionless, so it cannot rub on the {thing}."
        return f"Nothing tries to slide the {thing} along the surface, so friction has nothing to resist."
    return f"No {name} acts on this {thing} here."


def _misdirected(finding: Finding, reference: Analysis, scene: Scene, body: Body | None, student: StudentForce | None) -> dict[str, str]:
    thing = body.shape if body is not None else "block"
    force = _reference_force(finding, reference)
    angle = finding.expectedAngleDeg if finding.expectedAngleDeg is not None else force.angleDeg if force is not None else None
    if angle is None:
        name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
        return {"question": f"Which way does the {name} ({sym}) point?", "explanation": f"The {name} points {DIRECTIONS.get(finding.forceType, 'another way')}."}
    words = direction_words(angle, scene, body)
    drawn = direction_words(student.angleDeg, scene, body) if student is not None else None
    instead = f", not {drawn}" if drawn and drawn != words else ""
    agent = _agent(force.exertedBy, scene) if force is not None else "surface"
    kind = finding.forceType
    if kind == "gravity":
        question = "Which way does Earth pull, even on a slope?" if _on_slope(scene, body) else "Which way does Earth pull?"
        return {"question": question, "explanation": f"Weight always points straight down{instead}, whatever the {thing} rests on."}
    if kind == "normal":
        pusher = "A surface" if agent in ("surface", "wall") else f"The {agent}"
        return {"question": f"Which way can the {agent} push on the {thing}?",
                "explanation": f"{pusher} pushes straight out of the face it touches, so N points {words}{instead}."}
    if kind == "friction":
        if body is not None and is_round(body) and body.surfaceId is not None and force is not None and force.regime == "static":
            return {"question": f"Which way would the {thing}'s contact point skid?",
                    "explanation": f"Friction acts against that skid, so f points {words}{instead}."}
        question = f"Which way is the {thing} sliding?" if force is not None and force.regime == "kinetic" \
            else f"Which way would the {thing} slide if the {agent} were perfectly smooth?"
        return {"question": question, "explanation": f"Friction acts against the slide, so f points {words}{instead}."}
    if kind == "tension":
        pushes = student is not None and angle_gap(student.angleDeg, angle) > 150
        question = "Can a rope push, or only pull?" if pushes else f"Which way does the rope run from the {thing}?"
        return {"question": question, "explanation": f"A rope only pulls, along itself, so T points {words}{instead}."}
    if kind == "spring":
        return {"question": "Is the spring stretched or squeezed?",
                "explanation": f"A spring acts back toward its natural length, so Fs points {words}{instead}."}
    if kind == "applied":
        return {"question": "Which way does the hand in the scene push?", "explanation": f"The hand pushes {words}, as the scene draws it."}
    if kind == "buoyancy":
        return {"question": f"Which way does the {scene.medium} push a body sunk in it?",
                "explanation": f"Buoyancy always points straight up{instead}."}
    if kind == "drag":
        return {"question": f"Which way does the {thing} move through the {scene.medium}?",
                "explanation": f"Drag acts against the motion, so Fd points {words}{instead}."}
    name, sym = FORCES.get(kind, (kind, kind))
    return {"question": f"Which way does the {name} ({sym}) point?", "explanation": f"The {name} points {words}."}


def _wrong_agent(finding: Finding, reference: Analysis, scene: Scene, body: Body | None) -> dict[str, str]:
    thing = body.shape if body is not None else "block"
    name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    force = _reference_force(finding, reference)
    agent = _agent(force.exertedBy, scene) if force is not None else "object"
    explanation = {
        "gravity": "The weight is exerted by Earth, which pulls on every object with mass.",
        "normal": f"The normal force is exerted by the {agent} the {thing} presses on.",
        "friction": f"The friction is exerted by the {agent} the {thing} rubs on.",
        "tension": "The tension is exerted by the rope, which pulls along itself.",
        "spring": "The spring force is exerted by the spring, which pulls or pushes back toward its natural length.",
        "applied": "The applied force is exerted by the hand that pushes.",
        "buoyancy": f"The buoyancy is exerted by the {scene.medium} around the {thing}.",
        "drag": f"The drag is exerted by the {scene.medium} the {thing} moves through.",
    }.get(finding.forceType, f"The {name} is exerted by the {agent}.")
    return {"question": f"Which object exerts the {name} ({sym})?", "explanation": explanation}


def _wrong_magnitude(finding: Finding, reference: Analysis, scene: Scene, body: Body | None) -> dict[str, str]:
    thing = body.shape if body is not None else "block"
    _, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    value = finding.expectedMagnitude or 0
    surface = support_surface(scene, body)
    force = _reference_force(finding, reference)
    rolls = body is not None and is_round(body) and body.surfaceId is not None
    pressed = body is not None and (any(push.bodyId == body.id for push in scene.appliedForces) or any(other.onBodyId == body.id for other in scene.bodies))
    kind = finding.forceType
    if kind == "spring":
        explanation = f"Fs = k|x|, so Fs is {value:.1f} N here."
    elif kind == "tension" and reference.regime == "moving" and (pulley := _heavy_pulley(finding, reference, scene)) is not None:
        explanation = f"The {float(pulley.mass):.1f} kg pulley turns, so the rope pulls each side differently, and T is {value:.1f} N here."
    elif kind == "tension" and reference.regime == "moving":
        explanation = f"The blocks speed up, so T does not simply balance a weight, and T is {value:.1f} N here."
    elif kind == "friction" and rolls and force is not None and force.regime == "static":
        explanation = f"Rolling without slipping takes f = {ROLLING[body.shape]}, so f is {value:.1f} N here."
    elif kind == "friction" and force is not None and force.regime == "kinetic":
        explanation = f"Sliding friction is μk times N, so f is {value:.1f} N here."
    elif kind == "friction" and force is not None:
        explanation = f"Static friction is only as large as it must be to hold the {thing}, not always μs times N, so f is {value:.1f} N here."
    elif kind == "normal" and surface is not None and is_wall(surface):
        explanation = f"Only the push presses the {thing} against the wall, so N is {value:.1f} N here."
    elif kind == "buoyancy":
        explanation = f"Fb = ρVg, the weight of the {scene.medium} the {thing} takes the room of, so Fb is {value:.1f} N here."
    elif kind == "normal" and surface is not None and in_fluid(scene):
        explanation = f"In the {scene.medium} the {thing} presses with its weight less its buoyancy, so N is {value:.1f} N here."
    elif kind == "normal" and surface is not None and pressed:
        explanation = f"N balances everything that presses the {thing} into the surface, not just its weight, so N is {value:.1f} N here."
    elif kind == "normal" and surface is not None and surface.angleDeg != 0:
        explanation = f"On a slope N = mg cos θ, not mg, so N is {value:.1f} N here."
    elif kind == "gravity":
        explanation = f"The weight is mg, so it is {value:.1f} N here."
    elif kind == "drag":
        explanation = f"Drag grows with speed, so at this speed Fd is {value:.1f} N."
    else:
        explanation = f"{sym} is {value:.1f} N here."
    return {"question": f"Is {sym} really that size here?", "explanation": explanation}


def _steady(body: Body | None) -> bool:
    """Whether a body already moves when the scene starts (so with a = 0 it keeps a steady speed, not at rest)."""
    return body is not None and bool(body.vx or body.vy)


def _acceleration(finding: Finding, reference: Analysis, scene: Scene, body: Body | None, student: StudentForce | None) -> dict[str, str]:
    """A finding on the student's `a` arrow: a points the way the forces add up to, and its size is ΣF/m; a body whose
    forces cancel has a = 0 and takes no `a` at all."""
    thing = body.shape if body is not None else "block"
    if finding.kind == "missing":
        words = direction_words(finding.expectedAngleDeg, scene, body) if finding.expectedAngleDeg is not None else None
        way = f" {words}" if words else ""
        return {"question": f"Do the forces on the {thing} cancel out, or do they add up to a net force?",
                "explanation": f"They add up to a net force{way}, so the {thing} accelerates that way, and its acceleration (a) is missing."}
    if finding.kind == "extra":
        # An `a` on a body that does accelerate is extra only as a second one.
        if body_acceleration(reference, finding.bodyId) is not None:
            return {"question": f"How many accelerations can the {thing} have at once?",
                    "explanation": f"The {thing} has one acceleration, and it is already drawn, so this second a can go."}
        keeps = "keeps its steady speed" if _steady(body) else "stays at rest"
        return {"question": f"Do the forces on the {thing} cancel out?",
                "explanation": f"They cancel, so the {thing} {keeps} and a = 0, which takes no a arrow."}
    if finding.kind == "misdirected":
        angle = finding.expectedAngleDeg if finding.expectedAngleDeg is not None else 0.0
        words = direction_words(angle, scene, body)
        drawn = direction_words(student.angleDeg, scene, body) if student is not None else None
        instead = f", not {drawn}" if drawn and drawn != words else ""
        return {"question": f"Which way do the forces on the {thing} add up to?",
                "explanation": f"The acceleration points the way the net force does, so a points {words}{instead}."}
    value = finding.expectedMagnitude or 0
    return {"question": "Is a really that size here?",
            "explanation": f"The acceleration is the net force over the mass, a = ΣF/m, so a is {value:.2f} m/s² here."}


def phrase_template(finding: Finding, reference: Analysis, scene: Scene, student_forces=()) -> dict[str, str]:
    name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    body = _body(scene, finding.bodyId)
    thing = body.shape if body is not None else "block"
    if finding.forceType == ACCELERATION:
        return _acceleration(finding, reference, scene, body, _student(finding, student_forces))
    if finding.kind == "missing":
        return _missing(finding, reference, scene, body)
    if finding.kind == "extra":
        repeated = finding.forceType not in NOT_FORCES and any(force.bodyId == finding.bodyId and force.type == finding.forceType for force in reference.forces)
        question = f"Which object would exert this second {name}?" if repeated else "What object is exerting this force?"
        return {"question": question, "explanation": _extra(finding, reference, scene, body)}
    if finding.kind == "optional":
        if finding.studentForceId:
            if finding.forceType != "applied":
                return {"question": f"Must this {name} ({sym}) act here?", "explanation": "It may act here, but Newton's laws leave its size open, so it is optional."}
            return {"question": "Must a push (F) act here?", "explanation": "No push is given in this scene, so F is your choice: keep it to add a push, or remove it."}
        return {"question": f"Could one more force act on this {thing}?", "explanation": f"A {name} ({sym}) may act here, but Newton's laws leave its size open."}
    if finding.kind == "misdirected":
        return _misdirected(finding, reference, scene, body, _student(finding, student_forces))
    if finding.kind == "wrong_agent":
        return _wrong_agent(finding, reference, scene, body)
    return _wrong_magnitude(finding, reference, scene, body)


def _heavy_pulley(finding: Finding, reference: Analysis, scene: Scene):
    """The pulley with mass that the rope pulling on this block runs over, if any."""
    tension = next((f for f in reference.forces if f.bodyId == finding.bodyId and f.type == "tension"
                    and (finding.expectedMagnitude is None or abs(f.magnitude - finding.expectedMagnitude) < 1e-6)), None)
    rope = next((r for r in scene.ropes if tension is not None and r.id == tension.exertedBy), None)
    pulley = next((p for p in scene.pulleys if rope is not None and p.id == rope.pulleyId), None)
    return pulley if pulley is not None and is_heavy(pulley) else None


def templates(findings: list[Finding], reference: Analysis, scene: Scene, student_forces=()) -> list[dict[str, str]]:
    return [phrase_template(finding, reference, scene, student_forces) for finding in findings]


def _first(findings: list[Finding]) -> Finding:
    """The finding to start from: directions and agents before sizes, then the most basic force, then the kind."""
    rank = {kind: index for index, kind in enumerate(ORDER)}
    return min(findings, key=lambda finding: (finding.kind == "wrong_magnitude", rank.get(finding.forceType, len(ORDER)), KINDS.index(finding.kind)))


# The advice in Forces when every arrow is right but some name no agent yet (the app words it the same after an edit).
UNNAMED_AGENTS = "Every arrow points the right way. Tap any arrow with no object named and pick what exerts it, then go on to Sizes."
# The advice in Forces once every arrow is right, without an `a` drawn (every body at rest or at a steady speed) and with.
ALL_RIGHT = "Every arrow is right: the right forces, each the right way. Go on to Sizes to give each one its size in newtons."
ALL_RIGHT_WITH_A = "Every arrow is right: the right forces and the acceleration, each the right way. Go on to Sizes to give each one its size."


def size_advice(student_forces) -> str:
    """The advice in Sizes once every arrow points the right way: the sizes still to give (each force in newtons, a in
    m/s²), else the next step. The app words it the same after an edit (exercise/live.ts)."""
    forces = any(force.magnitude is None for force in _forces(student_forces))
    acceleration = any(force.magnitude is None for force in _accelerations_drawn(student_forces))
    if forces and acceleration:
        return "Every arrow points the right way. Give each force its size in newtons and a its size in m/s², then check again to test the numbers."
    if forces:
        return "Every arrow points the right way. Give each force its size in newtons, then check again to test the numbers."
    if acceleration:
        return "Every arrow points the right way. Give a its size in m/s², the net force over the mass, then check again to test it."
    return "Every force is right, sizes included. Go on to Axes to choose your axes, or press Play my forces to see the motion."


def advice_template(findings: list[Finding], reference: Analysis, scene: Scene, student_forces=(), judge: str = "solver",
                    step: str = "sizes") -> str:
    """The one next step for the whole diagram, in one or two short sentences, without giving away a flag's answer.

    `step` is the exercise step checked from: in "forces" sizes are not judged yet, so a right diagram goes on to Sizes;
    in "axes" they are not judged either, and the moments the student marks are judged in the app.
    """
    blocking = [finding for finding in findings if finding.kind != "optional"]
    if not blocking:
        if judge == "ai":
            return "Every arrow matches what the AI expects here, though sizes are not judged for this setup."
        if step == "forces":
            # An arrow with no agent named is not wrong, but naming what exerts each force is part of drawing them.
            if any(not force.exertedBy for force in _forces(student_forces)):
                return UNNAMED_AGENTS
            return ALL_RIGHT_WITH_A if _accelerations_drawn(student_forces) else ALL_RIGHT
        if step == "axes":
            return "Every force is right. Mark each one's moment about your origin, and press Play my forces to see ΣF = m·a written on your axes."
        return size_advice(student_forces)
    if any(finding.forceType in NOT_FORCES for finding in blocking):
        return "A force always has an object that pushes or pulls, so take out any arrow that nothing exerts."
    first = _first(blocking)
    body = _body(scene, first.bodyId)
    name, kind = body_name(body), first.forceType
    # The acceleration comes after every force: it points the way they add up to, and its size is their sum over m.
    if kind == ACCELERATION:
        if first.kind == "missing":
            return f"Add up the forces on {name}: they don't cancel out, so draw its acceleration too (tap {name} and pick a)."
        if first.kind == "extra":
            return f"Check whether the forces on {name} cancel out: if they do, it has no acceleration to draw."
        if first.kind == "misdirected":
            return f"Add up the forces on {name}: its acceleration points the way their sum does."
        return f"Your arrows point the right way. The size of a is the net force on {name} over its mass."
    if first.kind == "wrong_magnitude":
        motion = next((item for item in reference.motion if item.bodyId == first.bodyId), None)
        if reference.regime == "static" or motion is None:
            return f"Your arrows point the right way. {_capital(name)} stays put, so the forces on it add up to zero: use that to size them."
        return f"Your arrows point the right way. {_capital(name)} {motion_words(scene, body, motion.directionDeg)}, so its forces add up to m·a that way, not to zero."
    if first.kind == "wrong_agent":
        return "Name the object behind each arrow: Earth for the weight, what the body touches for N and f, a rope for T, the hand for a push."
    if first.kind == "extra":
        return f"One arrow on {name} has no object behind it, so for each arrow there, name what pushes or pulls."
    missing = first.kind == "missing"
    if kind == "gravity":
        return f"Start with the force every object with mass feels, then look at what touches {name}." if missing \
            else "Check the weight first: Earth pulls the same way whatever a body rests on."
    if kind == "normal":
        if missing:
            return f"Go around {name} and ask what it touches: everything it presses on pushes back."
        return "On a slope a surface still pushes straight out of itself, not straight up." if _on_slope(scene, body) \
            else "A surface pushes straight out of itself, so aim each normal arrow away from the face it touches."
    if kind == "friction":
        return f"Ask which way {name} would slide if nothing rubbed: friction pushes back against that." if missing \
            else f"Picture {name} with no friction and see which way it would slide: friction points the other way."
    if kind == "tension":
        return f"Follow every rope tied to {name}: each one pulls it along the rope." if missing \
            else "A rope can only pull, along itself, toward what it runs to."
    if kind == "spring":
        return f"Look at the spring on {name}: is it stretched or squeezed?" if missing \
            else "A spring pulls when stretched and pushes when squeezed, back toward its natural length."
    if kind == "applied":
        return f"The scene has a hand pushing {name}, so draw that push too." if missing else "Aim the push the way the hand in the scene pushes."
    if kind == "buoyancy":
        return f"Everything in the {scene.medium} is buoyed up, even at rest, so check each body for that push." if missing \
            else "The fluid always buoys a body straight up."
    if kind == "drag":
        return f"{_capital(name)} moves through the {scene.medium}, so ask what resists that motion." if missing \
            else "Drag always acts against the way a body moves."
    return "Tap a flag to see what to fix."


def _surface_words(scene: Scene, body: Body) -> str | None:
    if body.onBodyId is not None:
        return body_name(_body(scene, body.onBodyId))
    surface = next((surface for surface in scene.surfaces if surface.id == body.surfaceId), None)
    if surface is None:
        return None
    if surface.pivot is not None:
        return "a seesaw plank"
    if is_wall(surface):
        return "a wall"
    smooth = "frictionless " if friction_pair(surface) == (0, 0) else ""
    angle = float(surface.angleDeg)
    return f"{smooth}level ground" if angle == 0 else f"a {smooth}slope at {abs(angle):g}°"


def situation(reference: Analysis, scene: Scene) -> list[dict]:
    """Each body in words: what it rests on, what holds or pushes it, and how it starts to move."""
    def other(rope, body):
        return body_name(_body(scene, rope.toBodyId if rope.fromBodyId == body.id else rope.fromBodyId))

    out = []
    for body in sorted(scene.bodies, key=lambda item: item.label):
        holds = [f"a rope over a pulley to {other(rope, body)}" if rope.pulleyId is not None else f"a rope to {other(rope, body)}"
                 for rope in scene.ropes if body.id in (rope.fromBodyId, rope.toBodyId)]
        holds += ["a rope to a hook above it" if tether.end == "hook" else "a rope to a post" for tether in scene.tethers if tether.bodyId == body.id]
        holds += ["a spring to a hook above it" if spring.end == "hook" else "a spring to a post" for spring in scene.springs if spring.bodyId == body.id]
        holds += ["a hand that pushes it" for push in scene.appliedForces if push.bodyId == body.id]
        motion = next((item for item in reference.motion if item.bodyId == body.id), None)
        size = motion.acceleration if motion is not None and motion.acceleration is not None else reference.acceleration
        moves = f"{motion_words(scene, body, motion.directionDeg)} at {size:.2f} m/s²" if motion is not None else "stays at rest"
        if body.vx or body.vy:
            moves += ", and it already moves when the scene starts"
        out.append({"bodyId": body.id, "name": body_name(body), "massKg": float(body.mass), "restsOn": _surface_words(scene, body),
                    "heldBy": holds, "motion": moves})
    return out


def _force_words(angle: float, exerted_by: str, magnitude: float | None, scene: Scene, body: Body | None) -> str:
    size = f", {magnitude:.1f} N" if magnitude is not None else ", no size given"
    agent = _agent(exerted_by, scene) if exerted_by else "no object named yet"
    return f"points {direction_words(angle, scene, body)}, exerted by {agent}{size}"


def _acceleration_words(angle: float, size: float | None, scene: Scene, body: Body | None) -> str:
    value = f", {size:.2f} m/s²" if size is not None else ", no size given"
    return f"points {direction_words(angle, scene, body)}{value}"


def diagnosis(finding: Finding, reference: Analysis, scene: Scene, student_forces=()) -> dict:
    """A finding in words for the AI: what the student drew, what is right, and the written hint to improve on."""
    body = _body(scene, finding.bodyId)
    if finding.forceType == ACCELERATION:
        student, real = _student(finding, student_forces), body_acceleration(reference, finding.bodyId)
        drawn = _acceleration_words(student.angleDeg, student.magnitude, scene, body) if student is not None else None
        correct = _acceleration_words(real[0], real[1], scene, body) if real is not None else "none: its forces cancel, so a = 0"
        return {"about": f"the acceleration (a) of {body_name(body)}", "kind": finding.kind, "drawn": drawn, "correct": correct,
                "baseline": phrase_template(finding, reference, scene, student_forces)}
    name, sym = FORCES.get(finding.forceType, (finding.forceType, finding.forceType))
    student, force = _student(finding, student_forces), _reference_force(finding, reference)
    drawn = _force_words(student.angleDeg, student.exertedBy, student.magnitude, scene, body) if student is not None else None
    correct = _force_words(force.angleDeg, force.exertedBy, force.magnitude, scene, body) if force is not None and finding.kind != "extra" else None
    about = f"a {'force of motion' if finding.forceType == 'motion' else 'wind'} arrow on {body_name(body)}" if finding.forceType in NOT_FORCES \
        else f"the {name} ({sym}) on {body_name(body)}"
    return {"about": about, "kind": finding.kind, "drawn": drawn, "correct": correct,
            "baseline": phrase_template(finding, reference, scene, student_forces)}
