from app.fluids import in_fluid
from app.schemas import Analysis, Finding, Scene, StudentForce, is_heavy, is_round, is_wall, validate_scene
from app.solver.compare import compare
from app.solver.extras import has_extras, solve_extras
from app.solver.families import solve_family
from app.solver.fbd import build_analysis
from app.solver.system import solve_system


def is_classic(scene: Scene) -> bool:
    """One of the four setups the original solver was written for, which keep its exact answers and sentences: a block
    on a rising or flat surface (with a push or a post spring), that block over a pulley to a hanging block, or two
    hanging blocks over a pulley. Everything else (a wall, a ball that rolls, a pulley with mass or a rope tied to a
    post, too) goes to the general solver, and a pendulum, a seesaw, a car, a body that starts moving and dominoes or
    bricks to `extras`. In a fluid every scene goes to the general solver, which buoys its bodies up."""
    bodies, ropes = scene.bodies, scene.ropes
    if in_fluid(scene):
        return False
    if any(is_wall(surface) for surface in scene.surfaces) or any(is_round(body) for body in bodies) or any(is_heavy(p) for p in scene.pulleys):
        return False
    if scene.tethers or has_extras(scene):
        return False
    if len(bodies) > 2 or len(ropes) > 1 or len(scene.pulleys) > 1 or len(scene.appliedForces) > 1:
        return False
    if any(body.onBodyId is not None or body.label not in ("A", "B") for body in bodies):
        return False
    if any(spring.end == "hook" for spring in scene.springs) or any(float(s.angleDeg) < 0 for s in scene.surfaces):
        return False
    if any(rope.pulleyId is None for rope in ropes):
        return False
    roped = {rope.fromBodyId for rope in ropes} | {rope.toBodyId for rope in ropes}
    if any(body.surfaceId is None and body.id not in roped for body in bodies):
        return False
    if len(bodies) == 2 and not ropes:
        return False
    if ropes and all(body.surfaceId is not None for body in bodies):
        return False
    pushed = {force.bodyId for force in scene.appliedForces}
    return not any(body.surfaceId is None and body.id in pushed for body in bodies)


def solve(scene: Scene) -> Analysis:
    issues = validate_scene(scene)
    if issues:
        return Analysis(supported=False, reason=issues[0].message)
    if has_extras(scene):
        return solve_extras(scene)
    if not is_classic(scene):
        return solve_system(scene)
    solution, failure = solve_family(scene)
    if failure is not None:
        return failure
    assert solution is not None
    return build_analysis(scene, solution)


__all__ = ["solve", "compare", "is_classic", "Analysis", "Finding", "StudentForce"]
