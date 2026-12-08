"""The forces at the instant of release for what the general solver leaves out: a pendulum let go to the side, a seesaw,
cars and bodies that already move, and rows of dominoes or walls of bricks.

Analyze plays such a scene out with a physics engine (collisions, swings, jumps), since none of them keeps one
acceleration for long. What is solved here is the start of that motion: every force on every labelled body as the scene
is let go, and each body's acceleration then, which the AI's answer is checked against.

- A pendulum (a block hanging from a hook beside it, see `schemas.swing_of`) is let go from rest, so nothing pulls it
  toward the hook yet: the rope takes the part of its weight along the rope, T = m g cos θ, and the rest, m g sin θ,
  starts it along its arc.
- A seesaw is a plank turning on its fulcrum, let go from rest at its tilt θ (level at 0), with its loads treated as
  particles on its top line, which runs through the pivot: the weights' torques about the pivot turn the plank at
  α = -cos θ (M g d + Σ W x) / (M (L²/12 + d²) + Σ m x²), so each load starts across the plank at α·x, and the plank
  pushes it with N = W cos θ + m α x. Along a tilted plank a block needs W sin θ of friction to stay put: within μs·N it
  holds, else it slides with μk·N; a ball rolls, as on a slope. Friction acts along the line through the pivot, so it
  never turns the plank. A plank resting on its ground at its low end stays there while the weights hold it down.
  (W is a load's weight less the fluid's push, m g - B, in a fluid; the plank feels no fluid.)
- A car's wheels turn freely, so its surface gives it no friction along it (the general solver leaves its friction out).
- A body that already moves feels the forces it would at rest when nothing rubs it: a car, a ball rolling with its
  speed, a block on a smooth surface, a body in the air. A block that starts sliding on a rough surface is not solved.
  A car or block on a spring along its surface may already move too: Analyze swings it on the spring from there.
- Dominoes and bricks stand still until something hits them, so they take no part in the answer.
"""

from math import atan2, cos, degrees, hypot, radians, sin

from app.fluids import buoyancy, fluid_name, in_fluid
from app.schemas import (
    ROLL_FACTOR, Analysis, Body, Force, Motion, Scene, Surface, is_car, is_moving, is_round, is_seesaw, is_wall, seesaw_tilt, swing_of,
)
from app.solver.system import solve_system, surface_stretch

UNITS_PER_METRE = 40


def _round(value: float) -> float:
    return round(float(value), 4)


def _angle(value: float) -> float:
    rounded = _round(value % 360)
    return 0.0 if rounded >= 360 else rounded


def pendulum_ids(scene: Scene) -> set[str]:
    """Bodies hanging from a hook beside them: let go, they swing."""
    return {tether.bodyId for tether in scene.tethers if swing_of(scene, tether) is not None}


def has_extras(scene: Scene) -> bool:
    """Whether the scene holds anything the general solver leaves out, so that its start is solved here."""
    return bool(scene.pieces) or any(is_seesaw(surface) for surface in scene.surfaces) or any(is_car(body) or is_moving(body) for body in scene.bodies) \
        or bool(pendulum_ids(scene))


def _speed(body: Body) -> float:
    return hypot(float(body.vx), float(body.vy))


def _label(scene: Scene, body_id: str) -> str:
    return next((body.label for body in scene.bodies if body.id == body_id), body_id)


def _noun(body: Body) -> str:
    return body.shape if body.shape != "block" else "block"


class _Part:
    """One part of the answer: forces, motion and a sentence, from the pendulums, a seesaw or the general solver."""

    def __init__(self, forces: list[Force], motion: list[Motion], hint: str, tension: float | None = None,
                 drive: float = 0.0, limit: float = 0.0, priority: int = 0):
        self.forces, self.motion, self.hint, self.tension = forces, motion, hint, tension
        self.drive, self.limit, self.priority = drive, limit, priority


def _force(body_id: str, kind: str, magnitude: float, angle: float, agent: str, regime: str | None = None) -> Force | None:
    if magnitude <= 1e-9:
        return None
    return Force(bodyId=body_id, type=kind, magnitude=_round(magnitude), angleDeg=_angle(angle), exertedBy=agent, regime=regime)


def _pendulums(scene: Scene) -> _Part | None:
    g, forces, motion, sentences, tension = float(scene.g), [], [], [], None
    for tether in sorted(scene.tethers, key=lambda item: _label(scene, item.bodyId)):
        swing = swing_of(scene, tether)
        body = next((item for item in scene.bodies if item.id == tether.bodyId), None)
        if swing is None or body is None:
            continue
        theta, mass = radians(swing), float(body.mass)
        # In a fluid the bob hangs with its weight less the fluid's push.
        lift = buoyancy(scene, body)
        heavy = mass * g - lift
        pull = heavy * cos(theta)
        # Toward the hook, in a y-up frame: up and back over the hook's side.
        toward_hook = degrees(atan2(cos(theta), -sin(theta)))
        # Along the arc, toward the bottom of the swing.
        along = degrees(atan2(-abs(sin(theta)), -cos(theta) if swing > 0 else cos(theta)))
        a = heavy / mass * abs(sin(theta))
        forces += [item for item in (_force(body.id, "gravity", mass * g, 270, "earth"), _force(body.id, "buoyancy", lift, 90, "fluid"),
                                     _force(body.id, "tension", pull, toward_hook, tether.id)) if item]
        if a > 1e-9:
            motion.append(Motion(bodyId=body.id, directionDeg=_angle(along), acceleration=_round(a)))
        tension = pull if tension is None else tension
        weight = f"{body.label}'s weight" if lift <= 0 else f"{body.label}'s weight less the push of {fluid_name(scene)}"
        sentences.append(f"Let go at {abs(swing):.0f}° from straight down, the rope takes {pull:.1f} N of {weight} along it and the rest "
                         f"starts it along its arc at {a:.2f} m/s².")
    if not sentences:
        return None
    hint = sentences[0] if len(sentences) == 1 else "Each pendulum starts along its arc, pulled by the part of its weight across its rope."
    return _Part(forces, motion, hint, tension=tension, priority=1)


def _seesaw(scene: Scene, plank: Surface) -> _Part | None:
    """The loads on one seesaw as it is let go from its tilt: particles on the plank's top line, which turns about the pivot."""
    g, length = float(scene.g), float(plank.length) / UNITS_PER_METRE
    pivot, tilt = float(plank.pivot), float(plank.angleDeg)
    theta = radians(tilt)
    # Along the plank (toward its right end) and across it (up from it), in a y-up frame.
    along, across = (cos(theta), sin(theta)), (-sin(theta), cos(theta))
    loads = [body for body in scene.bodies if body.surfaceId == plank.id]
    # Each load's lever arm in metres along the plank, positive toward its right end, and its weight less the fluid's push.
    arms = {body.id: (float(body.s) - pivot) * length for body in loads}
    lifts = {body.id: buoyancy(scene, body) for body in loads}
    heavy = {body.id: float(body.mass) * g - lifts[body.id] for body in loads}
    masses = {body.id: float(body.mass) for body in loads}
    mass, off = float(plank.mass), (0.5 - pivot) * length
    # A plank tilted as far as it goes rests on its ground at its low end, which stops it turning further that way.
    low, high = seesaw_tilt(plank)
    grounded = 1 if tilt >= high - 0.05 else -1 if tilt <= low + 0.05 else 0
    resting = set(arms)
    alpha, held = 0.0, False
    for _ in range(len(loads) + 1):
        torque = -cos(theta) * (mass * g * off + sum(heavy[body_id] * arms[body_id] for body_id in resting))
        inertia = mass * (length ** 2 / 12 + off ** 2) + sum(masses[body_id] * arms[body_id] ** 2 for body_id in resting)
        alpha = torque / inertia if inertia > 1e-12 else 0.0
        held = grounded != 0 and alpha * grounded > 0
        if held:
            alpha = 0.0
        # A load the plank would drop faster than it falls leaves the plank and falls on its own.
        leaving = {body_id for body_id in resting if heavy[body_id] * cos(theta) + masses[body_id] * alpha * arms[body_id] < -1e-9}
        if not leaving:
            break
        resting -= leaving
    forces: list[Force] = []
    motion: list[Motion] = []
    sliding: list[tuple[str, str, float]] = []
    for body in sorted(loads, key=lambda item: item.label):
        m, weight, r = masses[body.id], heavy[body.id], arms[body.id]
        forces += [item for item in (_force(body.id, "gravity", m * g, 270, "earth"), _force(body.id, "buoyancy", lifts[body.id], 90, "fluid")) if item]
        if body.id not in resting:
            ax, ay = 0.0, -weight / m
        else:
            normal = weight * cos(theta) + m * alpha * r
            # Along the plank: the weight's part down it, and the friction that holds the load or slows its slide.
            pull = -weight * sin(theta)
            if is_car(body):
                friction, regime = 0.0, None
            elif is_round(body):
                k = ROLL_FACTOR[body.shape]
                friction, regime = -pull * k / (1 + k), "static"
                if abs(friction) > float(plank.muS) * normal + 1e-9:
                    friction, regime = -float(plank.muK) * normal * (1 if pull > 0 else -1), "kinetic"
            elif abs(pull) <= float(plank.muS) * normal + 1e-9:
                friction, regime = -pull, "static"
            else:
                friction, regime = -float(plank.muK) * normal * (1 if pull > 0 else -1), "kinetic"
            slide = (pull + friction) / m if abs(pull + friction) > 1e-9 else 0.0
            ax = alpha * r * across[0] + slide * along[0]
            ay = alpha * r * across[1] + slide * along[1]
            item = _force(body.id, "normal", normal, tilt + 90, plank.id)
            if item:
                forces.append(item)
            item = _force(body.id, "friction", abs(friction), tilt if friction > 0 else tilt + 180, plank.id, regime)
            if item:
                forces.append(item)
            if abs(slide) > 1e-9:
                verb = "rolls" if is_round(body) and regime == "static" else "slides"
                sliding.append((body.label, verb, slide * (1 if tilt > 0 else -1)))
        size = hypot(ax, ay)
        if size > 1e-9:
            motion.append(Motion(bodyId=body.id, directionDeg=_angle(degrees(atan2(ay, ax))), acceleration=_round(size)))
    # The torques about the pivot, clockwise and counter-clockwise: each load's weight (less the fluid's push) across its
    # lever arm, which a tilt shortens to r cos θ, and the plank's own weight at its middle.
    turns = [-cos(theta) * heavy[body.id] * arms[body.id] for body in loads] + [-cos(theta) * mass * g * off]
    clockwise, counter = sum(-turn for turn in turns if turn < 0), sum(turn for turn in turns if turn > 0)
    weights = "the weights" if not in_fluid(scene) else f"the weights, less the push of {fluid_name(scene)},"
    moves = " and ".join(f"{label} {verb} {'up' if way > 0 else 'down'} the plank at {abs(way):.2f} m/s²" for label, verb, way in sliding)
    slides = f" while {moves}" if moves else ""
    if held:
        end = "left" if grounded > 0 else "right"
        rest = f", while {moves}" if moves else ", so nothing moves"
        return _Part(forces, motion, f"The plank rests on its ground at its {end} end, where {weights} hold it down{rest}.", priority=2)
    if abs(alpha) <= 1e-9:
        stays = "stays level" if abs(tilt) < 1e-9 else "stays where it is"
        hint = (f"{weights[0].upper()}{weights[1:]} turn the plank {clockwise:.1f} N·m one way and {counter:.1f} N·m the other way about "
                f"the pivot, so they balance and the seesaw {stays}{',' if slides else ''}{slides}.")
        return _Part(forces, motion, hint, priority=2)
    down = "right" if alpha < 0 else "left"
    side = [body.label for body in loads if (arms[body.id] > 0) == (down == "right") and abs(arms[body.id]) > 1e-9]
    who = f" on {' and '.join(side)}'s side" if side else f" on its {down}"
    bigger, smaller = (clockwise, counter) if alpha < 0 else (counter, clockwise)
    hint = (f"About the pivot {weights} turn the plank {bigger:.1f} N·m toward the {down} against {smaller:.1f} N·m the other way, "
            f"so the seesaw tips down{who}{slides}.")
    return _Part(forces, motion, hint, priority=2)


def _moving_unsupported(scene: Scene, body: Body) -> str | None:
    """Why the forces on a body that already moves are not solved here, or None when they are the ones it feels at rest
    (validation lets only a free body start moving: in the air, or alone on its surface with no rope or spring)."""
    if not is_moving(body) or is_car(body) or body.surfaceId is None:
        return None
    surface = next((item for item in scene.surfaces if item.id == body.surfaceId), None)
    if surface is not None and (is_round(body) or float(surface.muS) == 0 and float(surface.muK) == 0):
        return None
    return "The forces on a block that starts out sliding on a rough surface are not worked out yet."


def _way(scene: Scene, body: Body, x: float, y: float) -> str:
    """Plain words for the direction (x, y), y up, along the body's surface; empty for a body in the air."""
    surface = next((item for item in scene.surfaces if item.id == body.surfaceId), None)
    if surface is None:
        return ""
    theta = radians(float(surface.angleDeg))
    along = x * cos(theta) + y * sin(theta)
    if abs(float(surface.angleDeg)) < 1e-9:
        return "to the right" if along > 0 else "to the left"
    rising = sin(theta) * along > 0
    if is_wall(surface):
        return "up the wall" if rising else "down the wall"
    return "up the slope" if rising else "down the slope"


def _spring_hint(scene: Scene, body: Body, answer: Analysis) -> str | None:
    """The sentence for a body on a spring along its surface that already moves: it sets off stretching or squeezing the
    spring, which pulls or pushes back harder the further it goes. None for a body no such spring holds."""
    spring = next((item for item in scene.springs if item.bodyId == body.id and item.end != "hook"), None)
    surface = next((item for item in scene.surfaces if item.id == body.surfaceId), None)
    if spring is None or surface is None:
        return None
    speed, noun, k = _speed(body), _noun(body), float(spring.k)
    way = _way(scene, body, float(body.vx), float(body.vy))
    theta = radians(float(surface.angleDeg))
    # Along the surface toward its end; the post stands at its start (end 0) or its end (end 1).
    along = float(body.vx) * cos(theta) + float(body.vy) * sin(theta)
    away = (along > 0) == (spring.end == 0)
    stretches, back = ("stretches", "pulls back") if away else ("squeezes", "pushes back")
    lead = f"The {noun} sets off {way} at {speed:.1f} m/s"
    motion = next((item for item in answer.motion if item.bodyId == body.id), None)
    if motion is None:
        # Within a micrometre of its natural length, as drawn (positions are rounded).
        stretch = surface_stretch(scene, spring) or 0.0
        start = "with the spring at its natural length, so nothing pulls it yet" if abs(stretch) < 1e-6 else "with the forces on it balanced"
        return f"{lead} {start}. As the spring {stretches}, it {back} {k:g} N harder for each metre and slows the {noun}."
    a = motion.acceleration if motion.acceleration is not None else answer.acceleration
    heading, direction = atan2(float(body.vy), float(body.vx)), radians(motion.directionDeg)
    verb = "slows it" if cos(heading - direction) < 0 else "speeds it up"
    return (f"{lead}, and the {abs(answer.drive):.1f} N net force {_way(scene, body, cos(direction), sin(direction))} {verb} at {a:.2f} m/s². "
            f"As the spring {stretches}, it {back} {k:g} N harder for each metre.")


def _moving_hint(scene: Scene, body: Body, answer: Analysis) -> str:
    """The sentence for one body that already moves: it keeps going, or what speeds it up or slows it down."""
    sprung = _spring_hint(scene, body, answer)
    if sprung is not None:
        return sprung
    speed, noun = _speed(body), _noun(body)
    way = _way(scene, body, float(body.vx), float(body.vy))
    motion = next((item for item in answer.motion if item.bodyId == body.id), None)
    if motion is None:
        if body.surfaceId is None:
            return f"Nothing pushes or pulls the {noun}, so it keeps moving at {speed:.1f} m/s."
        free = "Its wheels turn freely and nothing" if is_car(body) else "Nothing"
        return f"{free} pushes or pulls the {noun} along its surface, so it keeps moving {way} at {speed:.1f} m/s."
    a = motion.acceleration if motion.acceleration is not None else answer.acceleration
    resist = next((force for force in answer.forces if force.bodyId == body.id and force.type == "drag"), None)
    if body.surfaceId is None and resist is not None:
        return (f"The {noun} sets off at {speed:.1f} m/s, and its weight, the push of {fluid_name(scene)} and {resist.magnitude:.1f} N of "
                f"drag against its motion change its velocity at {a:.2f} m/s² as it flies along a curve.")
    if body.surfaceId is None:
        return (f"The {noun} sets off at {speed:.1f} m/s and only its weight acts on it, so it falls at {a:.2f} m/s² as it flies "
                f"along a curve.")
    if is_round(body):
        return f"{answer.hint[:-1]}, while already moving {way} at {speed:.1f} m/s."
    heading, direction = atan2(float(body.vy), float(body.vx)), radians(motion.directionDeg)
    verb = "slows it" if cos(heading - direction) < 0 else "speeds it up"
    pull = _way(scene, body, cos(direction), sin(direction))
    if resist is not None:
        lead = f"The {noun}'s wheels turn freely, but" if is_car(body) else "As"
        return (f"{lead} it moves {way} at {speed:.1f} m/s, {fluid_name(scene)} drags it back with {resist.magnitude:.1f} N, so the "
                f"{abs(answer.drive):.1f} N net pull {pull} {verb} at {a:.2f} m/s².")
    lead = f"The {noun}'s wheels turn freely, so nothing rubs it along: it" if is_car(body) else f"Nothing rubs the {noun} along: it"
    return f"{lead} moves {way} at {speed:.1f} m/s, and the {abs(answer.drive):.1f} N pull {pull} {verb} at {a:.2f} m/s²."


def _general(scene: Scene, skip: set[str]) -> tuple[_Part | None, str | None]:
    """The rest of the scene, solved by the general solver: everything but the pendulums, the seesaws and their loads,
    and the dominoes and bricks."""
    keep = [body for body in scene.bodies if body.id not in skip]
    if not keep:
        return None, None
    for body in keep:
        reason = _moving_unsupported(scene, body)
        if reason:
            return None, reason
    kept = {body.id for body in keep}
    planks = {surface.id for surface in scene.surfaces if is_seesaw(surface)}
    rest = scene.model_copy(update={
        "surfaces": [surface for surface in scene.surfaces if surface.id not in planks],
        "bodies": keep,
        "ropes": [rope for rope in scene.ropes if rope.fromBodyId in kept and rope.toBodyId in kept],
        "appliedForces": [force for force in scene.appliedForces if force.bodyId in kept],
        "springs": [spring for spring in scene.springs if spring.bodyId in kept],
        "tethers": [tether for tether in scene.tethers if tether.bodyId in kept],
        "pieces": [],
    })
    answer = solve_system(rest)
    if not answer.supported:
        return None, answer.reason
    motion = _flying(scene, keep, answer)
    if motion != list(answer.motion):
        answer = answer.model_copy(update={"motion": motion, "acceleration": motion[0].acceleration if motion else 0.0, "regime": "moving" if motion else "static"})
    hint = answer.hint
    moving = [body for body in keep if is_moving(body)]
    if len(moving) == 1 and len(keep) == 1:
        hint = _moving_hint(scene, moving[0], answer)
    return _Part(list(answer.forces), list(answer.motion), hint, tension=answer.tension, drive=answer.drive, limit=answer.maxStaticFriction), None


def _flying(scene: Scene, keep: list[Body], answer: Analysis) -> list[Motion]:
    """The answer's motion with each body that already flies through a fluid given its whole acceleration: the solver
    moves a body in the air only up and down, so the part of the drag across (its x part) is added here."""
    motion = list(answer.motion)
    for body in keep:
        resist = next((force for force in answer.forces if force.bodyId == body.id and force.type == "drag"), None)
        if body.surfaceId is not None or body.onBodyId is not None or resist is None:
            continue
        current = next((item for item in motion if item.bodyId == body.id), None)
        size = 0.0 if current is None else current.acceleration if current.acceleration is not None else answer.acceleration
        ay = size * sin(radians(current.directionDeg)) if current is not None else 0.0
        ax = resist.magnitude * cos(radians(resist.angleDeg)) / float(body.mass)
        whole = Motion(bodyId=body.id, directionDeg=_angle(degrees(atan2(ay, ax))), acceleration=_round(hypot(ax, ay)))
        motion = [item for item in motion if item.bodyId != body.id] + ([whole] if hypot(ax, ay) > 1e-9 else [])
    return sorted(motion, key=lambda item: _label(scene, item.bodyId))


def solve_extras(scene: Scene) -> Analysis:
    pendulums = pendulum_ids(scene)
    seesaws = [surface for surface in scene.surfaces if is_seesaw(surface)]
    # Analyze swings a spring's block on its own, so the physics engine cannot play the rest of such a scene beside it.
    if scene.springs and (pendulums or seesaws or scene.pieces):
        return Analysis(supported=False, reason="A spring with a pendulum, a seesaw, dominoes or bricks is not worked out yet.")
    loads = {body.id for body in scene.bodies if any(body.surfaceId == plank.id for plank in seesaws)}
    if any(force.bodyId in loads for force in scene.appliedForces):
        return Analysis(supported=False, reason="A push on a body on a seesaw is not worked out yet.")
    if any(is_moving(body) for body in scene.bodies if body.id in pendulums | loads):
        return Analysis(supported=False, reason="A pendulum or a seesaw that starts out moving is not worked out yet.")
    if any(buoyancy(scene, body) >= float(body.mass) * float(scene.g) for body in scene.bodies if body.id in pendulums):
        return Analysis(supported=False, reason=f"The pendulum's ball is lighter than {fluid_name(scene)} it takes the room of, so it floats up its rope: give it more mass or less volume.")
    parts: list[_Part] = []
    swing = _pendulums(scene)
    if swing is not None:
        parts.append(swing)
    for plank in seesaws:
        part = _seesaw(scene, plank)
        if part is not None:
            parts.append(part)
    general, reason = _general(scene, pendulums | loads)
    if reason:
        return Analysis(supported=False, reason=reason)
    if general is not None:
        parts.append(general)
    if not parts:
        return Analysis(supported=False, reason="Add a block, then press play.")
    forces = [force for part in parts for force in part.forces]
    motion = sorted((item for part in parts for item in part.motion), key=lambda item: _label(scene, item.bodyId))
    # The sentence of the part that moves, the seesaw's and the pendulum's first; the general one's alone when only it does.
    moving = [part for part in parts if part.motion] or parts
    lead = max(moving, key=lambda part: part.priority)
    only = general if general is not None and len(moving) == 1 and moving[0] is general else None
    tension = next((part.tension for part in (general, swing) if part is not None and part.tension is not None), None)
    return Analysis(
        supported=True,
        forces=forces,
        drive=only.drive if only else 0.0,
        maxStaticFriction=only.limit if only else 0.0,
        regime="moving" if motion else "static",
        acceleration=motion[0].acceleration if motion else 0.0,
        tension=tension,
        motion=motion,
        hint=lead.hint,
    )
