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


class Body(SchemaModel):
    id: StrictStr
    label: Literal["A", "B"]
    mass: Number
    surfaceId: StrictStr | None
    s: Number
    x: Number
    y: Number


class Pulley(SchemaModel):
    id: StrictStr
    x: Number
    y: Number


class Rope(SchemaModel):
    id: StrictStr
    fromBodyId: StrictStr
    toBodyId: StrictStr
    pulleyId: StrictStr


class AppliedForce(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    magnitude: Number
    angleDeg: Number


class Spring(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    end: Literal[0, 1]
    k: Number
    rest: Number = Field(ge=0)


class Scene(SchemaModel):
    version: Literal[1, 2] = 2
    g: Number = 9.8
    surfaces: list[Surface]
    bodies: list[Body]
    pulleys: list[Pulley]
    ropes: list[Rope]
    appliedForces: list[AppliedForce]
    springs: list[Spring] = []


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


class Motion(SchemaModel):
    bodyId: StrictStr
    directionDeg: float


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


MESSAGES = {
    "too_many_bodies": "Use at most two blocks.",
    "too_many_ropes": "Use one rope at most.",
    "too_many_pulleys": "Use one pulley at most.",
    "too_many_forces": "Use one applied force at most.",
    "hanging_without_rope": "A hanging block needs a rope over a pulley.",
    "rope_same_body": "Tie the rope between two different blocks.",
    "rope_unknown_ref": "Connect the rope to two blocks and a pulley.",
    "body_two_ropes": "A block can hold only one rope.",
    "rope_needs_hanging": "Hang one block below the pulley.",
    "angle_range": "Keep the slope between 0° and 75°.",
    "mass_positive": "Give every block a mass above zero.",
    "friction_order": "Keep 0 ≤ μk ≤ μs ≤ 1.5.",
    "unknown_surface": "Place the block on a surface.",
    "force_unknown_body": "Attach the force to a block.",
    "too_many_springs": "Use one spring at most.",
    "spring_unknown_ref": "Attach the spring to a block on a surface.",
    "spring_k": "Give the spring a stiffness above zero.",
}


def _issue(code: str, element_id: str | None = None) -> ValidationIssue:
    return ValidationIssue(code=code, message=MESSAGES[code], elementId=element_id)


def validate_scene(scene: Scene) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    if len(scene.bodies) > 2:
        issues.append(_issue("too_many_bodies"))
    if len(scene.ropes) > 1:
        issues.append(_issue("too_many_ropes"))
    if len(scene.pulleys) > 1:
        issues.append(_issue("too_many_pulleys"))
    if len(scene.appliedForces) > 1:
        issues.append(_issue("too_many_forces"))
    if len(scene.springs) > 1:
        issues.append(_issue("too_many_springs"))

    surface_ids = {surface.id for surface in scene.surfaces}
    body_ids = {body.id for body in scene.bodies}
    pulley_ids = {pulley.id for pulley in scene.pulleys}
    attached_bodies: set[str] = set()

    for surface in scene.surfaces:
        if not 0 <= surface.angleDeg <= 75:
            issues.append(_issue("angle_range", surface.id))
        if not 0 <= surface.muK <= surface.muS <= 1.5:
            issues.append(_issue("friction_order", surface.id))

    for body in scene.bodies:
        if body.mass <= 0:
            issues.append(_issue("mass_positive", body.id))
        if body.surfaceId is not None and body.surfaceId not in surface_ids:
            issues.append(_issue("unknown_surface", body.id))

    for rope in scene.ropes:
        if rope.fromBodyId not in body_ids or rope.toBodyId not in body_ids or rope.pulleyId not in pulley_ids:
            issues.append(_issue("rope_unknown_ref", rope.id))
            continue
        if rope.fromBodyId == rope.toBodyId:
            issues.append(_issue("rope_same_body", rope.id))
        for body_id in dict.fromkeys((rope.fromBodyId, rope.toBodyId)):
            if body_id in attached_bodies:
                issues.append(_issue("body_two_ropes", body_id))
            attached_bodies.add(body_id)
        ends = [body for body in scene.bodies if body.id in (rope.fromBodyId, rope.toBodyId)]
        if rope.fromBodyId != rope.toBodyId and all(body.surfaceId is not None for body in ends):
            issues.append(_issue("rope_needs_hanging", rope.id))

    for body in scene.bodies:
        if body.surfaceId is None and body.id not in attached_bodies:
            issues.append(_issue("hanging_without_rope", body.id))

    for force in scene.appliedForces:
        if force.bodyId not in body_ids:
            issues.append(_issue("force_unknown_body", force.id))

    for spring in scene.springs:
        body = next((body for body in scene.bodies if body.id == spring.bodyId), None)
        if body is None or body.surfaceId is None or body.surfaceId not in surface_ids:
            issues.append(_issue("spring_unknown_ref", spring.id))
        elif spring.k <= 0:
            issues.append(_issue("spring_k", spring.id))

    return issues
