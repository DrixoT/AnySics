from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt, StrictStr


Number = StrictFloat | StrictInt


class SchemaModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Surface(SchemaModel):
    id: StrictStr
    x: Number
    y: Number
    length: Number
    angleDeg: Number
    muS: Number
    muK: Number


Label = Literal["A", "B", "C", "D"]
# A block slides; a ball, a cylinder (a disc or a wheel) and a ring (a hoop) are round and can roll.
Shape = Literal["block", "ball", "cylinder", "ring"]
# k in I = k·m·r² about the centre: a solid ball, a solid cylinder and a thin ring.
ROLL_FACTOR = {"ball": 2 / 5, "cylinder": 1 / 2, "ring": 1.0}
# k of a pulley with mass, a uniform disc: the tensions on its two sides differ by k·M·a while it turns.
PULLEY_ROLL = 1 / 2


class Body(SchemaModel):
    id: StrictStr
    label: Label
    mass: Number
    surfaceId: StrictStr | None
    s: Number
    x: Number
    y: Number
    # A block resting on top of another block (its base); muS and muK are the friction between the two.
    onBodyId: StrictStr | None = None
    muS: Number | None = None
    muK: Number | None = None
    # A round body is as wide as a block, and friction at its contact point turns it as well as pushing it along.
    shape: Shape = "block"


class Pulley(SchemaModel):
    id: StrictStr
    x: Number
    y: Number
    # 0 for a massless pulley; with a mass it is a uniform disc (I = PULLEY_ROLL·M·r²) that the rope turns without
    # slipping, so the rope pulls harder on one side than on the other while it turns.
    mass: Number = 0


class Rope(SchemaModel):
    id: StrictStr
    fromBodyId: StrictStr
    toBodyId: StrictStr
    # None: the rope ties two blocks on one surface straight to each other.
    pulleyId: StrictStr | None


class AppliedForce(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    magnitude: Number
    angleDeg: Number


class Spring(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    # 0 or 1: a post at that end of the block's surface. "hook": a hook straight above a hanging block, at height hookY.
    end: Literal[0, 1, "hook"]
    k: Number
    rest: Number = Field(ge=0)
    hookY: Number | None = None


class Tether(SchemaModel):
    """A rope from a block to a fixed post: it only pulls, and goes slack when its block moves toward the post."""
    id: StrictStr
    bodyId: StrictStr
    # 0 or 1: a post at that end of the block's surface, the rope running along the surface to the block's near face.
    # "hook": a hook straight above a hanging block, at height hookY, the rope running down to the block's top.
    end: Literal[0, 1, "hook"]
    hookY: Number | None = None


class Scene(SchemaModel):
    version: Literal[1, 2] = 2
    g: Number = 9.8
    surfaces: list[Surface]
    bodies: list[Body]
    pulleys: list[Pulley]
    ropes: list[Rope]
    appliedForces: list[AppliedForce]
    springs: list[Spring] = []
    tethers: list[Tether] = []


class ValidationIssue(SchemaModel):
    code: StrictStr
    message: StrictStr
    elementId: StrictStr | None = None


class Force(SchemaModel):
    bodyId: StrictStr
    type: Literal["gravity", "normal", "friction", "tension", "applied", "spring"]
    magnitude: float
    angleDeg: float
    exertedBy: StrictStr
    regime: Literal["static", "kinetic"] | None = None
    # True when the force's size is not fixed by Newton's laws alone (two rough blocks tied together at rest share
    # the load in many ways): a student may draw it or leave it out.
    optional: bool = False


class Motion(SchemaModel):
    bodyId: StrictStr
    directionDeg: float
    # This body's own acceleration in m/s² (blocks that slip on each other differ); None means the answer's acceleration.
    acceleration: float | None = None


class Analysis(SchemaModel):
    supported: bool
    reason: str | None = None
    forces: list[Force] = []
    drive: float = 0
    maxStaticFriction: float = 0
    regime: Literal["static", "moving"] = "static"
    acceleration: float = 0
    tension: float | None = None
    motion: list[Motion] = []
    hint: str = ""


class StudentForce(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    type: Literal["gravity", "normal", "friction", "tension", "applied", "spring", "motion", "air"]
    exertedBy: StrictStr
    angleDeg: float
    magnitude: float | None = None


class Finding(SchemaModel):
    kind: Literal["missing", "extra", "misdirected", "wrong_agent", "wrong_magnitude"]
    bodyId: StrictStr
    forceType: StrictStr
    studentForceId: StrictStr | None
    expectedAngleDeg: float | None
    expectedMagnitude: float | None


MAX_BODIES, MAX_ROPES, MAX_PULLEYS = 4, 3, 3
# World units, as the canvas draws them: a block's side and the slack allowed when two blocks touch.
BODY_SIZE = 56
CONTACT_TOLERANCE = 1.0

MESSAGES = {
    "too_many_bodies": "Use at most four blocks.",
    "too_many_ropes": "Use at most three ropes.",
    "too_many_pulleys": "Use at most three pulleys.",
    "too_many_forces": "Give each block one push at most.",
    "rope_same_body": "Tie the rope between two different blocks.",
    "rope_unknown_ref": "Connect the rope to two blocks, over a pulley or straight between them.",
    "body_two_ropes": "A block can hold two ropes at most, one on each side.",
    "hanging_two_ropes": "A hanging block hangs from one rope only.",
    "pulley_one_rope": "A pulley carries one rope only.",
    "rope_needs_pulley": "Run a rope between blocks on different surfaces over a pulley.",
    "rope_same_surface": "Tie two blocks on one surface straight to each other, without a pulley.",
    "angle_range": "Keep the slope between -75° and 75°, or stand it up as a wall at 90°.",
    "mass_positive": "Give every block a mass above zero.",
    "pulley_mass": "Give the pulley a mass of zero or more.",
    "friction_order": "Keep 0 ≤ μk ≤ μs ≤ 1.5.",
    "unknown_surface": "Place the block on a surface.",
    "blocks_overlap": "Keep blocks on one surface from overlapping.",
    "stack_unknown": "Stack the block on another block.",
    "stack_base": "Stack a block only on a block that rests on a surface.",
    "stack_one": "Put one block on another at most.",
    "stack_rope": "A block on another block cannot hold a rope yet.",
    "stack_round": "Stack only blocks: a ball, cylinder or ring cannot sit on a block or carry one.",
    "force_unknown_body": "Attach the force to a block.",
    "too_many_springs": "Use one spring at most.",
    "spring_unknown_ref": "Attach the spring to a block on a surface, or hang a block from it.",
    "spring_hook": "Hang the spring from a hook above its block.",
    "spring_k": "Give the spring a stiffness above zero.",
    "spring_round": "Attach the spring to a block, not to a ball, cylinder or ring.",
    "tether_unknown_ref": "Tie the rope from a block on a surface to a post at one of its ends, or from a hanging block to a hook above it.",
    "tether_hook": "Tie the rope to a hook above its block.",
    "tether_one": "Tie a block to one post at most.",
}


def _issue(code: str, element_id: str | None = None) -> ValidationIssue:
    return ValidationIssue(code=code, message=MESSAGES[code], elementId=element_id)


def is_wall(surface: Surface) -> bool:
    """A surface stood upright: at 90° its blocks rest against its left side, at -90° against its right side."""
    return abs(float(surface.angleDeg)) == 90


def is_round(body: Body) -> bool:
    """A ball, cylinder or ring: it rolls on its surface instead of sliding (unless friction cannot keep up)."""
    return body.shape != "block"


def is_heavy(pulley: Pulley) -> bool:
    """A pulley with mass: the rope turns it, so its two sides pull differently while it turns."""
    return float(pulley.mass) > 0


def friction_pair(item: Surface | Body) -> tuple[float, float]:
    """(μs, μk) of a surface, or of a stacked block on its base (unset reads as frictionless)."""
    return float(item.muS or 0), float(item.muK or 0)


def validate_scene(scene: Scene) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    if len(scene.bodies) > MAX_BODIES:
        issues.append(_issue("too_many_bodies"))
    if len(scene.ropes) > MAX_ROPES:
        issues.append(_issue("too_many_ropes"))
    if len(scene.pulleys) > MAX_PULLEYS:
        issues.append(_issue("too_many_pulleys"))
    if len(scene.springs) > 1:
        issues.append(_issue("too_many_springs"))

    surfaces = {surface.id: surface for surface in scene.surfaces}
    bodies = {body.id: body for body in scene.bodies}
    pulleys = {pulley.id: pulley for pulley in scene.pulleys}

    for pulley in scene.pulleys:
        if pulley.mass < 0:
            issues.append(_issue("pulley_mass", pulley.id))

    for surface in scene.surfaces:
        if not -75 <= surface.angleDeg <= 75 and not is_wall(surface):
            issues.append(_issue("angle_range", surface.id))
        if not 0 <= surface.muK <= surface.muS <= 1.5:
            issues.append(_issue("friction_order", surface.id))

    for body in scene.bodies:
        if body.mass <= 0:
            issues.append(_issue("mass_positive", body.id))
        if body.surfaceId is not None and body.surfaceId not in surfaces:
            issues.append(_issue("unknown_surface", body.id))
        if body.onBodyId is not None:
            base = bodies.get(body.onBodyId)
            if base is None or base.id == body.id or body.surfaceId is not None:
                issues.append(_issue("stack_unknown", body.id))
            elif base.surfaceId is None or base.surfaceId not in surfaces or base.onBodyId is not None:
                issues.append(_issue("stack_base", body.id))
            elif is_round(body) or is_round(base):
                issues.append(_issue("stack_round", body.id))
            elif sum(1 for other in scene.bodies if other.onBodyId == base.id) > 1:
                issues.append(_issue("stack_one", body.id))
            mu_s, mu_k = friction_pair(body)
            if not 0 <= mu_k <= mu_s <= 1.5:
                issues.append(_issue("friction_order", body.id))

    for index, first in enumerate(scene.bodies):
        for second in scene.bodies[index + 1:]:
            surface = surfaces.get(first.surfaceId) if first.surfaceId is not None else None
            if surface is None or second.surfaceId != first.surfaceId:
                continue
            if abs(float(first.s) - float(second.s)) * float(surface.length) < BODY_SIZE - CONTACT_TOLERANCE:
                issues.append(_issue("blocks_overlap", second.id))

    ropes_on: dict[str, int] = {}
    ropes_over: dict[str, int] = {}
    for rope in scene.ropes:
        ends = [bodies.get(rope.fromBodyId), bodies.get(rope.toBodyId)]
        pulley = pulleys.get(rope.pulleyId) if rope.pulleyId is not None else None
        if None in ends or (rope.pulleyId is not None and pulley is None):
            issues.append(_issue("rope_unknown_ref", rope.id))
            continue
        if rope.fromBodyId == rope.toBodyId:
            issues.append(_issue("rope_same_body", rope.id))
            continue
        for body in ends:
            ropes_on[body.id] = ropes_on.get(body.id, 0) + 1
            if body.onBodyId is not None:
                issues.append(_issue("stack_rope", body.id))
        if pulley is None:
            if ends[0].surfaceId is None or ends[0].surfaceId != ends[1].surfaceId:
                issues.append(_issue("rope_needs_pulley", rope.id))
            continue
        ropes_over[pulley.id] = ropes_over.get(pulley.id, 0) + 1
        if ends[0].surfaceId is not None and ends[0].surfaceId == ends[1].surfaceId:
            issues.append(_issue("rope_same_surface", rope.id))

    tied: set[str] = set()
    for tether in scene.tethers:
        body = bodies.get(tether.bodyId)
        airborne = body is not None and body.surfaceId is None and body.onBodyId is None
        if body is None or (tether.end == "hook") != airborne or (tether.end != "hook" and body.surfaceId not in surfaces):
            issues.append(_issue("tether_unknown_ref", tether.id))
            continue
        if body.id in tied:
            issues.append(_issue("tether_one", tether.id))
            continue
        tied.add(body.id)
        ropes_on[body.id] = ropes_on.get(body.id, 0) + 1
        if tether.end == "hook" and (tether.hookY is None or float(tether.hookY) >= float(body.y) - BODY_SIZE / 2):
            issues.append(_issue("tether_hook", tether.id))

    for body in scene.bodies:
        count = ropes_on.get(body.id, 0)
        airborne = body.surfaceId is None and body.onBodyId is None
        if airborne and count > 1:
            issues.append(_issue("hanging_two_ropes", body.id))
        elif count > 2:
            issues.append(_issue("body_two_ropes", body.id))
    for pulley_id, count in ropes_over.items():
        if count > 1:
            issues.append(_issue("pulley_one_rope", pulley_id))

    pushed: dict[str, int] = {}
    for force in scene.appliedForces:
        if force.bodyId not in bodies:
            issues.append(_issue("force_unknown_body", force.id))
            continue
        pushed[force.bodyId] = pushed.get(force.bodyId, 0) + 1
        if pushed[force.bodyId] == 2:
            issues.append(_issue("too_many_forces", force.id))

    for spring in scene.springs:
        body = bodies.get(spring.bodyId)
        if body is None:
            issues.append(_issue("spring_unknown_ref", spring.id))
        elif is_round(body):
            issues.append(_issue("spring_round", spring.id))
        elif spring.end == "hook":
            airborne = body.surfaceId is None and body.onBodyId is None
            if not airborne:
                issues.append(_issue("spring_unknown_ref", spring.id))
            elif spring.hookY is None or float(spring.hookY) >= float(body.y) - BODY_SIZE / 2:
                issues.append(_issue("spring_hook", spring.id))
            elif spring.k <= 0:
                issues.append(_issue("spring_k", spring.id))
        elif body.surfaceId is None or body.surfaceId not in surfaces:
            issues.append(_issue("spring_unknown_ref", spring.id))
        elif spring.k <= 0:
            issues.append(_issue("spring_k", spring.id))

    return issues
