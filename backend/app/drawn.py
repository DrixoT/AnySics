"""A laid-out scene moved to where the student drew it.

`lay_out` (see `app.sketch`) places a sketch by fixed rules. When the sketch comes from a drawing made on the board,
the reader (the AI, or `app.strokes` without it) also says where on the drawing's image each surface, block and pulley
is drawn, and `place_as_drawn` moves the scene there: each run of surfaces onto the lines drawn for it, at the slope the
sketch gives (a written angle wins over the drawn one); each block along its surface to where its box is drawn; a
pulley at the end of its surface, or on the ceiling where it is drawn; a hanging block at the height it is drawn at; a
block in the air where it is drawn. What makes the scene drawable still holds: blocks on a surface keep their order and
never overlap, touching blocks touch exactly, a surface is long enough for its blocks, a hanging block hangs clear of
its pulley and a spring keeps its stretch. What the reader did not place keeps its place beside what it did.
"""

import logging
from dataclasses import dataclass, replace
from math import cos, hypot, isfinite, radians, sin

from app.schemas import BODY_SIZE, CONTACT_TOLERANCE, Body, Scene, Surface, Tether, is_wall, validate_scene
from app.sketch import AIR_RADIUS, RADIUS, DrawnPlace, Drawing

logger = logging.getLogger(__name__)

Point = tuple[float, float]
HALF = BODY_SIZE / 2
END_ROOM = 32  # free run between a block's face and the end of its surface (a pulley's wheel fits in it)
APART = 24  # free space between two blocks on a surface that do not touch
TIED_APART = 48  # between two blocks tied straight to each other, so the rope shows
SHORTEST = 120  # the shortest surface drawn
HANG_CLEAR = 8  # between a pulley's wheel and the top of the block hanging from it (as the canvas keeps it)
AIR_DROP = 180  # how far below a ceiling pulley its blocks hang when they were not drawn


@dataclass(frozen=True)
class Frame:
    """Where the drawing's image sits on the board: the image pixel (x, y) is the world point (left + x / scale,
    top + y / scale). width and height are the image's size in pixels."""
    left: float
    top: float
    scale: float
    width: float
    height: float

    def world(self, x: float, y: float) -> Point:
        return self.left + x / self.scale, self.top + y / self.scale

    @property
    def centre(self) -> Point:
        return self.world(self.width / 2, self.height / 2)


def read_frame(data) -> Frame | None:
    """The frame a request gives ({left, top, scale, width, height}), or None when it gives none that can be used."""
    if not isinstance(data, dict):
        return None
    try:
        values = {name: float(data[name]) for name in ("left", "top", "scale", "width", "height")}
    except (KeyError, TypeError, ValueError):
        return None
    if not all(isfinite(value) for value in values.values()):
        return None
    if not 0.01 <= values["scale"] <= 100 or not 0 < values["width"] <= 10_000 or not 0 < values["height"] <= 10_000:
        return None
    if max(abs(values["left"]), abs(values["top"])) > 1e6:
        return None
    return Frame(**values)


def _unit(surface: Surface) -> Point:
    angle = radians(float(surface.angleDeg))
    return cos(angle), -sin(angle)


def _start(surface: Surface) -> Point:
    return float(surface.x), float(surface.y)


def _end(surface: Surface) -> Point:
    ux, uy = _unit(surface)
    return float(surface.x) + float(surface.length) * ux, float(surface.y) + float(surface.length) * uy


def _centre(scene: Scene, body: Body) -> Point | None:
    """Where a block's middle is drawn: on its surface (lifted half a block off it), or at its own x and y in the air;
    None for a block on another block."""
    surface = next((item for item in scene.surfaces if item.id == body.surfaceId), None)
    if surface is not None:
        ux, uy = _unit(surface)
        along = float(body.s) * float(surface.length)
        # The surface's normal, pointing up off it: (uy, -ux).
        return float(surface.x) + along * ux + HALF * uy, float(surface.y) + along * uy - HALF * ux
    if body.onBodyId is not None:
        return None
    return float(body.x), float(body.y)


def _bounds(scene: Scene) -> tuple[float, float, float, float] | None:
    points = [point for surface in scene.surfaces for point in (_start(surface), _end(surface))]
    points += [(float(p.x), float(p.y)) for p in scene.pulleys]
    for body in scene.bodies:
        centre = _centre(scene, body)
        if centre is not None:
            points += [(centre[0] - HALF, centre[1] - HALF), (centre[0] + HALF, centre[1] + HALF)]
    if not points:
        return None
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def _places(drawing: Drawing, places: list[DrawnPlace], frame: Frame) -> dict[str, list[Point]]:
    """The drawn places as world points, by scene id. A place the drawing's ids do not know, or a point well outside
    the image, is ignored."""
    out: dict[str, list[Point]] = {}
    slack_x, slack_y = 0.1 * frame.width, 0.1 * frame.height
    for place in places:
        key = place.of.strip()
        scene_id = drawing.ids.get(key) or drawing.ids.get(key.upper()) or drawing.ids.get(key.lower())
        if scene_id is None or scene_id in out:
            continue
        points = [frame.world(float(point.x), float(point.y)) for point in place.points
                  if isfinite(point.x) and isfinite(point.y)
                  and -slack_x <= point.x <= frame.width + slack_x and -slack_y <= point.y <= frame.height + slack_y]
        if points:
            out[scene_id] = points
    return out


def _isotonic(values: list[float], weights: list[float]) -> list[float]:
    """The non-decreasing sequence closest to `values` (least squares, with weights): pool adjacent violators."""
    pools: list[list[float]] = []  # [value, weight, count]
    for value, weight in zip(values, weights):
        pools.append([value, weight, 1])
        while len(pools) > 1 and pools[-2][0] > pools[-1][0]:
            v2, w2, c2 = pools.pop()
            v1, w1, c1 = pools.pop()
            pools.append([(v1 * w1 + v2 * w2) / (w1 + w2), w1 + w2, c1 + c2])
    out: list[float] = []
    for value, _, count in pools:
        out += [value] * int(count)
    return out


def spread(targets: list[float], gaps: list[float], exact: list[bool], low: float, high: float) -> list[float]:
    """Positions along a line, in the given order, each as near its target as it can be: consecutive positions at
    least gaps[i] apart (exactly gaps[i] when exact[i]), and all of them between low and high (which leave room)."""
    offsets = [0.0]
    for gap in gaps:
        offsets.append(offsets[-1] + gap)
    clusters: list[list[int]] = []
    for index in range(len(targets)):
        if index and exact[index - 1]:
            clusters[-1].append(index)
        else:
            clusters.append([index])
    # A cluster moves as one: z is its first member's position less its offset, and z never decreases along the line.
    values = [sum(targets[i] - offsets[i] for i in cluster) / len(cluster) for cluster in clusters]
    z = _isotonic(values, [float(len(cluster)) for cluster in clusters])
    top = max(low, high - offsets[-1])
    positions = [0.0] * len(targets)
    for value, cluster in zip(z, clusters):
        for index in cluster:
            positions[index] = min(max(value, low), top) + offsets[index]
    return positions


class _Placer:
    def __init__(self, drawing: Drawing, drawn: dict[str, list[Point]], frame: Frame):
        self.old = drawing.scene
        self.mounts = drawing.mounts
        self.drawn = drawn
        self.frame = frame
        self.scene = drawing.scene.model_copy(deep=True)

    # The whole scene, moved onto the drawing --------------------------------------------------------------------------

    def offset(self) -> Point:
        """How far the laid-out scene moves so that it sits on the drawing: on average onto what was drawn, or, when
        nothing was placed, centred on the drawing."""
        pairs: list[tuple[Point, Point]] = []
        for surface in self.old.surfaces:
            ends = self.ends(surface.id)
            if ends:
                pairs += [(_start(surface), ends[0]), (_end(surface), ends[1])]
        for body in self.old.bodies:
            centre = _centre(self.old, body)
            if centre is not None and body.id in self.drawn:
                pairs.append((centre, self.drawn[body.id][0]))
        for pulley in self.old.pulleys:
            if pulley.id in self.drawn:
                pairs.append(((float(pulley.x), float(pulley.y)), self.drawn[pulley.id][0]))
        if pairs:
            return (sum(b[0] - a[0] for a, b in pairs) / len(pairs), sum(b[1] - a[1] for a, b in pairs) / len(pairs))
        bounds = _bounds(self.old)
        if bounds is None:
            return 0.0, 0.0
        cx, cy = self.frame.centre
        return cx - (bounds[0] + bounds[2]) / 2, cy - (bounds[1] + bounds[3]) / 2

    def move(self, dx: float, dy: float) -> None:
        for surface in self.scene.surfaces:
            surface.x, surface.y = float(surface.x) + dx, float(surface.y) + dy
        for pulley in self.scene.pulleys:
            pulley.x, pulley.y = float(pulley.x) + dx, float(pulley.y) + dy
        for body in self.scene.bodies:
            if body.surfaceId is None and body.onBodyId is None:
                body.x, body.y = float(body.x) + dx, float(body.y) + dy
        for hung in (*self.scene.springs, *self.scene.tethers):
            if hung.end == "hook" and hung.hookY is not None:
                hung.hookY = float(hung.hookY) + dy
        for tether in self.scene.tethers:
            if tether.hookX is not None:
                tether.hookX = float(tether.hookX) + dx

    # Surfaces -------------------------------------------------------------------------------------------------------

    def ends(self, surface_id: str) -> tuple[Point, Point] | None:
        """A surface's two drawn ends, in the order it runs: its left end first, or for a wall its foot first at 90°
        and its top first at -90°."""
        points = self.drawn.get(surface_id, [])
        if len(points) < 2:
            return None
        first, second = points[0], points[-1]
        if hypot(second[0] - first[0], second[1] - first[1]) < 1:
            return None
        surface = next((item for item in self.old.surfaces if item.id == surface_id), None)
        if surface is not None and is_wall(surface):
            # On the page y grows downward, so the foot is the lower end.
            return (first, second) if (first[1] >= second[1]) == (float(surface.angleDeg) > 0) else (second, first)
        return (first, second) if first[0] <= second[0] else (second, first)

    def resting(self, scene: Scene, surface_id: str) -> list[Body]:
        return sorted((body for body in scene.bodies if body.surfaceId == surface_id), key=lambda body: float(body.s))

    def gaps(self, surface: Surface) -> tuple[list[float], list[bool]]:
        """Between each two neighbouring blocks on the surface (as laid out): the least distance between their middles,
        and whether it is exact (they touch)."""
        order = self.resting(self.old, surface.id)
        tied = {frozenset((rope.fromBodyId, rope.toBodyId)) for rope in self.old.ropes if rope.pulleyId is None}
        gaps, exact = [], []
        for first, second in zip(order, order[1:]):
            touching = abs(float(second.s) - float(first.s)) * float(surface.length) - BODY_SIZE <= CONTACT_TOLERANCE
            gaps.append(BODY_SIZE if touching else BODY_SIZE + (TIED_APART if frozenset((first.id, second.id)) in tied else APART))
            exact.append(touching)
        return gaps, exact

    def post_spring(self, surface: Surface):
        ids = {body.id for body in self.resting(self.old, surface.id)}
        return next((spring for spring in self.old.springs if spring.end != "hook" and spring.bodyId in ids), None)

    def needed(self, surface: Surface) -> float:
        """The shortest the surface can be with its blocks on it."""
        order = self.resting(self.old, surface.id)
        if not order:
            return SHORTEST
        spring = self.post_spring(surface)
        if spring is not None:
            # A spring's block stays as far from the post as the spring's stretch puts it.
            far = max(abs(float(body.s) - spring.end) * float(surface.length) for body in order)
            return max(SHORTEST, far + HALF + END_ROOM)
        gaps, _ = self.gaps(surface)
        return max(SHORTEST, sum(gaps) + BODY_SIZE + 2 * END_ROOM)

    def chains(self) -> list[list[Surface]]:
        """Runs of surfaces that meet end to start, as laid out (a double incline, a table leading down a slope)."""
        runs: list[list[Surface]] = []
        for surface in self.scene.surfaces:
            if runs:
                last = runs[-1][-1]
                end, start = _end(last), _start(surface)
                if hypot(end[0] - start[0], end[1] - start[1]) < 0.5:
                    runs[-1].append(surface)
                    continue
            runs.append([surface])
        return runs

    def pulley_at(self, surface_id: str, end: int) -> Point | None:
        for pulley_id, (mount_surface, mount_end) in self.mounts.items():
            if mount_surface == surface_id and mount_end == end and pulley_id in self.drawn:
                return self.drawn[pulley_id][0]
        return None

    def place_chain(self, chain: list[Surface]) -> None:
        """The run of surfaces end to end at their own slopes, each as long as drawn, set where it best covers what
        was drawn for it: its lines' ends, and the pulleys at its ends."""
        old = {surface.id: surface for surface in self.old.surfaces}
        lengths, targets = [], []
        for index, surface in enumerate(chain):
            ends = self.ends(surface.id)
            left = self.pulley_at(surface.id, 0) or (ends[0] if ends else None)
            right = self.pulley_at(surface.id, 1) or (ends[1] if ends else None)
            if left is not None:
                targets.append((index, left))
            if right is not None:
                targets.append((index + 1, right))
            length = hypot(right[0] - left[0], right[1] - left[1]) if left is not None and right is not None else float(old[surface.id].length)
            lengths.append(max(length, self.needed(old[surface.id])))
        points: list[Point] = [(0.0, 0.0)]
        for surface, length in zip(chain, lengths):
            ux, uy = _unit(surface)
            points.append((points[-1][0] + length * ux, points[-1][1] + length * uy))
        if targets:
            dx = sum(target[0] - points[index][0] for index, target in targets) / len(targets)
            dy = sum(target[1] - points[index][1] for index, target in targets) / len(targets)
        else:
            dx, dy = float(chain[0].x), float(chain[0].y)
        for surface, length, point in zip(chain, lengths, points):
            surface.x, surface.y, surface.length = point[0] + dx, point[1] + dy, length

    def level(self, chains: list[list[Surface]]) -> None:
        """Level runs drawn at about one height (the ground on either side of a ramp's drop, two tables side by side)
        are set at exactly one height: the first such run's."""
        heights: list[float] = []
        for chain in chains:
            flat = next((surface for surface in chain if float(surface.angleDeg) == 0), None)
            if flat is None:
                continue
            y = float(flat.y)
            height = next((h for h in heights if abs(h - y) <= HALF), None)
            if height is None:
                heights.append(y)
                continue
            for surface in chain:
                surface.y = float(surface.y) + height - y

    def place_blocks(self, surface: Surface) -> None:
        """The blocks on a surface, in their order, each as near where its box is drawn as the others let it be."""
        old = next(item for item in self.old.surfaces if item.id == surface.id)
        order = self.resting(self.old, surface.id)
        if not order:
            return
        bodies = {body.id: body for body in self.scene.bodies}
        length = float(surface.length)
        spring = self.post_spring(old)
        if spring is not None:
            # Every block keeps its distance from the spring's post, so the spring keeps its stretch.
            for body in order:
                distance = abs(float(body.s) - spring.end) * float(old.length)
                bodies[body.id].s = (distance if spring.end == 0 else length - distance) / length
            return
        ux, uy = _unit(surface)
        targets = []
        for body in order:
            drawn = self.drawn.get(body.id)
            if drawn:
                targets.append((drawn[0][0] - float(surface.x)) * ux + (drawn[0][1] - float(surface.y)) * uy)
            else:
                targets.append(float(body.s) * length)
        gaps, exact = self.gaps(old)
        positions = spread(targets, gaps, exact, HALF + END_ROOM, length - HALF - END_ROOM)
        for body, position in zip(order, positions):
            bodies[body.id].s = position / length

    # Pulleys and blocks in the air ------------------------------------------------------------------------------------

    def place_pulleys(self) -> None:
        surfaces = {surface.id: surface for surface in self.scene.surfaces}
        for pulley in self.scene.pulleys:
            mount = self.mounts.get(pulley.id)
            if mount is not None and mount[0] in surfaces:
                pulley.x, pulley.y = _start(surfaces[mount[0]]) if mount[1] == 0 else _end(surfaces[mount[0]])
            elif pulley.id in self.drawn:
                pulley.x, pulley.y = self.drawn[pulley.id][0]
            else:
                # A ceiling pulley not placed itself goes above the blocks hanging from it that were.
                hung = [self.drawn[body_id][0] for rope in self.old.ropes if rope.pulleyId == pulley.id
                        for body_id in (rope.fromBodyId, rope.toBodyId) if body_id in self.drawn]
                if hung:
                    pulley.x = sum(point[0] for point in hung) / len(hung)
                    pulley.y = min(point[1] for point in hung) - AIR_DROP

    def place_in_air(self) -> None:
        old_bodies = {body.id: body for body in self.old.bodies}
        old_pulleys = {pulley.id: pulley for pulley in self.old.pulleys}
        old_hooks = {hung.id: hung for hung in (*self.old.springs, *self.old.tethers)}
        pulleys = {pulley.id: pulley for pulley in self.scene.pulleys}
        for body in self.scene.bodies:
            if body.surfaceId is not None or body.onBodyId is not None:
                continue
            old, drawn = old_bodies[body.id], self.drawn.get(body.id)
            rope = next((rope for rope in self.scene.ropes if rope.pulleyId in pulleys and body.id in (rope.fromBodyId, rope.toBodyId)), None)
            if rope is not None:
                # A hanging block stays on its side of the pulley; only its height is as drawn.
                pulley, before = pulleys[rope.pulleyId], old_pulleys[rope.pulleyId]
                other = old_bodies.get(rope.toBodyId if rope.fromBodyId == body.id else rope.fromBodyId)
                both = other is not None and other.surfaceId is None and other.onBodyId is None
                mount = self.mounts.get(pulley.id)
                on_wall = mount is not None and any(item.id == mount[0] and is_wall(item) for item in self.old.surfaces)
                radius = AIR_RADIUS if both or on_wall else RADIUS
                body.x = float(pulley.x) + float(old.x) - float(before.x)
                y = drawn[0][1] if drawn else float(pulley.y) + float(old.y) - float(before.y)
                body.y = max(y, float(pulley.y) + radius + HANG_CLEAR + HALF)
            elif drawn:
                body.x, body.y = drawn[0]
            for hung in (*self.scene.springs, *self.scene.tethers):
                before = old_hooks.get(hung.id)
                if hung.bodyId == body.id and hung.end == "hook" and before is not None and before.hookY is not None:
                    # The hook stays as far above the block as before: a spring keeps its stretch, a rope its length
                    # (and a pendulum's hook as far to its side, so it keeps its swing).
                    hung.hookY = float(body.y) - (float(old.y) - float(before.hookY))
                    if isinstance(hung, Tether) and hung.hookX is not None and before.hookX is not None:
                        hung.hookX = float(body.x) - (float(old.x) - float(before.hookX))

    def run(self) -> Scene:
        self.move(*self.offset())
        chains = self.chains()
        for chain in chains:
            self.place_chain(chain)
        self.level(chains)
        for surface in self.scene.surfaces:
            self.place_blocks(surface)
        self.place_pulleys()
        self.place_in_air()
        return _rounded(self.scene)


def _rounded(scene: Scene) -> Scene:
    for surface in scene.surfaces:
        surface.x, surface.y, surface.length = round(float(surface.x), 2), round(float(surface.y), 2), round(float(surface.length), 2)
    for pulley in scene.pulleys:
        pulley.x, pulley.y = round(float(pulley.x), 2), round(float(pulley.y), 2)
    for body in scene.bodies:
        body.x, body.y, body.s = round(float(body.x), 2), round(float(body.y), 2), round(float(body.s), 9)
    for hung in (*scene.springs, *scene.tethers):
        if hung.hookY is not None:
            hung.hookY = round(float(hung.hookY), 2)
    for tether in scene.tethers:
        if tether.hookX is not None:
            tether.hookX = round(float(tether.hookX), 2)
    return scene


def _sound(scene: Scene, before: Scene) -> bool:
    """Whether a placed scene is as drawable as the laid-out one: every number finite and on the board, and no issue
    the validator did not already find."""
    numbers = [value for surface in scene.surfaces for value in (surface.x, surface.y, surface.length)]
    numbers += [value for body in scene.bodies for value in (body.x, body.y, body.s)]
    numbers += [value for pulley in scene.pulleys for value in (pulley.x, pulley.y)]
    numbers += [hung.hookY for hung in (*scene.springs, *scene.tethers) if hung.hookY is not None]
    numbers += [tether.hookX for tether in scene.tethers if tether.hookX is not None]
    if not all(isfinite(float(value)) and abs(float(value)) < 1e6 for value in numbers):
        return False
    if any(not 0 <= float(body.s) <= 1 for body in scene.bodies if body.surfaceId is not None):
        return False
    known = {(issue.code, issue.elementId) for issue in validate_scene(before)}
    return all((issue.code, issue.elementId) in known for issue in validate_scene(scene))


def place_as_drawn(drawing: Drawing, places: list[DrawnPlace], frame: Frame) -> Drawing:
    """The drawing's scene moved to where its elements were drawn (`places`, in the pixels of the image `frame` puts
    on the board). When the drawn places can't all be kept, the scene is only moved onto the drawing as a whole."""
    drawn = _places(drawing, places, frame)
    try:
        placer = _Placer(drawing, drawn, frame)
        scene = placer.run()
        if _sound(scene, drawing.scene):
            return replace(drawing, scene=scene)
        logger.warning("The drawn places gave a scene the validator refuses, so the scene is only moved onto the drawing.")
        moved = _Placer(drawing, drawn, frame)
        moved.move(*moved.offset())
        scene = _rounded(moved.scene)
        if _sound(scene, drawing.scene):
            return replace(drawing, scene=scene)
    except Exception:  # placing must never cost the student the board
        logger.exception("Placing the drawing failed")
    return drawing
