from dataclasses import dataclass
from math import cos, radians, sin

import sympy as sp

from app.schemas import Analysis, AppliedForce, Body, Scene, Spring, Surface, validate_scene


EPSILON = 1e-9
OUTSIDE_REASON = "The solver cannot handle this setup yet, so try one of the presets."
HANGING_FORCE_REASON = "Apply the force to a block resting on a surface."
# Scene units, as the canvas draws them: half a block's width, and world units per metre.
BODY_HALF = 28
UNITS_PER_METRE = 40


@dataclass
class Solution:
    family: str
    body_a: Body
    surface: Surface | None
    body_b: Body | None
    applied: AppliedForce | None
    direction_to_pulley: int = 1
    normal: float = 0.0
    drive: float = 0.0
    max_static: float = 0.0
    regime: str = "static"
    acceleration: float = 0.0
    tension: float | None = None
    friction: float = 0.0
    spring: Spring | None = None
    spring_force: float = 0.0


def _unsupported(reason: str) -> Analysis:
    return Analysis(supported=False, reason=reason)


def _surface_for(scene: Scene, body: Body) -> Surface | None:
    return next((surface for surface in scene.surfaces if surface.id == body.surfaceId), None)


def _classify(scene: Scene) -> tuple[Solution | None, Analysis | None]:
    issues = validate_scene(scene)
    if issues:
        return None, _unsupported(issues[0].message)

    bodies = scene.bodies
    ropes = scene.ropes
    forces = scene.appliedForces
    if scene.springs and ropes:
        return None, _unsupported("A spring works with one block and no rope, so remove the rope.")
    if len(forces) > 0 and next((body for body in bodies if body.id == forces[0].bodyId), None).surfaceId is None:
        return None, _unsupported(HANGING_FORCE_REASON)

    if len(bodies) == 1 and len(scene.springs) == 1 and not ropes and bodies[0].surfaceId is not None:
        body = bodies[0]
        spring = scene.springs[0]
        surface = _surface_for(scene, body)
        length = abs(float(body.s) - spring.end) * float(surface.length) - BODY_HALF
        stretch = length / UNITS_PER_METRE - float(spring.rest)
        sigma = 1 if spring.end == 0 else -1
        spring_force = -float(spring.k) * stretch * sigma
        return Solution("S", body, surface, None, forces[0] if forces else None, spring=spring, spring_force=spring_force), None

    if len(bodies) == 1 and not ropes and not scene.springs and bodies[0].surfaceId is not None:
        body = bodies[0]
        return Solution("A", body, _surface_for(scene, body), None, forces[0] if forces else None), None

    if len(bodies) == 2 and len(ropes) == 1:
        rope = ropes[0]
        pulley = next((p for p in scene.pulleys if p.id == rope.pulleyId), None)
        first = next(body for body in bodies if body.id == rope.fromBodyId)
        second = next(body for body in bodies if body.id == rope.toBodyId)
        if first.surfaceId is not None and second.surfaceId is None:
            surface_body, hanging_body = first, second
        elif second.surfaceId is not None and first.surfaceId is None:
            surface_body, hanging_body = second, first
        else:
            surface_body = hanging_body = None

        if surface_body is not None:
            surface = _surface_for(scene, surface_body)
            angle = radians(float(surface.angleDeg))
            along = float(surface_body.s) * float(surface.length)
            body_x = float(surface.x) + along * cos(angle)
            body_y = float(surface.y) - along * sin(angle)
            dx = float(pulley.x) - body_x
            dy = -(float(pulley.y) - body_y)
            toward_positive = dx * cos(angle) + dy * sin(angle) > 0
            sign = 1 if toward_positive else -1
            applied = next((f for f in forces if f.bodyId == surface_body.id), None)
            return Solution("B1", surface_body, surface, hanging_body, applied, sign), None

        if first.surfaceId is None and second.surfaceId is None and not forces:
            body_a, body_b = sorted((first, second), key=lambda body: body.label)
            return Solution("B2", body_a, None, body_b, None), None

    if not bodies:
        return None, _unsupported("Add a block, then press play.")
    if len(bodies) == 2 and not ropes:
        return None, _unsupported("Tie the two blocks with a rope over a pulley.")
    return None, _unsupported(OUTSIDE_REASON)


def _force_components(solution: Solution) -> tuple[float, float]:
    surface = solution.surface
    assert surface is not None
    force = solution.applied
    if force is None:
        return 0.0, 0.0
    relative = radians(float(force.angleDeg) - float(surface.angleDeg))
    return float(force.magnitude) * sin(relative), float(force.magnitude) * cos(relative)


def _solve_a(scene: Scene, solution: Solution) -> None:
    surface = solution.surface
    assert surface is not None
    body = solution.body_a
    theta = radians(float(surface.angleDeg))
    perpendicular, along = _force_components(solution)
    normal = float(body.mass) * float(scene.g) * cos(theta) - perpendicular
    if normal <= 0:
        solution.normal = normal
        return
    drive = -float(body.mass) * float(scene.g) * sin(theta) + along + (solution.spring_force if solution.family == "S" else 0.0)
    max_static = float(surface.muS) * normal
    solution.normal, solution.drive, solution.max_static = normal, drive, max_static
    eps = EPSILON * max(1.0, max_static)
    if abs(drive) <= max_static + eps:
        solution.friction = abs(drive)
        return

    a = sp.symbols("a", real=True)
    result = sp.solve(sp.Eq(float(body.mass) * a, abs(drive) - float(surface.muK) * normal), a)[0]
    solution.acceleration = max(0.0, float(result))
    solution.friction = float(surface.muK) * normal
    solution.regime = "kinetic"


def _solve_b1(scene: Scene, solution: Solution) -> None:
    surface = solution.surface
    body_b = solution.body_b
    assert surface is not None and body_b is not None
    body_a = solution.body_a
    theta = radians(float(surface.angleDeg))
    perpendicular, along = _force_components(solution)
    normal = float(body_a.mass) * float(scene.g) * cos(theta) - perpendicular
    if normal <= 0:
        solution.normal = normal
        return
    s = solution.direction_to_pulley
    drive = s * (-float(body_a.mass) * float(scene.g) * sin(theta) + along) + float(body_b.mass) * float(scene.g)
    max_static = float(surface.muS) * normal
    solution.normal, solution.drive, solution.max_static = normal, drive, max_static
    eps = EPSILON * max(1.0, max_static)
    if abs(drive) <= max_static + eps:
        solution.friction = abs(drive)
        solution.tension = float(body_b.mass) * float(scene.g)
        return

    direction = 1 if drive > 0 else -1
    a, tension = sp.symbols("a T", real=True)
    friction = float(surface.muK) * normal
    surface_drive = s * (-float(body_a.mass) * float(scene.g) * sin(theta) + along)
    equations = [
        sp.Eq(float(body_a.mass) * a, direction * (tension + surface_drive) - friction),
        sp.Eq(float(body_b.mass) * a, direction * (float(body_b.mass) * float(scene.g) - tension)),
    ]
    result = sp.solve(equations, (a, tension), dict=True)[0]
    solution.acceleration = max(0.0, float(result[a]))
    solution.tension = float(result[tension])
    solution.friction = friction
    solution.regime = "kinetic"


def _solve_b2(scene: Scene, solution: Solution) -> None:
    body_a, body_b = solution.body_a, solution.body_b
    assert body_b is not None
    drive = (float(body_b.mass) - float(body_a.mass)) * float(scene.g)
    solution.drive = drive
    eps = EPSILON
    if abs(drive) <= eps:
        solution.tension = float(body_a.mass) * float(scene.g)
        return
    direction = 1 if drive > 0 else -1
    a, tension = sp.symbols("a T", real=True)
    equations = [
        sp.Eq(float(body_a.mass) * a, direction * (tension - float(body_a.mass) * float(scene.g))),
        sp.Eq(float(body_b.mass) * a, direction * (float(body_b.mass) * float(scene.g) - tension)),
    ]
    result = sp.solve(equations, (a, tension), dict=True)[0]
    solution.acceleration = max(0.0, float(result[a]))
    solution.tension = float(result[tension])
    solution.regime = "kinetic"


def solve_family(scene: Scene) -> tuple[Solution | None, Analysis | None]:
    solution, failure = _classify(scene)
    if failure is not None:
        return None, failure
    assert solution is not None
    if solution.family in {"A", "S"}:
        _solve_a(scene, solution)
    elif solution.family == "B1":
        _solve_b1(scene, solution)
    else:
        _solve_b2(scene, solution)

    if solution.family != "B2" and solution.normal <= 0:
        return None, _unsupported("The push lifts the block off the surface, so make it smaller or aim it lower.")
    if solution.tension is not None and solution.tension < -EPSILON:
        return None, _unsupported("The push would make the rope go slack, so make it smaller.")
    return solution, None
