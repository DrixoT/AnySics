"""The scene as the AI reads it: a physical frame, with the relations a diagram shows spelled out.

The canvas stores screen pixels (y grows downward) and the position of every block, which is the wrong thing
to hand to a model: it has to guess the frame, and most of the numbers do not matter to the physics. This
module turns a scene into what does: masses, friction, angles in a y-up frame, and which way the rope pulls.
"""

from math import cos, radians, sin

from app.schemas import BODY_SIZE, CONTACT_TOLERANCE, Body, Pulley, Scene, Spring, Surface, Tether, friction_pair, is_heavy, is_round, is_wall
from app.solver.families import BODY_HALF, UNITS_PER_METRE
from app.solver.system import hook_stretch


# What a round body is, and k in its I = k·m·r² about its centre.
ROUND_WORDS = {"ball": ("a solid ball", "2/5"), "cylinder": ("a solid cylinder", "1/2"), "ring": ("a thin ring", "1")}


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
    """Words for moving `direction` (+1: toward the surface's far end) along a surface, whichever way it leans."""
    angle = float(surface.angleDeg)
    if angle == 0:
        return "to the right" if direction > 0 else "to the left"
    if is_wall(surface):
        return "up the wall" if direction * angle > 0 else "down the wall"
    return "up the slope" if direction * angle > 0 else "down the slope"


def spring_stretch(scene: Scene, spring: Spring) -> tuple[Surface, Body, float, float] | None:
    """The spring's surface, block, length and stretch in metres (stretch < 0 when squeezed), by the solver's rule.

    None when the spring's block is not resting on a surface (or hangs from a hook), which validation reports.
    """
    if spring.end == "hook":
        return None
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
        if spring.end == "hook":
            stretch = hook_stretch(scene, spring)
            if stretch is None:
                continue
            lines.append(f"Spring {spring.id} hangs from a fixed hook straight above {spring.bodyId} and holds it from above.")
            if abs(stretch) < 1e-9:
                lines.append(f"Spring {spring.id} is at its natural length, so it exerts no force.")
            elif stretch > 0:
                lines.append(f"Spring {spring.id} is stretched by {stretch:.3f} m, so it pulls {spring.bodyId} up.")
            else:
                lines.append(f"Spring {spring.id} is squeezed by {-stretch:.3f} m, so it pushes {spring.bodyId} down.")
            continue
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
    """Plain statements of how the walls, ropes, touching or stacked blocks and any spring act on the blocks."""
    return _wall_relations(scene) + _round_relations(scene) + [line for rope in scene.ropes for line in _rope_relations(scene, rope)] \
        + _tether_relations(scene) + _contact_relations(scene) + _spring_relations(scene) + _air_relations(scene)


def _tether_post(scene: Scene, tether: Tether) -> str | None:
    """Which way the post a rope is tied to lies from its block, in words; None when the rope fits no block."""
    body = next((b for b in scene.bodies if b.id == tether.bodyId), None)
    if body is None:
        return None
    if tether.end == "hook":
        return "up"
    surface = next((s for s in scene.surfaces if s.id == body.surfaceId), None)
    return None if surface is None else _way(surface, 1 if tether.end == 1 else -1)


def _tether_relations(scene: Scene) -> list[str]:
    lines = []
    for tether in scene.tethers:
        post, block = _tether_post(scene, tether), tether.bodyId
        if post is None:
            continue
        if tether.end == "hook":
            lines.append(f"Rope {tether.id} ties {block} to a fixed hook straight above it: it can pull {block} up, never push, "
                         f"and it goes slack if {block} moves up.")
            continue
        surface = next(b.surfaceId for b in scene.bodies if b.id == block)
        lines.append(f"Rope {tether.id} ties {block} to a fixed post {post} from it, along {surface}: it can pull {block} {post}, "
                     f"never push, and it goes slack if {block} moves {post}. It is tied snug, not stretched, so it pulls only "
                     f"when friction alone cannot hold {block}, and then only what friction cannot hold.")
    return lines


def _round_relations(scene: Scene) -> list[str]:
    lines = []
    for body in scene.bodies:
        if not is_round(body):
            continue
        kind, k = ROUND_WORDS[body.shape]
        if body.surfaceId is not None:
            lines.append(f"{body.id} is {kind} (I = {k} m r^2 about its centre) that can roll along {body.surfaceId}: friction at "
                         f"its contact point turns it as well as pushing it, and a rope or push on it acts at its centre.")
        else:
            lines.append(f"{body.id} is {kind} in the air: it moves like a block, without turning.")
    return lines


def _wall_relations(scene: Scene) -> list[str]:
    lines = []
    for surface in scene.surfaces:
        if not is_wall(surface):
            continue
        # At 90 degrees the blocks rest against the wall's left side, at -90 against its right side.
        side, away = ("right", "left") if float(surface.angleDeg) > 0 else ("left", "right")
        for body in scene.bodies:
            if body.surfaceId == surface.id:
                lines.append(f"{surface.id} is an upright wall to the {side} of {body.id}: it can only push {body.id} to the {away}, "
                             f"and only a push toward the wall presses {body.id} against it; {body.id} can slide up or down along it.")
    return lines


def _contact_relations(scene: Scene) -> list[str]:
    lines = []
    surfaces = {s.id: s for s in scene.surfaces}
    on_surface = [b for b in scene.bodies if b.surfaceId in surfaces]
    for index, first in enumerate(on_surface):
        for second in on_surface[index + 1:]:
            surface = surfaces[first.surfaceId]
            if second.surfaceId != first.surfaceId:
                continue
            if abs(abs(float(first.s) - float(second.s)) * float(surface.length) - BODY_SIZE) <= CONTACT_TOLERANCE:
                ahead, behind = (second, first) if float(second.s) > float(first.s) else (first, second)
                lines.append(f"{behind.id} and {ahead.id} touch on {surface.id}, {ahead.id} {_way(surface, 1)} from {behind.id}: each can push the other but not pull it.")
    bodies = {b.id: b for b in scene.bodies}
    for body in scene.bodies:
        if body.onBodyId is not None:
            mu_s, mu_k = friction_pair(body)
            base = bodies.get(body.onBodyId)
            wall = surfaces.get(base.surfaceId) if base is not None and base.surfaceId else None
            if wall is not None and is_wall(wall):
                lines.append(f"{body.id} rests against {body.onBodyId} on the side away from the wall {wall.id}, so only a push "
                             f"toward the wall presses them together; between them muS is {mu_s} and muK is {mu_k}.")
            else:
                lines.append(f"{body.id} sits on top of {body.onBodyId}; between them muS is {mu_s} and muK is {mu_k}.")
    return lines


def _air_relations(scene: Scene) -> list[str]:
    held = _held(scene)
    return [f"{body.id} is in the air with nothing holding it." for body in scene.bodies
            if body.surfaceId is None and body.onBodyId is None and body.id not in held]


def _rope_relations(scene: Scene, rope) -> list[str]:
    lines = _over_pulley(scene, rope)
    pulley = next((p for p in scene.pulleys if p.id == rope.pulleyId), None)
    if lines and pulley is not None and is_heavy(pulley):
        lines.append(f"Pulley {pulley.id} has a mass of {float(pulley.mass)} kg: it is a uniform disc (I = 1/2 M r^2) that the rope "
                     f"turns without slipping, so while it turns the rope pulls harder on one side of it than on the other.")
    return lines


def _over_pulley(scene: Scene, rope) -> list[str]:
    if rope.pulleyId is None:
        ends = [next((b for b in scene.bodies if b.id == body_id), None) for body_id in (rope.fromBodyId, rope.toBodyId)]
        surface = next((s for s in scene.surfaces if ends[0] is not None and s.id == ends[0].surfaceId), None)
        if None in ends or surface is None:
            return []
        first, second = ends
        toward = 1 if float(second.s) > float(first.s) else -1
        return [f"Rope {rope.id} ties {first.id} straight to {second.id} along {surface.id}: it can pull {first.id} {_way(surface, toward)} and {second.id} {_way(surface, -toward)}, never push."]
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
    if len(resting) == 2:
        lines = [f"Rope {rope.id} joins {first.id} and {second.id} over pulley {pulley.id}."]
        for block in resting:
            surface = next((s for s in scene.surfaces if s.id == block.surfaceId), None)
            if surface is not None:
                way = _way(surface, toward_pulley(block, surface, pulley))
                lines.append(f"The pulley is {way} from {block.id}, so the rope pulls {block.id} {way} along {surface.id}.")
        return lines
    return []


def physical_scene(scene: Scene) -> dict:
    """The scene in a y-up frame without pixel positions, plus the relations the diagram makes visible."""
    bodies = []
    held = _held(scene)
    for body in scene.bodies:
        entry: dict = {"id": body.id, "label": body.label, "massKg": float(body.mass)}
        if is_round(body):
            entry["shape"] = body.shape
        if body.onBodyId is not None:
            mu_s, mu_k = friction_pair(body)
            entry.update(onBlock=body.onBodyId, muS=mu_s, muK=mu_k)
        elif body.surfaceId is not None:
            entry["on"] = body.surfaceId
        elif body.id in held:
            entry["hanging"] = True
        else:
            entry["free"] = True
        bodies.append(entry)
    return {
        "g": float(scene.g),
        "surfaces": [
            {"id": s.id, "angleDeg": float(s.angleDeg), "muS": float(s.muS), "muK": float(s.muK)}
            for s in scene.surfaces
        ],
        "bodies": bodies,
        "pulleys": [{"id": p.id, **({"massKg": float(p.mass)} if is_heavy(p) else {})} for p in scene.pulleys],
        "ropes": [{"id": r.id, "joins": [r.fromBodyId, r.toBodyId], "overPulley": r.pulleyId} for r in scene.ropes],
        "appliedForces": [
            {"id": f.id, "onBody": f.bodyId, "magnitudeN": float(f.magnitude), "angleDeg": float(f.angleDeg)}
            for f in scene.appliedForces
        ],
        "springs": _springs(scene),
        "tethers": [{"id": t.id, "onBody": t.bodyId, "post": "a hook straight above the block" if t.end == "hook" else f"{_tether_post(scene, t)} from the block"}
                    for t in scene.tethers if _tether_post(scene, t) is not None],
        "relations": _relations(scene),
    }


def _held(scene: Scene) -> set[str]:
    """Blocks a rope or a spring holds up, when they are in the air."""
    return {r.fromBodyId for r in scene.ropes} | {r.toBodyId for r in scene.ropes} | {s.bodyId for s in scene.springs} | {t.bodyId for t in scene.tethers}


def _springs(scene: Scene) -> list[dict]:
    out = []
    for spring in scene.springs:
        entry: dict = {"id": spring.id, "onBody": spring.bodyId, "kNPerM": float(spring.k), "restM": float(spring.rest)}
        if spring.end == "hook":
            stretch = hook_stretch(scene, spring)
            if stretch is not None:
                entry["stretchM"] = round(stretch, 4)
                entry["post"] = "a hook straight above the block"
            out.append(entry)
            continue
        found = spring_stretch(scene, spring)
        if found is not None:
            surface, _, _, stretch = found
            entry["stretchM"] = round(stretch, 4)
            entry["post"] = _post_way(surface, spring)
        out.append(entry)
    return out
