"""The general solver: blocks on surfaces, stacked on other blocks or in the air, linked by ropes or by touching.

Every block moves along one line, its track: along its surface, along the surface under the block it sits on, or
straight up and down in the air. A rope keeps two blocks moving together (toward its pulley, or toward each other) as
long as it is taut; two blocks that touch on one surface move together as long as they press on each other; friction
between a block and what it rests on either holds (static, up to μs·N) or slips (kinetic, μk·N against the slip).

A ball, cylinder or ring on a surface rolls: friction at its contact point turns it (I·α = r·f, with I = k·m·r²) as
well as pushing it along. While it rolls without slipping its contact point stays put (a + r·α = 0), which takes
f = -k·m·a; that is its "holding" friction, kept within μs·N like a block's. When friction cannot give that much, the
contact point slips the way the centre's and the spin's accelerations add up to, and kinetic friction acts against it.

A pulley with mass is a uniform disc that the rope turns without slipping. Its rim is one more thing that moves, with
an inertia k·M (k = 1/2), and each side of the rope is a rope of its own from a block to the rim: the rim's speed is the
rope's, and the two sides' tensions differ by k·M times the rim's acceleration. Each side can go slack on its own.

A rope tied to a post (at an end of the block's surface, or a hook above a hanging block) is a rope whose far end never
moves: while it is taut its block cannot move away from the post, and it goes slack when the block moves toward it. It
is tied snug, not stretched, so it pulls only when friction alone cannot hold its block, and then only what friction
cannot hold.

Which of these happens is decided by cases, as an expert would: every combination of taut or slack ropes, touching or
parting blocks, and holding or slipping friction is solved as a linear system, and the first combination whose answer
is consistent (taut ropes pull, touching blocks push, held friction stays within μs·N, slipping blocks slip the way
their friction assumes) wins, preferring friction that holds and links that stay. All bodies start at rest, so the
accelerations found at release stay the same for the whole run (only a spring changes its force as it stretches).

In a fluid (see `app.fluids`) every body is buoyed up, so it presses and pulls with its weight less the fluid's push,
m g - B, while its inertia stays m. Drag grows with speed from nothing at rest, so at release it acts only on a body
that already moves (a car, say), against its velocity; the accelerations found are then those of the instant of release.
"""

from dataclasses import dataclass, field
from itertools import product
from math import atan2, copysign, cos, degrees, hypot, radians, sin

from app.fluids import buoyancy, drag, drag_terms, fluid_name, in_fluid, terminal_speed
from app.schemas import (
    BODY_SIZE, CONTACT_TOLERANCE, PULLEY_ROLL, ROLL_FACTOR, Analysis, Body, Force, Motion, Pulley, Scene, Spring, Surface, friction_pair, is_car, is_heavy, is_round,
    is_wall,
)

UNITS_PER_METRE = 40
EPSILON = 1e-9
# The far end of a rope tied to a post: not a body, it never moves.
POST = "post:"


def _unsupported(reason: str) -> Analysis:
    return Analysis(supported=False, reason=reason)


def _round(value: float) -> float:
    return round(float(value), 4)


def _angle(value: float) -> float:
    rounded = _round(value % 360)
    return 0.0 if rounded >= 360 else rounded


def _axes(theta: float) -> tuple[tuple[float, float], tuple[float, float]]:
    """A track's unit vector and its support's normal (y up) for a surface at `theta` degrees. A wall's are exact, so
    that nothing but a push presses a block against it."""
    if abs(theta) == 90:
        up = 1.0 if theta > 0 else -1.0
        return (0.0, up), (-up, 0.0)
    rad = radians(theta)
    return (cos(rad), sin(rad)), (-sin(rad), cos(rad))


@dataclass
class Member:
    """A block and the line it moves along: `e` is the track's unit vector in a y-up frame, `n` its support's normal."""
    body: Body
    kind: str  # "surface", "stacked" or "air"
    e: tuple[float, float]
    n: tuple[float, float] | None
    theta: float
    surface: Surface | None = None
    base: Body | None = None
    normal: float = 0.0  # the push of its support on it (N), for blocks on a surface or on a block
    known: float = 0.0  # the sum along e of the forces fixed in advance (weight, push, spring)
    spring: Spring | None = None
    spring_force: float = 0.0  # along e
    roll: float | None = None  # k in I = k·m·r² for a round body on a surface, which friction turns as well as pushes
    lift: float = 0.0  # the fluid's push up on it (N), its buoyancy
    drag: tuple[float, float] | None = None  # the fluid's drag on it at release (N, x and y), for a body that already moves


@dataclass
class Link:
    """A rope (pulls, tension ≥ 0) or two touching blocks (push, ≥ 0). `sa`/`sb`: ±1, the way along each block's track
    toward its pulley or toward the other block. One side of a rope over a pulley with mass joins its block (`a`) to the
    pulley's rim (`b`), whose way is the rope's from the rope's first block to its second; `rope` is then the rope's id.
    A rope tied to a post joins its block to the post (`b` is POST + the rope's id, with `sb` 0), which never moves."""
    kind: str
    id: str
    a: str
    b: str
    sa: int
    sb: int
    rope: str | None = None

    @property
    def agent(self) -> str:
        return self.rope or self.id


@dataclass
class Rim:
    """The rim of a pulley with mass: it moves with the rope over it, and turning it takes k·M times its acceleration."""
    pulley: Pulley
    inertia: float


@dataclass
class Rub:
    """Friction between a block and its support (a surface, or the block under it)."""
    body: str
    support: str
    base: str | None
    mu_s: float
    mu_k: float
    normal: float

    @property
    def limit(self) -> float:
        return self.mu_s * self.normal


@dataclass
class Outcome:
    accelerations: dict[str, float]
    links: dict[str, float]  # active link id -> its force (≥ 0)
    frictions: dict[str, float]  # rub body id -> friction along that body's track
    states: dict[str, str]  # rub body id -> "static" or "kinetic"
    optional: set[str] = field(default_factory=set)  # ids (link ids, rub body ids) whose size the laws leave open


def _surface_point(surface: Surface, s: float) -> tuple[float, float]:
    theta = radians(float(surface.angleDeg))
    return float(surface.x) + float(surface.length) * s * cos(theta), float(surface.y) - float(surface.length) * s * sin(theta)


def _centre(scene: Scene, body: Body) -> tuple[float, float]:
    """The block's centre in screen units (y down), as the canvas places it."""
    surface = next((s for s in scene.surfaces if s.id == body.surfaceId), None)
    if surface is not None:
        theta = radians(float(surface.angleDeg))
        x, y = _surface_point(surface, float(body.s))
        return x - sin(theta) * BODY_SIZE / 2, y - cos(theta) * BODY_SIZE / 2
    base = next((b for b in scene.bodies if b.id == body.onBodyId), None)
    if base is not None:
        bx, by = _centre(scene, base)
        surface = next((s for s in scene.surfaces if s.id == base.surfaceId), None)
        theta = radians(float(surface.angleDeg)) if surface is not None else 0.0
        return bx - sin(theta) * BODY_SIZE, by - cos(theta) * BODY_SIZE
    return float(body.x), float(body.y)


def hook_stretch(scene: Scene, spring: Spring) -> float | None:
    """A hook spring's stretch in metres (negative when squeezed): from the hook down to the top of its block."""
    body = next((b for b in scene.bodies if b.id == spring.bodyId), None)
    if body is None or spring.hookY is None:
        return None
    length = (float(body.y) - BODY_SIZE / 2 - float(spring.hookY)) / UNITS_PER_METRE
    return length - float(spring.rest)


def surface_stretch(scene: Scene, spring: Spring) -> float | None:
    """A post spring's stretch in metres, by the same rule as the canvas (block face to post)."""
    body = next((b for b in scene.bodies if b.id == spring.bodyId), None)
    surface = next((s for s in scene.surfaces if body is not None and s.id == body.surfaceId), None)
    if body is None or surface is None:
        return None
    length = (abs(float(body.s) - spring.end) * float(surface.length) - BODY_SIZE / 2) / UNITS_PER_METRE
    return length - float(spring.rest)


def _echelon(matrix: list[list[float]], tol: float) -> tuple[list[list[float]], list[int]]:
    """Reduced row echelon form and its pivot columns (Gauss-Jordan with partial pivoting)."""
    rows = [row[:] for row in matrix]
    pivots: list[int] = []
    r = 0
    columns = len(rows[0]) if rows else 0
    for c in range(columns):
        best = max(range(r, len(rows)), key=lambda i: abs(rows[i][c]), default=None)
        if best is None or abs(rows[best][c]) <= tol:
            continue
        rows[r], rows[best] = rows[best], rows[r]
        lead = rows[r][c]
        rows[r] = [value / lead for value in rows[r]]
        for i in range(len(rows)):
            if i != r and rows[i][c] != 0.0:
                factor = rows[i][c]
                rows[i] = [a - factor * b for a, b in zip(rows[i], rows[r])]
        pivots.append(c)
        r += 1
        if r == len(rows):
            break
    return rows, pivots


def _linear_solve(matrix: list[list[float]], vector: list[float], weights: list[float]) -> tuple[list[float], set[int]] | None:
    """A solution of matrix·x = vector, and the unknowns it leaves open (None when there is no solution).

    When the system has many solutions, the one with the least weighted size Σ w·x² is returned: the solution of
    the normal equations (A W⁻¹ Aᵀ) λ = b over independent rows, x = W⁻¹ Aᵀ λ.
    """
    columns = len(weights)
    size = max([1.0] + [abs(value) for row in matrix for value in row])
    tol = 1e-12 * size
    augmented = [row + [b] for row, b in zip(matrix, vector)]
    reduced, pivots = _echelon(augmented, tol)
    if columns in pivots:
        return None  # inconsistent
    if len(pivots) == columns:
        solution = [0.0] * columns
        for row, c in zip(reduced, pivots):
            solution[c] = row[-1]
        return solution, set()
    free = [c for c in range(columns) if c not in pivots]
    # The null space: one vector per free column; an unknown is open when any of them moves it.
    open_unknowns = set(free)
    for row, c in zip(reduced, pivots):
        if any(abs(row[f]) > 1e-9 for f in free):
            open_unknowns.add(c)
    basis = [matrix[i] for i in _independent_rows(matrix, tol)]
    targets = [vector[i] for i in _independent_rows(matrix, tol)]
    inverse = [1.0 / w for w in weights]
    gram = [[sum(a * wi * b for a, wi, b in zip(first, inverse, second)) for second in basis] for first in basis]
    reduced_gram, gram_pivots = _echelon([row + [t] for row, t in zip(gram, targets)], tol * 1e-3)
    if len(gram_pivots) < len(basis):
        return None
    multipliers = [0.0] * len(basis)
    for row, c in zip(reduced_gram, gram_pivots):
        multipliers[c] = row[-1]
    solution = [inverse[j] * sum(basis[i][j] * multipliers[i] for i in range(len(basis))) for j in range(columns)]
    return solution, open_unknowns


def _independent_rows(matrix: list[list[float]], tol: float) -> list[int]:
    """Indices of a maximal set of linearly independent rows, in order."""
    chosen: list[int] = []
    kept: list[list[float]] = []
    for index, row in enumerate(matrix):
        trial = kept + [row]
        _, pivots = _echelon(trial, tol)
        if len(pivots) == len(trial):
            chosen.append(index)
            kept.append(row)
    return chosen


class System:
    def __init__(self, scene: Scene):
        self.scene = scene
        self.g = float(scene.g)
        self.members: dict[str, Member] = {}
        self.rims: dict[str, Rim] = {}
        self.links: list[Link] = []
        self.rubs: list[Rub] = []
        self.failure: str | None = None
        self._build()

    # -- the model --------------------------------------------------------------------------------------------------
    def _build(self) -> None:
        scene, g = self.scene, self.g
        surfaces = {s.id: s for s in scene.surfaces}
        bodies = {b.id: b for b in scene.bodies}
        pushes = {force.bodyId: force for force in scene.appliedForces}

        for body in scene.bodies:
            if body.surfaceId is not None:
                surface = surfaces[body.surfaceId]
                theta = float(surface.angleDeg)
                member = Member(body, "surface", *_axes(theta), theta, surface=surface, roll=ROLL_FACTOR[body.shape] if is_round(body) else None)
            elif body.onBodyId is not None:
                base = bodies[body.onBodyId]
                surface = surfaces[base.surfaceId]
                theta = float(surface.angleDeg)
                member = Member(body, "stacked", *_axes(theta), theta, surface=surface, base=base)
            else:
                member = Member(body, "air", (0.0, 1.0), None, 90.0)
            mass = float(body.mass)
            # In a fluid it is buoyed up, so its weight pulls with m g - B; drag acts on it only if it already moves.
            member.lift = buoyancy(scene, body)
            member.known = -(mass * g - member.lift) * member.e[1]
            speed = hypot(float(body.vx), float(body.vy))
            if speed > 1e-9 and in_fluid(scene):
                resist = drag(scene, body, speed)
                member.drag = (-resist * float(body.vx) / speed, -resist * float(body.vy) / speed)
                member.known += member.drag[0] * member.e[0] + member.drag[1] * member.e[1]
            force = pushes.get(body.id)
            if force is not None:
                fx, fy = float(force.magnitude) * cos(radians(float(force.angleDeg))), float(force.magnitude) * sin(radians(float(force.angleDeg)))
                if member.kind == "air" and abs(fx) > 1e-6 * max(1.0, float(force.magnitude)):
                    self.failure = "On a block in the air, aim the push straight up or down."
                    return
                member.known += fx * member.e[0] + fy * member.e[1]
            self.members[body.id] = member

        # Normal forces: nothing moves across a track, so each is fixed by the forces across it (the top block first).
        for member in sorted(self.members.values(), key=lambda m: m.kind != "stacked"):
            if member.n is None:
                continue
            body, force = member.body, pushes.get(member.body.id)
            across = -(float(body.mass) * g - member.lift) * member.n[1]
            if member.drag is not None:
                across += member.drag[0] * member.n[0] + member.drag[1] * member.n[1]
            if force is not None:
                across += float(force.magnitude) * (cos(radians(float(force.angleDeg))) * member.n[0] + sin(radians(float(force.angleDeg))) * member.n[1])
            loaded = next((m for m in self.members.values() if m.base is not None and m.base.id == body.id), None)
            normal = -across + (loaded.normal if loaded is not None else 0.0)
            wall = is_wall(member.surface)
            if wall and abs(normal) <= EPSILON:
                normal = 0.0  # nothing presses the block against the wall, so it slides down it with no friction
            elif normal <= EPSILON and force is None and member.lift > 0:
                self.failure = (f"The {body.shape} is lighter than {fluid_name(scene)} it takes the room of, so it floats up off "
                                f"what it rests on: give it more mass or less volume.")
                return
            elif normal <= EPSILON:
                if wall:
                    self.failure = ("The push pulls the top block off the block under it, so aim it at the wall." if member.kind == "stacked"
                                    else "The push pulls the block off the wall, so aim it at the wall.")
                else:
                    self.failure = ("The push lifts the top block off the block under it, so make it smaller or aim it lower." if member.kind == "stacked"
                                    else "The push lifts the block off the surface, so make it smaller or aim it lower.")
                return
            member.normal = normal

        for member in self.members.values():
            if member.kind == "surface" and not is_car(member.body):
                # A car's wheels turn freely, so its surface never rubs it along.
                mu_s, mu_k = friction_pair(member.surface)
                if mu_s > 0:
                    self.rubs.append(Rub(member.body.id, member.surface.id, None, mu_s, mu_k, member.normal))
            elif member.kind == "stacked":
                mu_s, mu_k = friction_pair(member.body)
                if mu_s > 0:
                    self.rubs.append(Rub(member.body.id, member.base.id, member.base.id, mu_s, mu_k, member.normal))

        for rope in scene.ropes:
            a, b = self.members[rope.fromBodyId], self.members[rope.toBodyId]
            if rope.pulleyId is None:
                ax, ay = _centre(scene, a.body)
                bx, by = _centre(scene, b.body)
                toward = 1 if (bx - ax) * a.e[0] - (by - ay) * a.e[1] > 0 else -1
                self.links.append(Link("rope", rope.id, a.body.id, b.body.id, toward, -toward))
            else:
                pulley = next(p for p in scene.pulleys if p.id == rope.pulleyId)
                if is_heavy(pulley):
                    # Each side joins its block to the rim, which moves the way the rope runs from the first block to the second.
                    rim = f"rim:{pulley.id}"
                    self.rims[rim] = Rim(pulley, PULLEY_ROLL * float(pulley.mass))
                    self.links.append(Link("rope", rope.id, a.body.id, rim, self._toward(a, pulley), -1, rope=rope.id))
                    self.links.append(Link("rope", f"{rope.id}:far", b.body.id, rim, self._toward(b, pulley), 1, rope=rope.id))
                else:
                    self.links.append(Link("rope", rope.id, a.body.id, b.body.id, self._toward(a, pulley), self._toward(b, pulley)))

        for tether in scene.tethers:
            member = self.members.get(tether.bodyId)
            if member is not None:
                # Toward the post: up to a hook, and along the track (which runs from the surface's start to its end) to end 1.
                self.links.append(Link("rope", tether.id, member.body.id, POST + tether.id, 1 if tether.end in ("hook", 1) else -1, 0))

        on_surface = [m for m in self.members.values() if m.kind == "surface"]
        for index, first in enumerate(on_surface):
            for second in on_surface[index + 1:]:
                if first.surface.id != second.surface.id:
                    continue
                gap = abs(float(first.body.s) - float(second.body.s)) * float(first.surface.length)
                if abs(gap - BODY_SIZE) <= CONTACT_TOLERANCE:
                    toward = 1 if float(second.body.s) > float(first.body.s) else -1
                    self.links.append(Link("contact", f"contact:{first.body.id}:{second.body.id}", first.body.id, second.body.id, toward, -toward))

        for spring in scene.springs:
            member = self.members.get(spring.bodyId)
            if member is None:
                continue
            if spring.end == "hook":
                stretch = hook_stretch(scene, spring) or 0.0
                force = float(spring.k) * stretch  # up when stretched
            else:
                stretch = surface_stretch(scene, spring) or 0.0
                post = 1 if spring.end == 1 else -1  # the way to the post along the surface's rising direction
                force = float(spring.k) * stretch * post
            member.spring, member.spring_force = spring, force
            member.known += force

    def _toward(self, member: Member, pulley) -> int:
        """+1 when the pulley lies ahead along the block's track (up for a block in the air), else -1."""
        if member.kind == "air":
            return 1
        x, y = _centre(self.scene, member.body)
        dx, dy = float(pulley.x) - x, -(float(pulley.y) - y)
        return 1 if dx * member.e[0] + dy * member.e[1] > 0 else -1

    # -- solving by cases -------------------------------------------------------------------------------------------
    def _solve_case(self, taut: tuple[bool, ...], slips: tuple[int, ...]) -> tuple[Outcome, float] | None:
        """One combination: active links (taut ropes, touching blocks) and each rub's state (0 holds, ±1 slips that way)."""
        ids = list(self.members) + list(self.rims)
        index = {body_id: i for i, body_id in enumerate(ids)}
        active = [link for link, on in zip(self.links, taut) if on]
        holding = [rub for rub, slip in zip(self.rubs, slips) if slip == 0]
        n, columns = len(ids), len(ids) + len(active) + len(holding)
        rows: list[list[float]] = []
        rhs: list[float] = []
        known = {body_id: self.members[body_id].known for body_id in self.members} | {rim: 0.0 for rim in self.rims}
        for rub, slip in zip(self.rubs, slips):
            if slip:
                friction = -slip * rub.mu_k * rub.normal
                known[rub.body] += friction
                if rub.base is not None:
                    known[rub.base] -= friction
        for body_id in ids:
            row = [0.0] * columns
            row[index[body_id]] = self.rims[body_id].inertia if body_id in self.rims else float(self.members[body_id].body.mass)
            for j, link in enumerate(active):
                if link.a == body_id:
                    row[n + j] -= link.sa if link.kind == "rope" else -link.sa
                if link.b == body_id:
                    row[n + j] -= link.sb if link.kind == "rope" else -link.sb
            for j, rub in enumerate(holding):
                if rub.body == body_id:
                    row[n + len(active) + j] -= 1.0
                if rub.base == body_id:
                    row[n + len(active) + j] += 1.0
            rows.append(row)
            rhs.append(known[body_id])
        for link in active:
            row = [0.0] * columns
            row[index[link.a]] += link.sa
            if link.b in index:  # a post never moves
                row[index[link.b]] += link.sb
            rows.append(row)
            rhs.append(0.0)
        for j, rub in enumerate(holding):
            row = [0.0] * columns
            member = self.members[rub.body]
            if member.roll is not None:
                # Rolling without slipping: friction alone turns the body, and its contact point stays put, so k·m·a + f = 0.
                row[index[rub.body]] = member.roll * float(member.body.mass)
                row[n + len(active) + j] = 1.0
            else:
                row[index[rub.body]] = 1.0
                if rub.base is not None:
                    row[index[rub.base]] = -1.0
            rows.append(row)
            rhs.append(0.0)

        size = max([1.0] + [abs(value) for value in rhs])
        # Held friction shares a load in proportion to what each contact can hold; everything else is nearly free.
        weights = [1e-6] * (n + len(active)) + [1.0 / max(EPSILON, rub.limit) for rub in holding]
        solved = _linear_solve(rows, rhs, weights)
        if solved is None:
            return None
        solution, open_unknowns = solved
        if max([0.0] + [abs(sum(a * x for a, x in zip(row, solution)) - b) for row, b in zip(rows, rhs)]) > 1e-7 * size:
            return None
        if any(j < n for j in open_unknowns):
            return None  # the accelerations themselves are open: never the case for a well-posed scene
        optional: set[str] = {link.id for j, link in enumerate(active) if n + j in open_unknowns}
        optional |= {rub.body for j, rub in enumerate(holding) if n + len(active) + j in open_unknowns}
        solution = self._friction_first(rows, rhs, weights, solution, open_unknowns, active, holding, size)

        accelerations = {body_id: float(solution[index[body_id]]) for body_id in ids}
        tol_a = 1e-9 * max(1.0, self.g)
        tol_f = 1e-7 * size
        for j, link in enumerate(active):
            if solution[n + j] < -tol_f:
                return None
        for link, on in zip(self.links, taut):
            if on:
                continue
            closing = link.sa * accelerations[link.a] + link.sb * accelerations.get(link.b, 0.0)
            # A slack rope's blocks must not pull it longer; parted blocks must not run into each other.
            if link.kind == "rope" and closing < -tol_a:
                return None
            if link.kind == "contact" and closing > tol_a:
                return None
        frictions: dict[str, float] = {}
        states: dict[str, str] = {}
        for j, rub in enumerate(holding):
            value = float(solution[n + len(active) + j])
            if abs(value) > rub.limit + tol_f:
                return None
            frictions[rub.body], states[rub.body] = value, "static"
        for rub, slip in zip(self.rubs, slips):
            if not slip:
                continue
            friction = -slip * rub.mu_k * rub.normal
            relative = accelerations[rub.body] - (accelerations[rub.base] if rub.base is not None else 0.0)
            member = self.members[rub.body]
            if member.roll is not None:
                relative += friction / (member.roll * float(member.body.mass))  # the contact point: the centre's plus the spin's
            if slip * relative <= tol_a:
                return None
            frictions[rub.body], states[rub.body] = friction, "kinetic"
        links = {link.id: max(0.0, float(solution[n + j])) for j, link in enumerate(active)}
        rank = sum(1 for slip in slips if slip == 0) * 1000 + sum(taut)
        return Outcome(accelerations, links, frictions, states, optional), rank

    def _friction_first(self, rows: list[list[float]], rhs: list[float], weights: list[float], solution: list[float],
                        open_unknowns: set[int], active: list[Link], holding: list[Rub], size: float) -> list[float]:
        """Where friction and a rope tied to a post share a load the laws leave open, friction takes all it can (up to
        μs·N) and the rope only the rest. Falls back to the even share when that cannot be found."""
        n = len(self.members) + len(self.rims)
        first = n + len(active)
        tethers = [n + j for j, link in enumerate(active) if link.b.startswith(POST) and n + j in open_unknowns]
        rubs = {first + j: rub for j, rub in enumerate(holding) if first + j in open_unknowns}
        if not tethers or not rubs:
            return solution
        tol = 1e-7 * size

        def pinned(values: dict[int, float]) -> list[float] | None:
            extra = [[1.0 if c == column else 0.0 for c in range(len(weights))] for column in values]
            matrix, vector = rows + extra, rhs + list(values.values())
            solved = _linear_solve(matrix, vector, weights)
            if solved is None or max(abs(sum(a * x for a, x in zip(row, solved[0])) - b) for row, b in zip(matrix, vector)) > tol:
                return None
            return solved[0]

        def fits(x: list[float]) -> bool:
            return all(x[n + j] >= -tol for j in range(len(active))) and all(abs(x[first + j]) <= rub.limit + tol for j, rub in enumerate(holding))

        # Friction alone first; where that asks a friction for more than it can give, it gives its most and the rope the rest.
        alone = pinned({column: 0.0 for column in tethers})
        if alone is None:
            return solution
        if fits(alone):
            return alone
        over = {column: copysign(rub.limit, alone[column]) for column, rub in rubs.items() if abs(alone[column]) > rub.limit + tol}
        shared = pinned(over) if over else None
        return shared if shared is not None and fits(shared) else solution

    def solve(self) -> Outcome | None:
        """The most-holding, most-linked consistent case: cases are tried in that order, so the first one found wins. A
        rope tied to a post is the exception: it stays slack while friction alone holds its block, as a snug rope does."""
        cases = [(taut, slips) for taut in product((True, False), repeat=len(self.links)) for slips in product((0, 1, -1), repeat=len(self.rubs))]
        tied = [link.b.startswith(POST) for link in self.links]
        cases.sort(key=lambda case: -(sum(1 for slip in case[1] if slip == 0) * 1000 + sum(on != post for on, post in zip(case[0], tied))))
        for taut, slips in cases:
            found = self._solve_case(taut, slips)
            if found is not None:
                return found[0]
        return None


# -- the answer -------------------------------------------------------------------------------------------------------
def _label(scene: Scene, body_id: str) -> str:
    return next((b.label for b in scene.bodies if b.id == body_id), body_id)


def _groups(system: System, outcome: Outcome) -> list[list[str]]:
    """Blocks that move as one: joined by taut ropes (over a pulley with mass, through its rim), by blocks pressing on
    each other, or by friction that holds."""
    parent = {body_id: body_id for body_id in [*system.members, *system.rims]}

    def find(item: str) -> str:
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    for link in system.links:
        if link.id in outcome.links and link.b in parent:
            parent[find(link.a)] = find(link.b)
    for rub in system.rubs:
        if rub.base is not None and outcome.states.get(rub.body) == "static":
            parent[find(rub.body)] = find(rub.base)
    groups: dict[str, list[str]] = {}
    for body_id in system.members:
        groups.setdefault(find(body_id), []).append(body_id)
    return sorted(groups.values(), key=lambda group: min(_label(system.scene, body_id) for body_id in group))


def _gear(system: System, outcome: Outcome, group: list[str]) -> dict[str, int]:
    """How each block of a linked group moves when the first one moves +1 along its track: ±1 per block. A rope over a
    pulley with mass passes the motion on through the pulley's rim."""
    gears = {group[0]: 1}
    changed = True
    while changed:
        changed = False
        for link in system.links:
            if link.id not in outcome.links:
                continue
            for here, there, s_here, s_there in ((link.a, link.b, link.sa, link.sb), (link.b, link.a, link.sb, link.sa)):
                if here in gears and (there in group or there in system.rims) and there not in gears:
                    gears[there] = -gears[here] * s_here * s_there
                    changed = True
        for rub in system.rubs:
            if rub.base is not None and outcome.states.get(rub.body) == "static":
                for here, there in ((rub.body, rub.base), (rub.base, rub.body)):
                    if here in gears and there in group and there not in gears:
                        gears[there] = gears[here]
                        changed = True
    return {body_id: gear for body_id, gear in gears.items() if body_id in system.members}


def _way(member: Member, sign: float) -> str:
    """Plain words for moving `sign` along a block's track."""
    if member.kind == "air":
        return "up" if sign > 0 else "down"
    if abs(member.theta) < 1e-9:
        return "to the right" if sign > 0 else "to the left"
    rising = member.e[1] * sign > 0
    if abs(member.theta) == 90:
        return "up the wall" if rising else "down the wall"
    return "up the slope" if rising else "down the slope"


def solve_system(scene: Scene) -> Analysis:
    if scene.springs and (len(scene.bodies) > 1 or scene.ropes or scene.tethers):
        return _unsupported("A spring works with one block on its own, so remove the other blocks and ropes.")
    if not scene.bodies:
        return _unsupported("Add a block, then press play.")
    system = System(scene)
    if system.failure:
        return _unsupported(system.failure)
    outcome = system.solve()
    if outcome is None:
        return _unsupported("The solver cannot settle this setup, so change a value or try a preset.")
    return _answer(system, outcome)


def _answer(system: System, outcome: Outcome) -> Analysis:
    scene, g = system.scene, system.g
    forces: list[Force] = []
    moving = {body_id: a for body_id, a in outcome.accelerations.items() if body_id in system.members and abs(a) > 1e-9 * max(1.0, g)}

    def add(body_id: str, kind: str, magnitude: float, angle: float, agent: str, regime: str | None = None, optional: bool = False) -> None:
        if magnitude <= 1e-9:
            return
        forces.append(Force(bodyId=body_id, type=kind, magnitude=_round(magnitude), angleDeg=_angle(angle), exertedBy=agent, regime=regime, optional=optional))

    def along(member: Member, value: float) -> float:
        """The angle of a force `value` along the member's track (its sign picks the way)."""
        base = degrees(atan2(member.e[1], member.e[0]))
        return base if value >= 0 else base + 180

    pushes = {force.bodyId: force for force in scene.appliedForces}
    stacked_on = {m.base.id: m for m in system.members.values() if m.base is not None}
    for body_id, member in system.members.items():
        body = member.body
        add(body_id, "gravity", float(body.mass) * g, 270, "earth")
        add(body_id, "buoyancy", member.lift, 90, "fluid")
        if member.drag is not None:
            add(body_id, "drag", hypot(*member.drag), degrees(atan2(member.drag[1], member.drag[0])), "fluid")
        if member.kind == "surface":
            add(body_id, "normal", member.normal, member.theta + 90, member.surface.id)
        elif member.kind == "stacked":
            add(body_id, "normal", member.normal, member.theta + 90, member.base.id)
        top = stacked_on.get(body_id)
        if top is not None:
            # The block on top presses down on this one, and its friction pulls back on it.
            add(body_id, "normal", top.normal, top.theta + 270, top.body.id)
            friction = outcome.frictions.get(top.body.id, 0.0)
            add(body_id, "friction", abs(friction), along(member, -friction), top.body.id, outcome.states.get(top.body.id), top.body.id in outcome.optional)
        if body_id in outcome.frictions:
            rub = next(r for r in system.rubs if r.body == body_id)
            friction = outcome.frictions[body_id]
            add(body_id, "friction", abs(friction), along(member, friction), rub.support, outcome.states[body_id], body_id in outcome.optional)
        for link in system.links:
            if link.id not in outcome.links:
                continue
            for end, sign in ((link.a, link.sa), (link.b, link.sb)):
                if end != body_id:
                    continue
                value = outcome.links[link.id]
                if link.kind == "rope":
                    add(body_id, "tension", value, along(member, sign), link.agent, optional=link.id in outcome.optional)
                else:
                    other = link.b if end == link.a else link.a
                    add(body_id, "normal", value, along(member, -sign), other, optional=link.id in outcome.optional)
        if body_id in pushes:
            add(body_id, "applied", float(pushes[body_id].magnitude), float(pushes[body_id].angleDeg), "hand")
        if member.spring is not None:
            add(body_id, "spring", abs(member.spring_force), along(member, member.spring_force), member.spring.id)

    order = sorted(moving, key=lambda body_id: _label(scene, body_id))
    motion = [Motion(bodyId=body_id, directionDeg=_angle(along(system.members[body_id], moving[body_id])), acceleration=_round(abs(moving[body_id]))) for body_id in order]
    groups = _groups(system, outcome)
    drive, limit = 0.0, 0.0
    single = len(groups) == 1 and not any(m.kind == "stacked" for m in system.members.values())
    if single:
        gears = _gear(system, outcome, groups[0])
        if len(gears) == len(groups[0]):
            drive = sum(gears[body_id] * system.members[body_id].known for body_id in groups[0])
            limit = sum(rub.limit for rub in system.rubs if rub.body in gears)
            if moving:
                lead = order[0]
                if gears[lead] * moving[lead] < 0:
                    drive = -drive
    tension = next((outcome.links[link.id] for link in system.links if link.kind == "rope" and link.id in outcome.links), None)
    if tension is None and (scene.ropes or scene.tethers):
        tension = 0.0
    acceleration = abs(moving[order[0]]) if order else 0.0
    return Analysis(
        supported=True,
        forces=forces,
        drive=_round(drive),
        maxStaticFriction=_round(limit),
        regime="moving" if moving else "static",
        acceleration=_round(acceleration),
        tension=None if tension is None else _round(tension),
        motion=motion,
        hint=_fluid_hint(system, _hint(system, outcome, groups, moving, drive, limit, single), moving),
    )


def _fluid_hint(system: System, hint: str, moving: dict[str, float]) -> str:
    """In a fluid, a sentence on what moves says that its acceleration is the one it starts with, which the drag wears down."""
    if not moving or not in_fluid(system.scene) or "drag" in hint or not hint.endswith("."):
        return hint
    return f"{hint[:-1]} at first, less as the drag of {fluid_name(system.scene)} grows with the speed."


def _hint(system: System, outcome: Outcome, groups: list[list[str]], moving: dict[str, float], drive: float, limit: float, single: bool) -> str:
    """The sentence a student reads: how a rope tied to a post holds its block still, else what moves and why (and what
    such a rope does when it does not pull: it stays slack, or goes slack as its block moves toward the post)."""
    members = system.members
    tethers = [link for link in system.links if link.b.startswith(POST)]
    pulling = [link for link in tethers if outcome.links.get(link.id, 0.0) > 1e-6]
    post = lambda link: "hook" if members[link.a].kind == "air" else "post"  # noqa: E731
    if pulling and not moving:
        link = pulling[0]
        member, tension = members[link.a], outcome.links[link.id]
        toward, away = _way(member, link.sa), _way(member, -link.sa)
        label = _label(system.scene, link.a)
        stacked = next((m for m in members.values() if m.kind == "stacked"), None)
        if stacked is not None:
            return f"The rope to the {post(link)} pulls {label} {toward} with {tension:.1f} N and friction holds the top block, so nothing moves."
        scene = system.scene
        noun = "push" if scene.appliedForces and all(m.kind != "air" and abs(m.theta) < 1e-9 for m in members.values()) else "pull"
        friction = sum(abs(value) for value in outcome.frictions.values())
        if len(members) == 1 and friction > 1e-6:
            return (f"Friction holds {friction:.1f} N of the {friction + tension:.1f} N {noun} {away}, and the rope to the {post(link)} "
                    f"takes the other {tension:.1f} N, so nothing moves.")
        if len(members) == 1:
            return (f"The rope to the {post(link)} pulls the {member.body.shape} {toward} with {tension:.1f} N, just enough to "
                    f"balance the {noun} {away}, so it stays put.")
        if friction > 1e-6:
            return f"Friction cannot hold everything on its own, so the rope to the {post(link)} pulls {label} {toward} with {tension:.1f} N, and nothing moves."
        return f"The rope to the {post(link)} pulls {label} {toward} with {tension:.1f} N and holds everything still."
    sentence = _moving_hint(system, outcome, groups, moving, drive, limit, single)
    slack = [link for link in tethers if link not in pulling]
    if slack and sentence.endswith("."):
        going = {f"the rope to the {post(link)} {'goes' if link.a in moving else 'stays'} slack" for link in slack}
        sentence = f"{sentence[:-1]}, and {' and '.join(sorted(going))}."
    return sentence


def _moving_hint(system: System, outcome: Outcome, groups: list[list[str]], moving: dict[str, float], drive: float, limit: float, single: bool) -> str:
    scene = system.scene
    members = system.members
    label = lambda body_id: _label(scene, body_id)  # noqa: E731
    stacked = next((m for m in members.values() if m.kind == "stacked"), None)
    contacts = [link for link in system.links if link.kind == "contact" and link.id in outcome.links and outcome.links[link.id] > 1e-6]

    if stacked is not None:
        top, base = stacked.body.id, stacked.base.id
        friction = abs(outcome.frictions.get(top, 0.0))
        cap = next((rub.limit for rub in system.rubs if rub.body == top), 0.0)
        if not moving:
            return "Friction holds both blocks, so nothing moves."
        if outcome.states.get(top) == "static" or top not in outcome.states and abs(moving.get(top, 0) - moving.get(base, 0)) < 1e-9:
            a = abs(moving.get(top, moving.get(base, 0.0)))
            return f"The top block needs {friction:.1f} N of friction to keep up and can get up to {cap:.1f} N, so both blocks move together at {a:.2f} m/s²."
        parts = [f"{label(body_id)} at {abs(moving.get(body_id, 0.0)):.2f} m/s²" if body_id in moving else f"{label(body_id)} stays put" for body_id in sorted(members, key=label)]
        if cap > 0:
            return f"Friction between the blocks can give the top block only {cap:.1f} N, so it slips: {', '.join(parts)}."
        return f"Nothing grips the top block, so it slips: {', '.join(parts)}."

    rough_round = [m for m in members.values() if m.roll is not None and any(rub.body == m.body.id for rub in system.rubs)]
    if len(members) == 1:
        member = next(iter(members.values()))
        thing = member.body.shape
        weight = float(member.body.mass) * system.g
        if member.kind == "surface" and is_wall(member.surface) and member.normal == 0 and member.spring is None and moving:
            a = moving[member.body.id]
            return f"Nothing presses the {thing} against the wall, so there is no friction and it moves {_way(member, a)} at {abs(a):.2f} m/s²."
        if member.roll is not None and member in rough_round:
            if not moving:
                return f"Nothing pulls the {thing} along the surface, so it stays put."
            a = moving[member.body.id]
            if outcome.states.get(member.body.id) == "static":
                friction = abs(outcome.frictions[member.body.id])
                return (f"Friction gives the {thing} the {friction:.1f} N it needs to roll without slipping, less than its {limit:.1f} N "
                        f"limit, so it rolls {_way(member, a)} at {abs(a):.2f} m/s².")
            need = member.roll * abs(member.known) / (1 + member.roll)
            return (f"The {thing} needs {need:.1f} N of friction to roll without slipping but can get only {limit:.1f} N, so it slips "
                    f"and moves {_way(member, a)} at {abs(a):.2f} m/s².")
        if member.roll is not None and moving:
            a = moving[member.body.id]
            return f"Nothing grips the {thing}, so it slides {_way(member, a)} at {abs(a):.2f} m/s² without turning."
        if member.kind == "air":
            if member.spring is not None:
                pull = member.spring_force
                if not moving:
                    return f"The spring's {abs(pull):.1f} N pull balances the {weight:.1f} N weight, so the {thing} hangs still."
                a = moving[member.body.id]
                if abs(pull) < 1e-9:
                    return f"The spring starts at its natural length, so the {thing} sets off {_way(member, a)} at {abs(a):.2f} m/s²."
                word = "pull" if pull > 0 else "push"
                return f"The spring's {abs(pull):.1f} N {word} and the {weight:.1f} N weight leave a net force, so the {thing} sets off {_way(member, a)} at {abs(a):.2f} m/s²."
            push = next((f for f in scene.appliedForces if f.bodyId == member.body.id), None)
            if not moving:
                if member.lift > 0 and push is None:
                    return f"{_capital(fluid_name(scene))} pushes the {thing} up with {member.lift:.1f} N, as much as its {weight:.1f} N weight, so it floats where it is."
                return f"The {weight:.1f} N weight is balanced, so the {thing} stays where it is."
            a = moving[member.body.id]
            if push is None and member.lift > 0:
                return _sinking(system, member, a)
            if push is None:
                return f"Only gravity acts, so the {thing} falls at {abs(a):.2f} m/s²."
            buoyed = f", the {weight:.1f} N weight and the {member.lift:.1f} N buoyancy" if member.lift > 0 else f" and the {weight:.1f} N weight"
            return f"The {float(push.magnitude):.1f} N push{buoyed} leave {abs(a) * float(member.body.mass):.1f} N, so the {thing} accelerates {_way(member, a)} at {abs(a):.2f} m/s²."

    # On level ground every pull along the track comes from a hand: call it a push, as students do.
    pushed_on_flat = bool(scene.appliedForces) and all(m.kind != "air" and abs(m.theta) < 1e-9 for m in members.values())
    noun = "push" if pushed_on_flat else "pull"

    def turning() -> str:
        """A pulley with mass that turns: what turning it takes, and so how hard the rope pulls on each side."""
        out = ""
        for rim_id, rim in system.rims.items():
            sides = [link for link in system.links if link.b == rim_id and link.id in outcome.links]
            if len(sides) != 2 or abs(outcome.accelerations.get(rim_id, 0.0)) <= 1e-9 * max(1.0, system.g):
                continue
            (harder, more), (other, less) = sorted(((label(link.a), round(outcome.links[link.id], 1)) for link in sides), key=lambda side: -side[1])
            out += (f", and turning the {float(rim.pulley.mass):.1f} kg pulley takes {more - less:.1f} N, so the rope pulls {harder} "
                    f"with {more:.1f} N and {other} with {less:.1f} N")
        return out

    if single and rough_round:
        # Friction on a round body only turns it: at rest it is zero, so only the blocks' friction can hold.
        grip = sum(rub.limit for rub in system.rubs if members[rub.body].roll is None)
        if not moving:
            if grip > 0:
                return f"Friction can hold up to {grip:.1f} N, more than the {abs(drive):.1f} N {noun}, so nothing moves."
            return "The pulls balance, so nothing moves."
        a = abs(next(iter(moving.values())))
        turns = [f"{label(m.body.id)} {'rolls without slipping' if outcome.states.get(m.body.id) == 'static' else 'slips as it turns'}"
                 for m in sorted(rough_round, key=lambda m: label(m.body.id))]
        return f"The {abs(drive):.1f} N {noun} is not balanced, so everything accelerates together at {a:.2f} m/s², and {' and '.join(turns)}{turning()}."
    if single:
        if not moving:
            if limit > 0:
                return f"Friction can hold up to {limit:.1f} N, more than the {abs(drive):.1f} N {noun}, so nothing moves."
            return "The pulls balance, so nothing moves."
        a = abs(next(iter(moving.values())))
        many = len(members) > 1
        who = "the blocks accelerate together" if many else f"the {next(iter(members.values())).body.shape} accelerates"
        tail = ""
        if contacts:
            link = contacts[0]
            pusher = link.a if members[link.a].known * link.sa > members[link.b].known * link.sb else link.b
            pushed = link.b if pusher == link.a else link.a
            tail = f", and {label(pusher)} pushes {label(pushed)} with {outcome.links[link.id]:.1f} N"
        tail += turning()
        if limit > 0:
            return f"The {abs(drive):.1f} N {noun} beats friction's {limit:.1f} N limit, so {who} at {a:.2f} m/s²{tail}."
        return f"The {abs(drive):.1f} N {noun} is not balanced, so {who} at {a:.2f} m/s²{tail}."

    falling = [m for m in members.values() if m.kind == "air" and m.spring is None]
    if len(falling) == len(members) > 1 and not system.links and not scene.appliedForces:
        if in_fluid(scene):
            return _falling_apart(system, falling, moving)
        return (f"Only its weight acts on each of them, so they all fall at {system.g:.2f} m/s² whatever their mass: a heavier one "
                f"is pulled harder but has more mass to get moving, so dropped from the same height they land together.")

    # A ball, cylinder or ring on its own says how it goes: rolling (friction holds its contact point), slipping, or
    # sliding without turning where nothing grips it.
    round_ids = {m.body.id for m in members.values() if m.roll is not None}
    parts = []
    for group in groups:
        names = " and ".join(label(body_id) for body_id in sorted(group, key=label))
        lead = next((body_id for body_id in group if body_id in moving), None)
        if lead is None:
            parts.append(f"{names} {'stay' if len(group) > 1 else 'stays'} put")
        elif len(group) == 1 and lead in round_ids:
            verb = "rolls" if outcome.states.get(lead) == "static" else "slips" if lead in outcome.states else "slides"
            parts.append(f"the {members[lead].body.shape} {names} {verb} at {abs(moving[lead]):.2f} m/s²")
        else:
            parts.append(f"{names} {'move' if len(group) > 1 else 'moves'} at {abs(moving[lead]):.2f} m/s²")
    return f"The {'bodies' if round_ids else 'blocks'} do not all move together: {', '.join(parts)}."


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _top_speed(system: System, member: Member, a: float) -> float | None:
    """The speed at which the fluid's drag on a body falling or rising on its own balances the rest of the pull on it."""
    b, c = drag_terms(system.scene, member.body)
    return terminal_speed(abs(a) * float(member.body.mass), b, c)


def _sinking(system: System, member: Member, a: float) -> str:
    """A body on its own in a fluid, let go from rest: its weight against the fluid's push, and the speed its drag holds it to."""
    weight, thing, fluid = float(member.body.mass) * system.g, member.body.shape, fluid_name(system.scene)
    top = _top_speed(system, member, a)
    going = "rises" if a > 0 else "falls" if system.scene.medium == "air" else "sinks"
    steady = "" if top is None else f", and as it speeds up the drag grows until it {going} steadily at {top:.2f} m/s"
    if a > 0:
        return (f"{_capital(fluid)} pushes the {thing} up with {member.lift:.1f} N, more than its {weight:.1f} N weight, so it starts "
                f"rising at {abs(a):.2f} m/s²{steady}.")
    return (f"Gravity pulls the {thing} down with {weight:.1f} N and {fluid} pushes it up with {member.lift:.1f} N, so it starts "
            f"{'falling' if system.scene.medium == 'air' else 'sinking'} at {abs(a):.2f} m/s²{steady}.")


def _falling_apart(system: System, falling: list[Member], moving: dict[str, float]) -> str:
    """Bodies dropped side by side in a fluid: each starts at its own acceleration and the drag holds each to its own top speed."""
    scene, fluid = system.scene, fluid_name(system.scene)
    parts = []
    for member in sorted(falling, key=lambda item: _label(scene, item.body.id)):
        name, a = _label(scene, member.body.id), moving.get(member.body.id, 0.0)
        if abs(a) <= 1e-9:
            parts.append(f"{name} floats where it is")
            continue
        top = _top_speed(system, member, a)
        verb = "rises" if a > 0 else "falls" if scene.medium == "air" else "sinks"
        parts.append(f"{name} {verb} at first at {abs(a):.2f} m/s²" + ("" if top is None else f" and never faster than {top:.2f} m/s"))
    if scene.medium == "air":
        return (f"In {fluid} each body is buoyed up a little and dragged back more the faster it goes, so they fall almost but not "
                f"quite together: {', '.join(parts)}.")
    return (f"In {fluid} each body is buoyed up by the fluid it takes the room of and dragged back more the faster it goes, and "
            f"that matters less for a heavier one of the same size, so they no longer fall together: {', '.join(parts)}.")
