from app.schemas import Analysis, Finding, Scene, StudentForce
from app.solver.compare import compare
from app.solver.families import solve_family
from app.solver.fbd import build_analysis


def solve(scene: Scene) -> Analysis:
    solution, failure = solve_family(scene)
    if failure is not None:
        return failure
    assert solution is not None
    return build_analysis(scene, solution)


__all__ = ["solve", "compare", "Analysis", "Finding", "StudentForce"]
