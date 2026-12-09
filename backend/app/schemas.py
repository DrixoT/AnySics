from math import asin, atan2, degrees, hypot
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt, StrictStr

from app.fluids import VOLUME_RANGE, Medium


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
    # A plank resting on a fulcrum at `pivot` (0..1 along it) that turns, a seesaw or a lever, with `mass` (kg) of its
    # own; None for a fixed surface. Its fulcrum stands FULCRUM below the plank on a ground of its own.
    pivot: Number | None = None
    mass: Number = 0
    # A surface that starts across an empty gap from the end of the surface `gapFrom`: the landing of a jump.
    gapFrom: StrictStr | None = None


Label = Literal["A", "B", "C", "D"]
# A block slides; a ball, a cylinder (a disc or a wheel) and a ring (a hoop) are round and can roll; a car runs on light
# wheels that turn freely, so its surface pushes on it but never rubs it along.
Shape = Literal["block", "ball", "cylinder", "ring", "car"]
# k in I = k·m·r² about the centre: a solid ball, a solid cylinder and a thin ring.
ROLL_FACTOR = {"ball": 2 / 5, "cylinder": 1 / 2, "ring": 1.0}
# k of a pulley with mass, a uniform disc: the tensions on its two sides differ by k·M·a while it turns.
PULLEY_ROLL = 1 / 2


class Body(SchemaModel):
    id: StrictStr
    label: Label
    mass: Number
    surfaceId: StrictStr | None
    s: Number
    x: Number
    y: Number
    # A block resting on top of another block (its base); muS and muK are the friction between the two.
    onBodyId: StrictStr | None = None
    muS: Number | None = None
    muK: Number | None = None
    # A round body is as wide as a block, and friction at its contact point turns it as well as pushing it along.
    shape: Shape = "block"
    # Its velocity when the scene is let go, in m/s (x to the right, y up): 0 for a body that starts at rest.
    vx: Number = 0
    vy: Number = 0
    # Its volume in litres, which sets how hard a fluid buoys it up and drags on it (see `app.fluids`); None for the
    # default. It does nothing in a vacuum.
    volume: Number | None = None


class Pulley(SchemaModel):
    id: StrictStr
    x: Number
    y: Number
    # 0 for a massless pulley; with a mass it is a uniform disc (I = PULLEY_ROLL·M·r²) that the rope turns without
    # slipping, so the rope pulls harder on one side than on the other while it turns.
    mass: Number = 0


class Rope(SchemaModel):
    id: StrictStr
    fromBodyId: StrictStr
    toBodyId: StrictStr
    # None: the rope ties two blocks on one surface straight to each other.
    pulleyId: StrictStr | None


class AppliedForce(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    magnitude: Number
    angleDeg: Number


class Spring(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    # 0 or 1: a post at that end of the block's surface. "hook": a hook straight above a hanging block, at height hookY.
    end: Literal[0, 1, "hook"]
    k: Number
    rest: Number = Field(ge=0)
    hookY: Number | None = None


class Tether(SchemaModel):
    """A rope from a block to a fixed post: it only pulls, and goes slack when its block moves toward the post."""
    id: StrictStr
    bodyId: StrictStr
    # 0 or 1: a post at that end of the block's surface, the rope running along the surface to the block's near face.
    # "hook": a hook above a hanging block, at height hookY, the rope running down to the block's top. With hookX the
    # hook is not straight above the block: the rope leans, and let go the block swings (a pendulum).
    end: Literal[0, 1, "hook"]
    hookY: Number | None = None
    hookX: Number | None = None
    # The hook hangs from the arm of a stand on the ground (a post beside the swing), not from the ceiling.
    stand: bool = False


PieceKind = Literal["dominoes", "bricks"]


class Pieces(SchemaModel):
    """Light rigid pieces standing on a surface, which a moving body can knock over: a row of dominoes standing on
    end, or a wall of bricks laid in courses. Only Analyze's physics moves them; the solver leaves them out."""
    id: StrictStr
    kind: PieceKind
    surfaceId: StrictStr
    # Where the middle of the row or wall stands along its surface, 0..1.
    s: Number
    # Dominoes in the row, or bricks in each course of the wall.
    count: StrictInt
    # Courses of bricks, one above the other; a row of dominoes has 1.
    rows: StrictInt = 1
    # Each piece's mass, in kg.
    mass: Number


class Scene(SchemaModel):
    version: Literal[1, 2] = 2
    g: Number = 9.8
    surfaces: list[Surface]
    bodies: list[Body]
    pulleys: list[Pulley]
    ropes: list[Rope]
    appliedForces: list[AppliedForce]
    springs: list[Spring] = []
    tethers: list[Tether] = []
    pieces: list[Pieces] = []
    # The fluid the whole scene is set in, which buoys every body up and drags on what moves (see `app.fluids`).
    medium: Medium = "vacuum"


class ValidationIssue(SchemaModel):
    code: StrictStr
    message: StrictStr
    elementId: StrictStr | None = None


class Force(SchemaModel):
    bodyId: StrictStr
    type: Literal["gravity", "normal", "friction", "tension", "applied", "spring", "buoyancy", "drag"]
    magnitude: float
    angleDeg: float
    exertedBy: StrictStr
    regime: Literal["static", "kinetic"] | None = None
    # True when the force's size is not fixed by Newton's laws alone (two rough blocks tied together at rest share
    # the load in many ways): a student may draw it or leave it out.
    optional: bool = False


class Motion(SchemaModel):
    bodyId: StrictStr
    directionDeg: float
    # This body's own acceleration in m/s² (blocks that slip on each other differ); None means the answer's acceleration.
    acceleration: float | None = None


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


class BodyPoint(SchemaModel):
    """A point on a body in its own frame, in world units: from its centre, x along its base and y down it."""
    x: float = Field(ge=-100, le=100)
    y: float = Field(ge=-100, le=100)


class StudentForce(SchemaModel):
    id: StrictStr
    bodyId: StrictStr
    # "acceleration" is the student's arrow for the body's acceleration (a), drawn beside it: no force, and no agent.
    type: Literal["gravity", "normal", "friction", "tension", "applied", "spring", "buoyancy", "drag", "motion", "air", "acceleration"]
    exertedBy: StrictStr
    angleDeg: float
    magnitude: float | None = None
    # Where the student says the force acts, when they set it (else at its centre, the arrow leaving the body's edge).
    at: BodyPoint | None = None
    # The student's mark for its moment about their axes' origin (counter-clockwise out of the page, or into it, or
    # none); the frontend judges it from the drawing, so the check only carries it.
    moment: Literal["out", "in", "none"] | None = None


class Finding(SchemaModel):
    kind: Literal["missing", "extra", "optional", "misdirected", "wrong_agent", "wrong_magnitude"]
    bodyId: StrictStr
    forceType: StrictStr
    studentForceId: StrictStr | None
    expectedAngleDeg: float | None
    expectedMagnitude: float | None


MAX_BODIES, MAX_ROPES, MAX_PULLEYS, MAX_PIECES = 4, 3, 3, 3
# World units, as the canvas draws them: a block's side and the slack allowed when two blocks touch.
BODY_SIZE = 56
CONTACT_TOLERANCE = 1.0
# A domino (width, height) and the step from one domino's middle to the next; a brick (length, height). World units.
DOMINO, DOMINO_STEP = (10.0, 52.0), 34.0
BRICK = (36.0, 18.0)
PIECE_LIMITS = {"dominoes": (12, 1), "bricks": (6, 8)}  # most pieces in a row (or a course), and most courses
# A seesaw's fulcrum: how far its ground lies below the plank, and the plank's thickness under its surface line.
FULCRUM, PLANK = 64.0, 8.0
# The steepest a seesaw may start, in degrees, on a side whose end is too short to reach its ground.
SEESAW_TILT = 45.0
# A pendulum's stand: how far below the bob's lowest point its foot stands, and how far its post stays clear of the swing.
STAND_CLEAR, STAND_ROOM = 24.0, 16.0
# The steepest a slope with dominoes or bricks standing on it may be, the fastest start, and the widest swing.
PIECE_SLOPE, TOP_SPEED, WIDEST_SWING = 30.0, 40.0, 80.0

MESSAGES = {
    "too_many_bodies": "Use at most four blocks.",
    "too_many_ropes": "Use at most three ropes.",
    "too_many_pulleys": "Use at most three pulleys.",
    "too_many_forces": "Give each block one push at most.",
    "rope_same_body": "Tie the rope between two different blocks.",
    "rope_unknown_ref": "Connect the rope to two blocks, over a pulley or straight between them.",
    "body_two_ropes": "A block can hold two ropes at most, one on each side.",
    "hanging_two_ropes": "A hanging block hangs from one rope only.",
    "pulley_one_rope": "A pulley carries one rope only.",
    "rope_needs_pulley": "Run a rope between blocks on different surfaces over a pulley.",
    "rope_same_surface": "Tie two blocks on one surface straight to each other, without a pulley.",
    "angle_range": "Keep the slope between -75° and 75°, or stand it up as a wall at 90°.",
    "mass_positive": "Give every block a mass above zero.",
    "volume_range": "Give every body a volume from 0.01 L to 100000 L.",
    "pulley_mass": "Give the pulley a mass of zero or more.",
    "friction_order": "Keep 0 ≤ μk ≤ μs ≤ 1.5.",
    "unknown_surface": "Place the block on a surface.",
    "blocks_overlap": "Keep blocks on one surface from overlapping.",
    "stack_unknown": "Stack the block on another block.",
    "stack_base": "Stack a block only on a block that rests on a surface.",
    "stack_one": "Put one block on another at most.",
    "stack_rope": "A block on another block cannot hold a rope yet.",
    "stack_round": "Stack only blocks: a ball, cylinder or ring cannot sit on a block or carry one.",
    "force_unknown_body": "Attach the force to a block.",
    "too_many_springs": "Use one spring at most.",
    "spring_unknown_ref": "Attach the spring to a block on a surface, or hang a block from it.",
    "spring_hook": "Hang the spring from a hook above its block.",
    "spring_k": "Give the spring a stiffness above zero.",
    "spring_round": "Attach the spring to a block, not to a ball, cylinder or ring.",
    "tether_unknown_ref": "Tie the rope from a block on a surface to a post at one of its ends, or from a hanging block to a hook above it.",
    "tether_hook": "Tie the rope to a hook above its block.",
    "tether_one": "Tie a block to one post at most.",
    "too_many_pieces": "Use at most three rows of dominoes or walls of bricks.",
    "pieces_unknown_ref": "Stand the dominoes or bricks on a surface that is not a wall or a seesaw.",
    "pieces_count": "Stand up to twelve dominoes in a row, or build a wall up to six bricks long and eight high.",
    "pieces_mass": "Give each domino or brick a mass above zero.",
    "pieces_slope": "Stand dominoes or bricks on a surface no steeper than 30°.",
    "pieces_fit": "Keep the dominoes or bricks on their surface, clear of the blocks and of each other.",
    "seesaw_tilt": "Start a seesaw with its fulcrum along it, tilted at most until its low end rests on its ground.",
    "seesaw_mass": "Give the seesaw's plank a mass of zero or more.",
    "seesaw_load": "On a seesaw, put blocks or balls only, with no rope, spring or block on top.",
    "speed_range": "Keep a starting speed under 40 m/s.",
    "car_alone": "A car cannot sit on a block, carry one or hang from a spring.",
    "swing_range": "Pull a pendulum out at most 80° from straight down.",
    "speed_tied": "Only a body that no rope holds and that hangs from no spring, on nothing and carrying nothing, can start moving.",
}


def _issue(code: str, element_id: str | None = None) -> ValidationIssue:
    return ValidationIssue(code=code, message=MESSAGES[code], elementId=element_id)


def is_wall(surface: Surface) -> bool:
    """A surface stood upright: at 90° its blocks rest against its left side, at -90° against its right side."""
    return abs(float(surface.angleDeg)) == 90


def is_round(body: Body) -> bool:
    """A ball, cylinder or ring: it rolls on its surface instead of sliding (unless friction cannot keep up)."""
    return body.shape in ROLL_FACTOR


def is_car(body: Body) -> bool:
    """A car: its wheels turn freely, so its surface pushes on it but gives it no friction along it."""
    return body.shape == "car"


def is_seesaw(surface: Surface) -> bool:
    """A plank on a fulcrum that turns, a seesaw or a lever (see `Surface.pivot`)."""
    return surface.pivot is not None


def seesaw_tilt(surface: Surface) -> tuple[float, float]:
    """How far a seesaw may start tilted, in degrees, as (lowest, highest): highest with its left end down (the plank
    rising to the right, as a positive angle does), lowest with its right end down, each as far as that end's lower
    corner coming to rest on the fulcrum's ground (FULCRUM below the pivot, the plank PLANK thick under its top line),
    and never past SEESAW_TILT."""
    def side(arm: float) -> float:
        reach = hypot(arm, PLANK)
        return SEESAW_TILT if reach <= FULCRUM else min(SEESAW_TILT, degrees(asin(FULCRUM / reach) - atan2(PLANK, arm)))
    pivot, length = float(surface.pivot), float(surface.length)
    return -side((1 - pivot) * length), side(pivot * length)


def is_moving(body: Body) -> bool:
    """Whether a body already moves when the scene is let go."""
    return abs(float(body.vx)) > 1e-9 or abs(float(body.vy)) > 1e-9


def swing_of(scene: Scene, tether: Tether) -> float | None:
    """How far from straight down (degrees, positive when the block hangs out to the right of its hook) a rope from a hook
    holds its block: a pendulum let go from there. None for a rope that is not tied to a hook beside its block."""
    if tether.end != "hook" or tether.hookX is None or tether.hookY is None:
        return None
    body = next((item for item in scene.bodies if item.id == tether.bodyId), None)
    if body is None:
        return None
    dx, dy = float(body.x) - float(tether.hookX), float(body.y) - float(tether.hookY)
    if abs(dx) <= 0.5:
        return None
    return degrees(atan2(dx, dy))


def stand_of(scene: Scene, tether: Tether) -> tuple[float, float] | None:
    """Where the stand a hook hangs from stands: its post's x and its foot's y, in world units (y down). The post stands
    to the left of the hook, clear of the widest the block swings, and its foot below the block's lowest point."""
    body = next((item for item in scene.bodies if item.id == tether.bodyId), None)
    if not tether.stand or tether.end != "hook" or tether.hookY is None or body is None:
        return None
    hook_x = float(tether.hookX) if tether.hookX is not None else float(body.x)
    dx, dy = float(body.x) - hook_x, float(body.y) - float(tether.hookY)
    reach = (dx * dx + dy * dy) ** 0.5
    return hook_x - (abs(dx) + BODY_SIZE / 2 + STAND_ROOM), float(tether.hookY) + reach + BODY_SIZE / 2 + STAND_CLEAR


def piece_size(pieces: Pieces) -> tuple[float, float]:
    """One domino's or brick's (width, height) in world units."""
    return DOMINO if pieces.kind == "dominoes" else BRICK


def pieces_span(pieces: Pieces) -> tuple[float, float]:
    """How long a row of dominoes or a wall of bricks is along its surface, and how high it stands, in world units."""
    width, height = piece_size(pieces)
    if pieces.kind == "dominoes":
        return (int(pieces.count) - 1) * DOMINO_STEP + width, height
    return int(pieces.count) * width, int(pieces.rows) * height


def is_heavy(pulley: Pulley) -> bool:
    """A pulley with mass: the rope turns it, so its two sides pull differently while it turns."""
    return float(pulley.mass) > 0


def friction_pair(item: Surface | Body) -> tuple[float, float]:
    """(μs, μk) of a surface, or of a stacked block on its base (unset reads as frictionless)."""
    return float(item.muS or 0), float(item.muK or 0)


def validate_scene(scene: Scene) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    if len(scene.bodies) > MAX_BODIES:
        issues.append(_issue("too_many_bodies"))
    if len(scene.ropes) > MAX_ROPES:
        issues.append(_issue("too_many_ropes"))
    if len(scene.pulleys) > MAX_PULLEYS:
        issues.append(_issue("too_many_pulleys"))
    if len(scene.springs) > 1:
        issues.append(_issue("too_many_springs"))

    surfaces = {surface.id: surface for surface in scene.surfaces}
    bodies = {body.id: body for body in scene.bodies}
    pulleys = {pulley.id: pulley for pulley in scene.pulleys}

    for pulley in scene.pulleys:
        if pulley.mass < 0:
            issues.append(_issue("pulley_mass", pulley.id))

    for surface in scene.surfaces:
        if not -75 <= surface.angleDeg <= 75 and not is_wall(surface):
            issues.append(_issue("angle_range", surface.id))
        if not 0 <= surface.muK <= surface.muS <= 1.5:
            issues.append(_issue("friction_order", surface.id))
        if is_seesaw(surface):
            tilt = seesaw_tilt(surface) if 0.05 <= float(surface.pivot) <= 0.95 else None
            if tilt is None or not tilt[0] - 1e-6 <= float(surface.angleDeg) <= tilt[1] + 1e-6:
                issues.append(_issue("seesaw_tilt", surface.id))
            if float(surface.mass) < 0:
                issues.append(_issue("seesaw_mass", surface.id))

    for body in scene.bodies:
        if body.mass <= 0:
            issues.append(_issue("mass_positive", body.id))
        if body.volume is not None and not VOLUME_RANGE[0] <= float(body.volume) <= VOLUME_RANGE[1]:
            issues.append(_issue("volume_range", body.id))
        if (float(body.vx) ** 2 + float(body.vy) ** 2) ** 0.5 > TOP_SPEED:
            issues.append(_issue("speed_range", body.id))
        elif is_moving(body):
            # A spring along its surface may hold a body that already moves (a car pulling it); a rope or a hook spring may not.
            hung = any(spring.bodyId == body.id and spring.end == "hook" for spring in scene.springs)
            tied = any(body.id in (rope.fromBodyId, rope.toBodyId) for rope in scene.ropes) or any(item.bodyId == body.id for item in scene.tethers) or hung
            if tied or body.onBodyId is not None or any(other.onBodyId == body.id for other in scene.bodies):
                issues.append(_issue("speed_tied", body.id))
        if is_car(body) and (body.onBodyId is not None or any(other.onBodyId == body.id for other in scene.bodies)):
            issues.append(_issue("car_alone", body.id))
        support = surfaces.get(body.surfaceId) if body.surfaceId is not None else None
        if support is not None and is_seesaw(support):
            held = any(body.id in (rope.fromBodyId, rope.toBodyId) for rope in scene.ropes) or any(item.bodyId == body.id for item in (*scene.springs, *scene.tethers))
            if held or any(other.onBodyId == body.id for other in scene.bodies):
                issues.append(_issue("seesaw_load", body.id))
        if body.surfaceId is not None and body.surfaceId not in surfaces:
            issues.append(_issue("unknown_surface", body.id))
        if body.onBodyId is not None:
            base = bodies.get(body.onBodyId)
            if base is None or base.id == body.id or body.surfaceId is not None:
                issues.append(_issue("stack_unknown", body.id))
            elif base.surfaceId is None or base.surfaceId not in surfaces or base.onBodyId is not None:
                issues.append(_issue("stack_base", body.id))
            elif is_round(body) or is_round(base):
                issues.append(_issue("stack_round", body.id))
            elif sum(1 for other in scene.bodies if other.onBodyId == base.id) > 1:
                issues.append(_issue("stack_one", body.id))
            mu_s, mu_k = friction_pair(body)
            if not 0 <= mu_k <= mu_s <= 1.5:
                issues.append(_issue("friction_order", body.id))

    for index, first in enumerate(scene.bodies):
        for second in scene.bodies[index + 1:]:
            surface = surfaces.get(first.surfaceId) if first.surfaceId is not None else None
            if surface is None or second.surfaceId != first.surfaceId:
                continue
            if abs(float(first.s) - float(second.s)) * float(surface.length) < BODY_SIZE - CONTACT_TOLERANCE:
                issues.append(_issue("blocks_overlap", second.id))

    ropes_on: dict[str, int] = {}
    ropes_over: dict[str, int] = {}
    for rope in scene.ropes:
        ends = [bodies.get(rope.fromBodyId), bodies.get(rope.toBodyId)]
        pulley = pulleys.get(rope.pulleyId) if rope.pulleyId is not None else None
        if None in ends or (rope.pulleyId is not None and pulley is None):
            issues.append(_issue("rope_unknown_ref", rope.id))
            continue
        if rope.fromBodyId == rope.toBodyId:
            issues.append(_issue("rope_same_body", rope.id))
            continue
        for body in ends:
            ropes_on[body.id] = ropes_on.get(body.id, 0) + 1
            if body.onBodyId is not None:
                issues.append(_issue("stack_rope", body.id))
        if pulley is None:
            if ends[0].surfaceId is None or ends[0].surfaceId != ends[1].surfaceId:
                issues.append(_issue("rope_needs_pulley", rope.id))
            continue
        ropes_over[pulley.id] = ropes_over.get(pulley.id, 0) + 1
        if ends[0].surfaceId is not None and ends[0].surfaceId == ends[1].surfaceId:
            issues.append(_issue("rope_same_surface", rope.id))

    tied: set[str] = set()
    for tether in scene.tethers:
        body = bodies.get(tether.bodyId)
        airborne = body is not None and body.surfaceId is None and body.onBodyId is None
        if body is None or (tether.end == "hook") != airborne or (tether.end != "hook" and body.surfaceId not in surfaces):
            issues.append(_issue("tether_unknown_ref", tether.id))
            continue
        if body.id in tied:
            issues.append(_issue("tether_one", tether.id))
            continue
        tied.add(body.id)
        ropes_on[body.id] = ropes_on.get(body.id, 0) + 1
        if tether.end == "hook" and tether.hookX is not None and tether.hookY is not None:
            # A pendulum: the rope runs from the hook to the near face of the block, which hangs along it.
            reach = ((float(body.x) - float(tether.hookX)) ** 2 + (float(body.y) - float(tether.hookY)) ** 2) ** 0.5
            swing = swing_of(scene, tether) or 0.0
            if float(tether.hookY) >= float(body.y) or reach - BODY_SIZE / 2 < 16:
                issues.append(_issue("tether_hook", tether.id))
            elif abs(swing) > WIDEST_SWING:
                issues.append(_issue("swing_range", tether.id))
        elif tether.end == "hook" and (tether.hookY is None or float(tether.hookY) >= float(body.y) - BODY_SIZE / 2):
            issues.append(_issue("tether_hook", tether.id))

    for body in scene.bodies:
        count = ropes_on.get(body.id, 0)
        airborne = body.surfaceId is None and body.onBodyId is None
        if airborne and count > 1:
            issues.append(_issue("hanging_two_ropes", body.id))
        elif count > 2:
            issues.append(_issue("body_two_ropes", body.id))
    for pulley_id, count in ropes_over.items():
        if count > 1:
            issues.append(_issue("pulley_one_rope", pulley_id))

    pushed: dict[str, int] = {}
    for force in scene.appliedForces:
        if force.bodyId not in bodies:
            issues.append(_issue("force_unknown_body", force.id))
            continue
        pushed[force.bodyId] = pushed.get(force.bodyId, 0) + 1
        if pushed[force.bodyId] == 2:
            issues.append(_issue("too_many_forces", force.id))

    for spring in scene.springs:
        body = bodies.get(spring.bodyId)
        if body is None:
            issues.append(_issue("spring_unknown_ref", spring.id))
        elif is_car(body) and spring.end == "hook":
            issues.append(_issue("car_alone", body.id))
        elif is_round(body):
            issues.append(_issue("spring_round", spring.id))
        elif spring.end == "hook":
            airborne = body.surfaceId is None and body.onBodyId is None
            if not airborne:
                issues.append(_issue("spring_unknown_ref", spring.id))
            elif spring.hookY is None or float(spring.hookY) >= float(body.y) - BODY_SIZE / 2:
                issues.append(_issue("spring_hook", spring.id))
            elif spring.k <= 0:
                issues.append(_issue("spring_k", spring.id))
        elif body.surfaceId is None or body.surfaceId not in surfaces:
            issues.append(_issue("spring_unknown_ref", spring.id))
        elif spring.k <= 0:
            issues.append(_issue("spring_k", spring.id))

    issues += _pieces_issues(scene, surfaces)
    return issues


def _pieces_issues(scene: Scene, surfaces: dict[str, Surface]) -> list[ValidationIssue]:
    """Rows of dominoes and walls of bricks: on a surface that holds them, sized within limits, and clear of the blocks on
    that surface and of each other."""
    issues: list[ValidationIssue] = []
    if len(scene.pieces) > MAX_PIECES:
        issues.append(_issue("too_many_pieces"))
    taken: dict[str, list[tuple[float, float]]] = {}
    for body in scene.bodies:
        surface = surfaces.get(body.surfaceId) if body.surfaceId is not None else None
        if surface is not None:
            centre = float(body.s) * float(surface.length)
            taken.setdefault(surface.id, []).append((centre - BODY_SIZE / 2, centre + BODY_SIZE / 2))
    for pieces in scene.pieces:
        surface = surfaces.get(pieces.surfaceId)
        if surface is None or is_wall(surface) or is_seesaw(surface):
            issues.append(_issue("pieces_unknown_ref", pieces.id))
            continue
        most, courses = PIECE_LIMITS[pieces.kind]
        if not 1 <= int(pieces.count) <= most or not 1 <= int(pieces.rows) <= courses:
            issues.append(_issue("pieces_count", pieces.id))
            continue
        if float(pieces.mass) <= 0:
            issues.append(_issue("pieces_mass", pieces.id))
        if abs(float(surface.angleDeg)) > PIECE_SLOPE:
            issues.append(_issue("pieces_slope", pieces.id))
        span = pieces_span(pieces)[0]
        centre, length = float(pieces.s) * float(surface.length), float(surface.length)
        low, high = centre - span / 2, centre + span / 2
        clear = all(high <= start + CONTACT_TOLERANCE or low >= end - CONTACT_TOLERANCE for start, end in taken.get(surface.id, []))
        if low < -CONTACT_TOLERANCE or high > length + CONTACT_TOLERANCE or not clear:
            issues.append(_issue("pieces_fit", pieces.id))
        taken.setdefault(surface.id, []).append((low, high))
    return issues
