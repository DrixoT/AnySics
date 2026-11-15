from app.schemas import Analysis, Force, Motion, Scene
from app.solver.families import Solution


def _round(value: float) -> float:
    return round(float(value), 4)


def _angle(value: float) -> float:
    rounded = _round(value % 360)
    return 0.0 if rounded >= 360 else rounded


def build_analysis(scene: Scene, solution: Solution) -> Analysis:
    forces: list[Force] = []
    motion: list[Motion] = []
    a = solution.body_a
    b = solution.body_b
    g = float(scene.g)
    static = solution.regime == "static"

    def add(body_id: str, kind: str, magnitude: float, angle: float, agent: str, regime: str | None = None) -> None:
        forces.append(Force(bodyId=body_id, type=kind, magnitude=_round(magnitude), angleDeg=_angle(angle), exertedBy=agent, regime=regime))

    if solution.family in {"A", "S", "B1"}:
        surface = solution.surface
        assert surface is not None
        theta = float(surface.angleDeg)
        add(a.id, "gravity", float(a.mass) * g, 270, "earth")
        add(a.id, "normal", solution.normal, 90 + theta, surface.id)
        if solution.friction > 1e-9 * max(1.0, solution.max_static):
            if solution.family in {"A", "S"}:
                signed_friction = -solution.drive
                angle = theta if signed_friction > 0 else theta + 180
            else:
                direction = 1 if solution.drive >= 0 else -1
                friction_along_u = -direction * solution.direction_to_pulley
                angle = theta if friction_along_u > 0 else theta + 180
            add(a.id, "friction", solution.friction, angle, surface.id, "static" if static else "kinetic")

        if solution.family == "B1":
            assert b is not None and solution.tension is not None
            rope = scene.ropes[0]
            tension_angle = theta if solution.direction_to_pulley > 0 else theta + 180
            add(a.id, "tension", solution.tension, tension_angle, rope.id)
            add(b.id, "gravity", float(b.mass) * g, 270, "earth")
            add(b.id, "tension", solution.tension, 90, rope.id)

        if solution.applied is not None:
            add(a.id, "applied", float(solution.applied.magnitude), float(solution.applied.angleDeg), "hand")

        if solution.family == "S" and solution.spring is not None and abs(solution.spring_force) > 1e-9:
            spring_angle = theta if solution.spring_force > 0 else theta + 180
            add(a.id, "spring", abs(solution.spring_force), spring_angle, solution.spring.id)

        if not static:
            direction = 1 if solution.drive > 0 else -1
            moves_up_slope = direction > 0 if solution.family in {"A", "S"} else direction * solution.direction_to_pulley > 0
            surface_direction = theta if moves_up_slope else theta + 180
            motion.append(Motion(bodyId=a.id, directionDeg=_angle(surface_direction)))
            if solution.family == "B1":
                assert b is not None
                motion.append(Motion(bodyId=b.id, directionDeg=270 if direction > 0 else 90))
    else:
        assert b is not None and solution.tension is not None
        rope = scene.ropes[0]
        add(a.id, "gravity", float(a.mass) * g, 270, "earth")
        add(a.id, "tension", solution.tension, 90, rope.id)
        add(b.id, "gravity", float(b.mass) * g, 270, "earth")
        add(b.id, "tension", solution.tension, 90, rope.id)
        if not static:
            direction = 1 if solution.drive > 0 else -1
            motion.extend([
                Motion(bodyId=a.id, directionDeg=90 if direction > 0 else 270),
                Motion(bodyId=b.id, directionDeg=270 if direction > 0 else 90),
            ])

    if solution.family == "B2":
        hint = "The two masses balance, so nothing moves." if static else f"The heavier mass wins, so the system accelerates at {solution.acceleration:.2f} m/s²."
    elif solution.family == "S":
        # A stretched spring pulls the block toward its post; a squeezed one pushes it away.
        assert solution.spring is not None
        squeezed = solution.spring_force * (1 if solution.spring.end == 0 else -1) > 1e-9
        word = "push" if squeezed else "pull"
        if static:
            # Name the net the spring leaves with gravity and any push, and its direction, before friction holds it.
            sigma = 1 if solution.spring.end == 0 else -1
            agents = ["The spring", *(["gravity"] if float(surface.angleDeg) > 0 else []), *(["the push"] if solution.applied is not None else [])]
            who = agents[0] if len(agents) == 1 else ", ".join(agents[:-1]) + " and " + agents[-1]
            verb = "leaves" if len(agents) == 1 else "leave"
            if float(surface.angleDeg) > 0:
                way = "up the slope" if solution.drive > 0 else "down the slope"
            else:
                way = "toward the post" if solution.drive * sigma < 0 else "away from the post"
            hint = f"{who} {verb} {abs(solution.drive):.1f} N {way}; friction can hold up to {solution.max_static:.1f} N, so the block stays put."
        else:
            hint = f"The {abs(solution.drive):.1f} N {word} beats friction's {solution.max_static:.1f} N limit, so the block starts at {solution.acceleration:.2f} m/s²."
    elif static:
        hint = f"Friction can hold up to {solution.max_static:.1f} N, more than the {abs(solution.drive):.1f} N pull, so nothing moves."
    else:
        hint = f"The {abs(solution.drive):.1f} N pull beats friction's {solution.max_static:.1f} N limit, so the system accelerates at {solution.acceleration:.2f} m/s²."

    return Analysis(
        supported=True,
        forces=forces,
        drive=_round(solution.drive),
        maxStaticFriction=_round(solution.max_static),
        regime="static" if static else "moving",
        acceleration=_round(solution.acceleration),
        tension=None if solution.tension is None else _round(solution.tension),
        motion=motion,
        hint=hint,
    )
