"""The scene as the AI reads it: a physical frame, with the relations a diagram shows spelled out.

The canvas stores screen pixels (y grows downward) and the position of every block, which is the wrong thing
to hand to a model: it has to guess the frame, and most of the numbers do not matter to the physics. This
module turns a scene into what does: masses, friction, angles in a y-up frame, and which way the rope pulls.
"""

from math import atan2, cos, degrees, hypot, radians, sin

from app.fluids import FLUIDS, buoyancy, drag_terms, in_fluid, litres
from app.schemas import (
    BODY_SIZE, CONTACT_TOLERANCE, Body, Pulley, Scene, Spring, Surface, Tether, friction_pair, is_car, is_heavy, is_moving, is_round, is_seesaw,
    is_wall, seesaw_tilt, swing_of,
)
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


# A spring within a micrometre of its natural length is at it: positions on the board are rounded.
NATURAL = 1e-6


def _spring_relations(scene: Scene) -> list[str]:
    lines = []
    for spring in scene.springs:
        if spring.end == "hook":
            stretch = hook_stretch(scene, spring)
            if stretch is None:
                continue
            lines.append(f"Spring {spring.id} hangs from a fixed hook straight above {spring.bodyId} and holds it from above.")
            if abs(stretch) < NATURAL:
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
        if abs(stretch) < NATURAL:
            lines.append(f"Spring {spring.id} is at its natural length, so it exerts no force.")
        elif stretch > 0:
            lines.append(f"Spring {spring.id} is stretched by {stretch:.3f} m, so it pulls {body.id} {post}.")
        else:
            lines.append(f"Spring {spring.id} is squeezed by {-stretch:.3f} m, so it pushes {body.id} {away}.")
    return lines


def _relations(scene: Scene) -> list[str]:
    """Plain statements of how the walls, ropes, touching or stacked blocks and any spring act on the blocks."""
    return _wall_relations(scene) + _seesaw_relations(scene) + _round_relations(scene) + _car_relations(scene) \
        + [line for rope in scene.ropes for line in _rope_relations(scene, rope)] + _tether_relations(scene) + _contact_relations(scene) \
        + _spring_relations(scene) + _air_relations(scene) + _moving_relations(scene) + _pieces_relations(scene) + _fluid_relations(scene)


def _seesaw_relations(scene: Scene) -> list[str]:
    lines = []
    for surface in scene.surfaces:
        if not is_seesaw(surface):
            continue
        length = float(surface.length) / UNITS_PER_METRE
        pivot = float(surface.pivot) * length
        middle = (0.5 - float(surface.pivot)) * length
        tilt = float(surface.angleDeg)
        side = "at the pivot" if abs(middle) < 1e-9 else f"{abs(middle):.2f} m along it to the {'right' if middle > 0 else 'left'} of the pivot"
        lean = "a level plank" if abs(tilt) < 1e-9 else f"a plank tilted {abs(tilt):g} degrees with its {'right' if tilt > 0 else 'left'} end up"
        lines.append(f"{surface.id} is a seesaw: {lean}, {length:.2f} m long, that turns freely about a fixed fulcrum "
                     f"{pivot:.2f} m from its left end, with a mass of {float(surface.mass)} kg spread evenly along it (its middle "
                     f"is {side}). It is let go {'level' if abs(tilt) < 1e-9 else 'at that tilt'}, from rest.")
        ground = _grounded(surface)
        if ground:
            lines.append(f"The {ground} end of {surface.id} rests on the ground under it: the plank cannot turn further down at that end.")
        for body in scene.bodies:
            if body.surfaceId != surface.id:
                continue
            arm = (float(body.s) - float(surface.pivot)) * length
            where = "right above the pivot" if abs(arm) < 1e-9 else f"{abs(arm):.2f} m along the plank to the {'right' if arm > 0 else 'left'} of the pivot"
            lines.append(f"{body.id} rests on the seesaw {surface.id} {where}; treat it as a point on the plank's top line, which runs through the pivot.")
    return lines


def _grounded(surface: Surface) -> str | None:
    """The end of a seesaw that rests on its ground, tilted as far as it goes that way: "left", "right" or None."""
    low, high = seesaw_tilt(surface)
    tilt = float(surface.angleDeg)
    return "left" if tilt >= high - 0.05 else "right" if tilt <= low + 0.05 else None


def _fluid_relations(scene: Scene) -> list[str]:
    if not in_fluid(scene):
        return []
    return [f"The whole scene is in {scene.medium}: it pushes every body up with its buoyancyN, and drags only on a body that "
            f"moves through it, against its velocity, so a body at rest feels no drag."]


def _car_relations(scene: Scene) -> list[str]:
    return [f"{body.id} is a car on light wheels that turn freely: {body.surfaceId} pushes on it but gives it no friction along it, "
            f"whatever muS and muK say." for body in scene.bodies if is_car(body) and body.surfaceId is not None]


def _moving_relations(scene: Scene) -> list[str]:
    lines = []
    for body in scene.bodies:
        if not is_moving(body):
            continue
        speed = hypot(float(body.vx), float(body.vy))
        heading = degrees(atan2(float(body.vy), float(body.vx))) % 360
        changes = "only the drag on it" if in_fluid(scene) else "none of the forces on it"
        lines.append(f"{body.id} already moves at {speed:.2f} m/s, heading {heading:.1f} degrees, as the scene is let go. That speed "
                     f"changes {changes} at this instant; motion gives the direction of its acceleration.")
    return lines


def _pieces_relations(scene: Scene) -> list[str]:
    lines = []
    for pieces in scene.pieces:
        what = f"a row of {pieces.count} dominoes" if pieces.kind == "dominoes" else f"a wall of bricks, {pieces.count} long and {pieces.rows} high"
        lines.append(f"{pieces.id} is {what} ({float(pieces.mass)} kg each) standing on {pieces.surfaceId}, clear of every body: "
                     f"they stand still until something hits them, and they are not bodies to report.")
    return lines


def _tether_post(scene: Scene, tether: Tether) -> str | None:
    """Which way the post a rope is tied to lies from its block, in words; None when the rope fits no block."""
    body = next((b for b in scene.bodies if b.id == tether.bodyId), None)
    if body is None:
        return None
    if tether.end == "hook":
        swing = swing_of(scene, tether)
        if swing is None:
            return "up"
        return "up and to the left" if swing > 0 else "up and to the right"
    surface = next((s for s in scene.surfaces if s.id == body.surfaceId), None)
    return None if surface is None else _way(surface, 1 if tether.end == 1 else -1)


def _tether_relations(scene: Scene) -> list[str]:
    lines = []
    for tether in scene.tethers:
        post, block = _tether_post(scene, tether), tether.bodyId
        if post is None:
            continue
        swing = swing_of(scene, tether)
        if swing is not None:
            stand = " on the arm of a stand" if tether.stand else ""
            lines.append(f"Rope {tether.id} ties {block} to a fixed hook{stand} {post} of it, {abs(swing):.1f} degrees from straight "
                         f"down: {block} is a pendulum, let go from rest there. The rope pulls {block} toward the hook, never pushes.")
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
    seesaws = {surface.id for surface in scene.surfaces if is_seesaw(surface)}
    for body in scene.bodies:
        if not is_round(body) or body.surfaceId in seesaws:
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
        if is_round(body) or is_car(body):
            entry["shape"] = body.shape
        if is_moving(body):
            # Its speed's parts to the right and up, in m/s: words, not the canvas's x and y.
            entry["velocityMps"] = {"right": round(float(body.vx), 4), "up": round(float(body.vy), 4)}
        if body.onBodyId is not None:
            mu_s, mu_k = friction_pair(body)
            entry.update(onBlock=body.onBodyId, muS=mu_s, muK=mu_k)
        elif body.surfaceId is not None:
            entry["on"] = body.surfaceId
        elif body.id in held:
            entry["hanging"] = True
        else:
            entry["free"] = True
        if in_fluid(scene):
            b, c = drag_terms(scene, body)
            entry["fluid"] = {"volumeL": round(litres(body), 4), "buoyancyN": round(buoyancy(scene, body), 4),
                              "dragLinearNsPerM": round(b, 6), "dragQuadraticNs2PerM2": round(c, 6)}
        bodies.append(entry)
    density, viscosity = FLUIDS[scene.medium]
    return {
        "g": float(scene.g),
        **({"medium": {"name": scene.medium, "densityKgPerM3": density, "viscosityPaS": viscosity}} if in_fluid(scene) else {}),
        "surfaces": [
            {"id": s.id, "angleDeg": float(s.angleDeg), "muS": float(s.muS), "muK": float(s.muK), **_seesaw(s)}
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
        "tethers": [_tether(scene, t) for t in scene.tethers if _tether_post(scene, t) is not None],
        **({"pieces": [{"id": p.id, "kind": p.kind, "on": p.surfaceId, "count": p.count, "rows": p.rows, "massKgEach": float(p.mass)}
                       for p in scene.pieces]} if scene.pieces else {}),
        "relations": _relations(scene),
    }


def _seesaw(surface: Surface) -> dict:
    if not is_seesaw(surface):
        return {}
    ground = _grounded(surface)
    return {"seesaw": {"pivotAt": float(surface.pivot), "plankLengthM": round(float(surface.length) / UNITS_PER_METRE, 4),
                       "plankMassKg": float(surface.mass), **({"restsOnGround": ground} if ground else {})}}


def _tether(scene: Scene, tether: Tether) -> dict:
    entry: dict = {"id": tether.id, "onBody": tether.bodyId}
    swing = swing_of(scene, tether)
    if swing is not None:
        entry.update(post=f"a hook {_tether_post(scene, tether)} of the block", swingDeg=round(abs(swing), 2))
    elif tether.end == "hook":
        entry["post"] = "a hook straight above the block"
    else:
        entry["post"] = f"{_tether_post(scene, tether)} from the block"
    return entry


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
