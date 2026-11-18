"""The scene as the AI reads it: a physical frame, with the relations a diagram shows spelled out.

The canvas stores screen pixels (y grows downward) and the position of every block, which is the wrong thing
to hand to a model: it has to guess the frame, and most of the numbers do not matter to the physics. This
module turns a scene into what does: masses, friction, angles in a y-up frame, and which way the rope pulls.
"""

from math import cos, radians, sin

from app.schemas import Body, Pulley, Scene, Spring, Surface
from app.solver.families import BODY_HALF, UNITS_PER_METRE


def toward_pulley(body: Body, surface: Surface, pulley: Pulley) -> int:
    """+1 when the pulley lies up the surface from the block (to its right when flat), else -1.

    Same rule as the solver's ``direction_to_pulley``; screen y is flipped to get a y-up frame.
    """
    angle = radians(float(surface.angleDeg))
    along = float(body.s) * float(surface.length)
    body_x = float(surface.x) + along * cos(angle)
    body_y = float(surface.y) - along * sin(angle)
    dx = float(pulley.x) - body_x
    dy = -(float(pulley.y) - body_y)
    return 1 if dx * cos(angle) + dy * sin(angle) > 0 else -1


def _way(surface: Surface, direction: int) -> str:
    if float(surface.angleDeg) == 0:
        return "to the right" if direction > 0 else "to the left"
    return "up the slope" if direction > 0 else "down the slope"


def spring_stretch(scene: Scene, spring: Spring) -> tuple[Surface, Body, float, float] | None:
    """The spring's surface, block, length and stretch in metres (stretch < 0 when squeezed), by the solver's rule.

    None when the spring's block is not resting on a surface, which validation reports.
    """
    body = next((b for b in scene.bodies if b.id == spring.bodyId), None)
    surface = next((s for s in scene.surfaces if body is not None and s.id == body.surfaceId), None)
    if body is None or surface is None:
        return None
    length = (abs(float(body.s) - spring.end) * float(surface.length) - BODY_HALF) / UNITS_PER_METRE
    return surface, body, length, length - float(spring.rest)


def _post_way(surface: Surface, spring: Spring) -> str:
    """Which way the spring's post is from its block: end 1 is up the surface (its right end when flat)."""
    return _way(surface, 1 if spring.end == 1 else -1)


def _spring_relations(scene: Scene) -> list[str]:
    lines = []
    for spring in scene.springs:
        found = spring_stretch(scene, spring)
        if found is None:
            continue
        surface, body, _, stretch = found
        post = _post_way(surface, spring)
        away = _way(surface, -1 if spring.end == 1 else 1)
        lines.append(f"Spring {spring.id} joins {body.id} to a fixed post {post} from it, along {surface.id}.")
        if abs(stretch) < 1e-9:
            lines.append(f"Spring {spring.id} is at its natural length, so it exerts no force.")
        elif stretch > 0:
            lines.append(f"Spring {spring.id} is stretched by {stretch:.3f} m, so it pulls {body.id} {post}.")
        else:
            lines.append(f"Spring {spring.id} is squeezed by {-stretch:.3f} m, so it pushes {body.id} {away}.")
    return lines


def _relations(scene: Scene) -> list[str]:
    """Plain statements of how the rope and any spring act on the blocks; empty when there is neither."""
    return _rope_relations(scene) + _spring_relations(scene)


def _rope_relations(scene: Scene) -> list[str]:
    if not scene.ropes:
        return []
    rope = scene.ropes[0]
    pulley = next((p for p in scene.pulleys if p.id == rope.pulleyId), None)
    ends = [next((b for b in scene.bodies if b.id == body_id), None) for body_id in (rope.fromBodyId, rope.toBodyId)]
    if pulley is None or None in ends:
        return []
    first, second = ends
    resting = [body for body in (first, second) if body.surfaceId is not None]
    hanging = [body for body in (first, second) if body.surfaceId is None]

    if len(resting) == 1 and len(hanging) == 1:
        block, weight = resting[0], hanging[0]
        surface = next((s for s in scene.surfaces if s.id == block.surfaceId), None)
        if surface is None:
            return []
        way = _way(surface, toward_pulley(block, surface, pulley))
        return [
            f"Rope {rope.id} joins {block.id} to {weight.id} over pulley {pulley.id}.",
            f"{weight.id} hangs straight down from the pulley.",
            f"The pulley is {way} from {block.id}, so the rope pulls {block.id} {way} along {surface.id}.",
        ]
    if len(hanging) == 2:
        left, right = sorted(hanging, key=lambda body: (float(body.x), body.label))
        return [
            f"Rope {rope.id} joins {left.id} and {right.id} over pulley {pulley.id}.",
            f"Both blocks hang straight down from the pulley, {left.id} on the left and {right.id} on the right.",
        ]
    return []


def physical_scene(scene: Scene) -> dict:
    """The scene in a y-up frame without pixel positions, plus the relations the diagram makes visible."""
    bodies = []
    for body in scene.bodies:
        entry: dict = {"id": body.id, "label": body.label, "massKg": float(body.mass)}
        if body.surfaceId is None:
            entry["hanging"] = True
        else:
            entry["on"] = body.surfaceId
        bodies.append(entry)
    return {
        "g": float(scene.g),
        "surfaces": [
            {"id": s.id, "angleDeg": float(s.angleDeg), "muS": float(s.muS), "muK": float(s.muK)}
            for s in scene.surfaces
        ],
        "bodies": bodies,
        "pulleys": [{"id": p.id} for p in scene.pulleys],
        "ropes": [{"id": r.id, "joins": [r.fromBodyId, r.toBodyId], "overPulley": r.pulleyId} for r in scene.ropes],
        "appliedForces": [
            {"id": f.id, "onBody": f.bodyId, "magnitudeN": float(f.magnitude), "angleDeg": float(f.angleDeg)}
            for f in scene.appliedForces
        ],
        "springs": _springs(scene),
        "relations": _relations(scene),
    }


def _springs(scene: Scene) -> list[dict]:
    out = []
    for spring in scene.springs:
        entry: dict = {"id": spring.id, "onBody": spring.bodyId, "kNPerM": float(spring.k), "restM": float(spring.rest)}
        found = spring_stretch(scene, spring)
        if found is not None:
            surface, _, _, stretch = found
            entry["stretchM"] = round(stretch, 4)
            entry["post"] = _post_way(surface, spring)
        out.append(entry)
    return out
