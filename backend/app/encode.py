"""The scene as the AI reads it: a physical frame, with the relations a diagram shows spelled out.

The canvas stores screen pixels (y grows downward) and the position of every block, which is the wrong thing
to hand to a model: it has to guess the frame, and most of the numbers do not matter to the physics. This
module turns a scene into what does: masses, friction, angles in a y-up frame, and which way the rope pulls.
"""

from math import cos, radians, sin

from app.schemas import Body, Pulley, Scene, Surface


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


def _relations(scene: Scene) -> list[str]:
    """Plain statements of how the rope connects the blocks; empty when there is no rope."""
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
        "relations": _relations(scene),
    }
