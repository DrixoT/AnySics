"""Sketch without the AI: what the backend reads from a freehand drawing in stub mode.

The drawing arrives as its pen strokes, each a list of [x, y] points on the page (y down). Simple rules read them as
a textbook diagram: a closed shape is a block (a round one is a pulley, or a ball when it rests on a line away from the
line's ends: a cylinder when a dot or a small circle marks its axle, a ring when it is drawn as two circles), a long
straight line is a surface (an upright one is a wall, and the blocks drawn against it rest on it), a line that starts or
ends at a block is a push (a rope tied there when its other end is at an end of the block's surface, or on a level line
above a block in the air), a zigzag next to a block is a spring, and the lines that run to a pulley are ropes. Ropes are then tied the way a textbook draws them: the block on a surface nearest the pulley to the block
hanging beside it. Values come from the caption when it gives them (in the order the blocks are labelled), and are
otherwise chosen and noted. The sketch also says where each surface, block and pulley was drawn, so the board can be
built there (see `app.drawn`). With the AI, the drawing itself is read instead (see `app.describe`); this exists so
that Sketch can be tried and tested without a key, as Describe can.
"""

import re
from dataclasses import dataclass, field
from math import atan2, degrees, hypot, pi, radians, sin

from app.reader import NUMBER, ROUND_WORDS, _first, _friction, _masses, pulley_mass
from app.sketch import (
    LABELS, DrawnPlace, DrawnPoint, DrawnSketch, SketchBlock, SketchNote, SketchPulley, SketchPush, SketchRope, SketchSpring,
    SketchSurface, SketchTether, SketchTouch,
)

Point = tuple[float, float]

NEAR = 28  # how far (page px) a stroke's end may stop short of what it touches
# How round a closed shape's outline is (its convex hull's 4 pi area / perimeter squared): 1 for a circle, 0.79 for a
# square. Hand-drawn circles come out above 0.9, and hand-drawn boxes below 0.86 even with their corners a little round.
ROUND = 0.87
SHORTEST_SURFACE = 110
UPRIGHT = 80  # a line steeper than this (degrees) is a wall
NO_BLOCK = "AnySics couldn't find a block in the drawing, so draw each block as a closed box."


@dataclass
class Shape:
    points: list[Point]
    left: float
    top: float
    right: float
    bottom: float
    form: str = "block"  # a closed shape's kind: block, ball, cylinder or ring (a pulley's is block)

    @property
    def centre(self) -> Point:
        return (self.left + self.right) / 2, (self.top + self.bottom) / 2

    @property
    def size(self) -> float:
        return max(self.right - self.left, self.bottom - self.top)

    def near(self, point: Point, margin: float = NEAR) -> bool:
        x, y = point
        return self.left - margin <= x <= self.right + margin and self.top - margin <= y <= self.bottom + margin

    def distance(self, point: Point) -> float:
        """How far the point is from the shape's box: 0 inside it."""
        x, y = point
        return hypot(max(self.left - x, 0.0, x - self.right), max(self.top - y, 0.0, y - self.bottom))


@dataclass
class Line:
    start: Point  # the left end; a wall's foot
    end: Point  # the right end; a wall's top

    @property
    def angle(self) -> float:
        """How steep, in degrees, 0 to 90."""
        return degrees(atan2(abs(self.end[1] - self.start[1]), abs(self.end[0] - self.start[0])))

    @property
    def upright(self) -> bool:
        return self.angle > UPRIGHT

    @property
    def rises_to(self) -> str:
        return "right" if self.end[1] < self.start[1] - 1e-9 else "left"

    def high(self) -> Point:
        return self.end if self.rises_to == "right" else self.start

    def at(self, t: float) -> Point:
        return self.start[0] + t * (self.end[0] - self.start[0]), self.start[1] + t * (self.end[1] - self.start[1])

    def locate(self, point: Point) -> tuple[float, float, float]:
        """Where `point` falls along the line (0 at the left end, 1 at the right; 0 at a wall's foot, 1 at its top),
        how far from it, and on which side (negative above the line on the page, as a block resting on it; for a wall,
        negative on its left)."""
        dx, dy = self.end[0] - self.start[0], self.end[1] - self.start[1]
        length2 = dx * dx + dy * dy or 1.0
        t = ((point[0] - self.start[0]) * dx + (point[1] - self.start[1]) * dy) / length2
        foot = self.at(t)
        cross = dx * (point[1] - self.start[1]) - dy * (point[0] - self.start[0])
        return t, hypot(point[0] - foot[0], point[1] - foot[1]), cross


@dataclass
class Reading:
    blocks: list[Shape] = field(default_factory=list)
    pulleys: list[Shape] = field(default_factory=list)
    lines: list[Line] = field(default_factory=list)
    arrows: list[tuple[Point, Point]] = field(default_factory=list)  # tail, tip
    springs: list[tuple[Point, Point]] = field(default_factory=list)  # the two ends
    ropes: list[tuple[Shape, Shape, Shape]] = field(default_factory=list)  # a line from block to block over a pulley
    ramps: list[Shape] = field(default_factory=list)  # a triangle drawn on the ground: its slanted side is a surface
    ground: bool = False  # a level surface was read along the bottom of the drawing, where nothing was drawn
    pattern: bool = False  # strokes drawn across each other (a grid, hatching) were left out


def _length(points: list[Point]) -> float:
    return sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(points, points[1:]))


def _shape(points: list[Point]) -> Shape:
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return Shape(points, min(xs), min(ys), max(xs), max(ys))


def _area(points: list[Point]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))) / 2


def _hull(points: list[Point]) -> list[Point]:
    """The convex hull of the points, in order around it (monotone chain)."""
    ordered = sorted(set(points))
    if len(ordered) < 3:
        return ordered

    def turn(o: Point, a: Point, b: Point) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower: list[Point] = []
    upper: list[Point] = []
    for point in ordered:
        while len(lower) >= 2 and turn(lower[-2], lower[-1], point) <= 0:
            lower.pop()
        lower.append(point)
    for point in reversed(ordered):
        while len(upper) >= 2 and turn(upper[-2], upper[-1], point) <= 0:
            upper.pop()
        upper.append(point)
    return lower[:-1] + upper[:-1]


def roundness(points: list[Point]) -> float:
    """How round a closed stroke is: 1 for a circle, 0.79 for a square, less for a long box. The convex hull is used, so
    a wobbly pen, a corner left open or a stroke that goes round twice changes it little."""
    hull = _hull(points)
    perimeter = _length(hull + hull[:1]) if len(hull) >= 3 else 0.0
    return 4 * pi * _area(hull) / (perimeter * perimeter) if perimeter else 0.0


def _turns(points: list[Point]) -> int:
    """How many times the stroke swings from one side of its own chord to the other: a zigzag swings many times."""
    (x0, y0), (x1, y1) = points[0], points[-1]
    dx, dy = x1 - x0, y1 - y0
    chord = hypot(dx, dy) or 1.0
    sides, last = 0, 0
    for x, y in points:
        offset = (dx * (y - y0) - dy * (x - x0)) / chord
        side = 1 if offset > 4 else -1 if offset < -4 else 0
        if side and side != last:
            sides += 1
            last = side
    return sides


def _clean(strokes: list) -> list[list[Point]]:
    out = []
    for stroke in strokes:
        points = []
        for point in stroke if isinstance(stroke, list) else []:
            if isinstance(point, (list, tuple)) and len(point) >= 2 and all(isinstance(v, (int, float)) for v in point[:2]):
                points.append((float(point[0]), float(point[1])))
        if len(points) >= 2 and _length(points) >= 6:
            out.append(points)
    return out


def simplify(points: list[Point], tolerance: float) -> list[Point]:
    """The stroke with only the points that shape it: none of the dropped ones is farther than `tolerance` from the
    line through the points kept on either side of it (Ramer, Douglas and Peucker)."""
    if len(points) < 3:
        return list(points)
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    spans = [(0, len(points) - 1)]
    while spans:
        first, last = spans.pop()
        (ax, ay), (bx, by) = points[first], points[last]
        dx, dy = bx - ax, by - ay
        chord = hypot(dx, dy)
        farthest, index = 0.0, None
        for i in range(first + 1, last):
            x, y = points[i]
            distance = abs(dx * (y - ay) - dy * (x - ax)) / chord if chord else hypot(x - ax, y - ay)
            if distance > farthest:
                farthest, index = distance, i
        if index is not None and farthest > tolerance:
            keep[index] = True
            spans += [(first, index), (index, last)]
    return [point for point, kept in zip(points, keep) if kept]


def outline(strokes: list | None, most: int = 60, points: int = 40) -> list[list[list[int]]]:
    """The strokes as the AI reads them beside the image: at most `most` of them, each cut down to the points that
    shape it (at most `points`, within a couple of pixels where it can), in whole pixels."""
    out = []
    for stroke in _clean(strokes or [])[:most]:
        tolerance = 2.0
        simple = simplify(stroke, tolerance)
        while len(simple) > points:
            tolerance *= 1.5
            simple = simplify(stroke, tolerance)
        out.append([[round(x), round(y)] for x, y in simple])
    return out


def _surface_line(points: list[Point]) -> Line | None:
    """The level or slanted surface a stroke may draw: long and straight (a wall is left out)."""
    start = points[0]
    tip = max(points, key=lambda point: hypot(point[0] - start[0], point[1] - start[1]))
    shaft = hypot(tip[0] - start[0], tip[1] - start[1])
    tip_index = points.index(tip)
    if shaft < SHORTEST_SURFACE or shaft / max(_length(points[: tip_index + 1]), 1e-9) <= 0.85:
        return None
    line = Line(*sorted((start, tip)))
    return None if line.upright else line


def _rests_on(shape: Shape, line: Line) -> bool:
    """Whether a circle is drawn resting on a line, touching it from above away from its ends (a pulley sits at an end)."""
    t, distance, side = line.locate(shape.centre)
    length = hypot(line.end[0] - line.start[0], line.end[1] - line.start[1])
    radius = shape.size / 2
    return side < 0 and abs(distance - radius) <= NEAR and min(t, 1 - t) * length >= radius + NEAR / 2


def _dots(strokes: list) -> list[Point]:
    """Where the pen only touched the page: strokes no wider than 16 px, however few their points (a tap has one)."""
    out = []
    for stroke in strokes if isinstance(strokes, list) else []:
        points = [(float(point[0]), float(point[1])) for point in (stroke if isinstance(stroke, list) else [])
                  if isinstance(point, (list, tuple)) and len(point) >= 2 and all(isinstance(v, (int, float)) for v in point[:2])]
        if points and _shape(points).size <= 16:
            out.append(_shape(points).centre)
    return out


def _round_shapes(round_shapes: list[Shape], open_strokes: list[list[Point]], lines: list[Line], dots: list[Point]) -> tuple[list[Shape], list[Shape]]:
    """Circles as rolling bodies (those resting on a line) and pulleys. A circle inside another marks the outer one: as
    a ring when the two are close in size, else as an axle (a cylinder's, or a pulley's own); so does a dot at its middle."""
    inside = {id(inner): outer for inner in round_shapes for outer in round_shapes
              if outer is not inner and outer.size > inner.size and hypot(outer.centre[0] - inner.centre[0], outer.centre[1] - inner.centre[1]) < 0.25 * outer.size}
    marks: dict[int, str] = {}
    for inner in round_shapes:
        outer = inside.get(id(inner))
        if outer is not None:
            marks[id(outer)] = "ring" if inner.size >= 0.55 * outer.size else marks.get(id(outer), "cylinder")
    middle = lambda shape, point: hypot(shape.centre[0] - point[0], shape.centre[1] - point[1]) < 0.25 * shape.size  # noqa: E731
    for dot in dots:
        owner = next((shape for shape in round_shapes if id(shape) not in inside and middle(shape, dot)), None)
        if owner is not None:
            marks.setdefault(id(owner), "cylinder")
    # A dot drawn as a short stroke is no push or rope.
    open_strokes[:] = [points for points in open_strokes if not (_shape(points).size <= 16 and any(middle(shape, _shape(points).centre) for shape in round_shapes))]
    rolling, pulleys = [], []
    for shape in round_shapes:
        if id(shape) in inside:
            continue
        if any(_rests_on(shape, line) for line in lines):
            shape.form = marks.get(id(shape), "ball")
            rolling.append(shape)
        else:
            pulleys.append(shape)
    return rolling, pulleys


def _cross(p: Point, q: Point, r: Point, t: Point) -> bool:
    """Whether segment pq crosses segment rt (touching is not crossing)."""
    def turn(o: Point, a: Point, b: Point) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    return turn(r, t, p) * turn(r, t, q) < 0 and turn(p, q, r) * turn(p, q, t) < 0


def _crosses(a: list[Point], b: list[Point]) -> bool:
    a, b = simplify(a, 2.0), simplify(b, 2.0)
    return any(_cross(p, q, r, t) for p, q in zip(a, a[1:]) for r, t in zip(b, b[1:]))


def _corners(points: list[Point]) -> list[Point]:
    """The corners of a closed stroke: where its outline turns by more than 35°."""
    ring = simplify(points + [points[0]], 0.1 * _shape(points).size)[:-1]
    corners = []
    for i, here in enumerate(ring):
        before, after = ring[i - 1], ring[(i + 1) % len(ring)]
        a = atan2(here[1] - before[1], here[0] - before[0])
        b = atan2(after[1] - here[1], after[0] - here[0])
        if abs((degrees(b - a) + 180) % 360 - 180) > 35:
            corners.append(here)
    return corners


def _ramp(points: list[Point]) -> Line | None:
    """The slope a triangle drawn with a level bottom gives (its slanted side), if the closed stroke is one."""
    corners = _corners(points)
    if len(corners) != 3:
        return None
    sides = [Line(*sorted((a, b))) for a, b in zip(corners, corners[1:] + corners[:1])]
    bottom = max(sides, key=lambda side: side.start[1] + side.end[1])
    slanted = [side for side in sides if side is not bottom and 5 <= side.angle <= 75]
    if bottom.angle > 10 or not slanted:
        return None
    slope = max(slanted, key=lambda side: hypot(side.end[0] - side.start[0], side.end[1] - side.start[1]))
    return slope if hypot(slope.end[0] - slope.start[0], slope.end[1] - slope.start[1]) >= SHORTEST_SURFACE else None


def _car(shapes: list[Shape], strokes: list[list[Point]]) -> tuple[Shape, Shape, Shape, list[list[Point]]] | None:
    """A car: two wheels of about one size side by side, under a body drawn over both (its outline, open or closed,
    rising well above them). Gives the car's outline as one shape, its wheels, and the strokes that drew its body."""
    ordered = sorted(shapes, key=lambda shape: shape.centre[0])
    for i, first in enumerate(ordered):
        for second in ordered[i + 1:]:
            big = max(first.size, second.size)
            gap = second.centre[0] - first.centre[0]
            if min(first.size, second.size) < big / 1.7 or abs(first.bottom - second.bottom) > NEAR or not 1.2 * big <= gap <= 10 * big:
                continue
            left, right, top = first.left - 2 * big, second.right + 2 * big, min(first.top, second.top)
            body = [points for points in strokes if points is not first.points and points is not second.points and (box := _shape(points)).left >= left and box.right <= right
                    and top - NEAR <= box.bottom <= max(first.bottom, second.bottom) + NEAR]
            if not body:
                continue
            box = _shape([point for points in body for point in points])
            if box.left > first.centre[0] or box.right < second.centre[0] or box.top > top - big:
                continue
            outline = [point for points in body for point in points] + first.points + second.points
            car = _shape(outline)
            car.form = "car"
            return car, first, second, body
    return None


def classify(strokes: list) -> Reading:
    """The strokes as shapes: blocks and pulleys first (closed strokes), then the open strokes by what they touch."""
    reading = Reading()
    open_strokes, round_shapes, slopes = [], [], []
    for points in _clean(strokes):
        length, gap = _length(points), hypot(points[-1][0] - points[0][0], points[-1][1] - points[0][1])
        shape = _shape(points)
        closed = length > 40 and gap < max(0.2 * length, 14) and shape.size > 14
        if not closed:
            open_strokes.append(points)
            continue
        if roundness(points) < ROUND and (slope := _ramp(points)):
            slopes.append(slope)
            reading.ramps.append(shape)
            continue
        (round_shapes if roundness(points) >= ROUND else reading.blocks).append(shape)
    # Strokes drawn across two others or more are a pattern (a grid, hatching, a window), not pushes or ropes.
    crossed = [sum(_crosses(points, other) for other in open_strokes if other is not points) >= 2 for points in open_strokes]
    reading.pattern = any(crossed)
    open_strokes = [points for points, pattern in zip(open_strokes, crossed) if not pattern]
    # A body drawn over two wheels is a car.
    car = _car(reading.blocks + round_shapes, open_strokes + [shape.points for shape in reading.blocks])
    if car is not None:
        shape, *wheels, body = car
        reading.blocks = [block for block in reading.blocks if block not in wheels and block.points not in body] + [shape]
        round_shapes = [wheel for wheel in round_shapes if wheel not in wheels]
        open_strokes = [points for points in open_strokes if points not in body]
    # A small box drawn on top of a much bigger one (a chimney on a house) is part of it.
    reading.blocks = [block for block in reading.blocks if not any(
        other is not block and block.size < 0.3 * other.size and abs(block.bottom - other.top) < NEAR
        and other.left <= block.centre[0] <= other.right for other in reading.blocks)]
    lines = [line for points in open_strokes if (line := _surface_line(points))] + slopes
    rolling, reading.pulleys = _round_shapes(round_shapes, open_strokes, lines, _dots(strokes))
    reading.blocks += rolling

    def block_at(point: Point) -> Shape | None:
        return next((block for block in reading.blocks if block.near(point)), None)

    def pulley_at(point: Point) -> bool:
        return any(pulley.near(point) for pulley in reading.pulleys)

    def passes_over(points: list[Point]) -> Shape | None:
        """The pulley a stroke runs over (or around), if any."""
        for pulley in reading.pulleys:
            (cx, cy), reach = pulley.centre, pulley.size / 2 + NEAR
            if any(hypot(x - cx, y - cy) <= reach for x, y in points):
                return pulley
        return None

    for points in open_strokes:
        start, end = points[0], points[-1]
        first, second, over = block_at(start), block_at(end), passes_over(points)
        if first is not None and second is not None and first is not second and over is not None:
            reading.ropes.append((first, second, over))  # a rope drawn whole, from one block over the pulley to the other
            continue
        if (pulley_at(start) or pulley_at(end)) and (block_at(start) or block_at(end) or (pulley_at(start) and pulley_at(end))):
            continue  # a rope to a pulley: ropes are tied below, from where the blocks are
        gap, length = hypot(end[0] - start[0], end[1] - start[1]), _length(points)
        if gap > 40 and length / gap > 1.6 and _turns(points) >= 4:
            reading.springs.append((start, end))
            continue
        # An arrow drawn in one stroke runs out to its tip and comes back for the head: its tip is the farthest point.
        tip_index = max(range(len(points)), key=lambda i: hypot(points[i][0] - start[0], points[i][1] - start[1]))
        tip = points[tip_index]
        shaft = hypot(tip[0] - start[0], tip[1] - start[1])
        straight = shaft / max(_length(points[: tip_index + 1]), 1e-9) > 0.85
        if block_at(start) and not block_at(tip) and shaft > 25:
            reading.arrows.append((start, tip))
        elif block_at(tip) and not block_at(start) and shaft > 25:
            reading.arrows.append((start, tip))
        elif straight and shaft >= SHORTEST_SURFACE and not (block_at(start) and block_at(tip)):
            left, right = sorted((start, tip))
            if Line(left, right).upright:
                foot, top = sorted((start, tip), key=lambda point: -point[1])
                reading.lines.append(Line(foot, top))
            else:
                reading.lines.append(Line(left, right))
        # Anything else (an arrowhead on its own, a rope between two blocks, writing) is left to the caption.
    _ground(reading)
    reading.lines += slopes
    return reading


def _ground(reading: Reading) -> None:
    """When things are drawn standing side by side and no line at all (and no pulley to hang from), the ground is the
    line along their bottoms; a ramp drawn there rises from it."""
    if reading.pulleys or reading.lines:
        return
    standing = reading.blocks + reading.ramps
    if len(standing) < 2:
        return
    y = max(shape.bottom for shape in standing)
    members = [shape for shape in standing if shape.bottom >= y - 1.5 * NEAR]
    if len(members) < 2 or not any(shape in reading.blocks for shape in members):
        return
    x, cuts = min(shape.left for shape in members) - NEAR, sorted((ramp.left, ramp.right) for ramp in reading.ramps if ramp in members)
    for left, right in cuts + [(max(shape.right for shape in members) + NEAR, None)]:
        if left - x >= 20:
            reading.lines.append(Line((x, y), (left, y)))
        x = right if right is not None else x
    reading.ground = True


def written(text: str) -> tuple[str, float] | None:
    """What a label typed on the drawing gives: ("mass", 2.0) for "2 kg", ("angle", 30.0) for "30°" or "θ = 30",
    ("mu", 0.2) for "μ = 0.2", ("force", 10.0) for "10 N", ("k", 50.0) for "k = 50 N/m"; None for a name or a word."""
    words = text.lower().replace("°", " degrees").replace("º", " degrees").replace("θ", "theta ")
    for kind, pattern in (
        ("k", NUMBER + r"\s*(?:n\s*/\s*m)|\bk\s*=?\s*" + NUMBER),
        ("mass", NUMBER + r"\s*(?:kg|kilograms?)\b|\bm\w?\s*=\s*" + NUMBER + r"(?!\s*n)"),
        ("angle", NUMBER + r"\s*(?:degrees?|deg)\b|\b(?:theta|angle|a)\s*=?\s*" + NUMBER),
        ("mu", r"(?:μ|\bmu)\w*\s*=?\s*" + NUMBER),
        ("force", NUMBER + r"\s*(?:n|newtons?)\b|\b[fp]\w?\s*=\s*" + NUMBER),
    ):
        match = re.search(pattern, words)
        if match:
            value = next(group for group in match.groups() if group is not None)
            return kind, float(value.replace(",", "."))
    return None


def _labels(labels: list | None) -> list[tuple[Point, str, float]]:
    """The labels that give a value, as (where, kind, value); the position is the middle of the label's start."""
    out = []
    for label in labels or []:
        if not isinstance(label, dict) or not isinstance(label.get("text"), str):
            continue
        x, y = label.get("x"), label.get("y")
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            continue
        reading = written(label["text"])
        if reading:
            out.append(((float(x) + 6 * len(label["text"]) / 2, float(y)), *reading))
    return out


def _nearest(point: Point, places: dict) -> str | None:
    """The key of the place nearest the point; places maps a key to a point."""
    if not places:
        return None
    return min(places, key=lambda key: hypot(places[key][0] - point[0], places[key][1] - point[1]))


def _snap(angle: float) -> float:
    return float(5 * round(angle / 5))


def _beside(shape: Shape, x: float) -> float:
    """How far a shape is from the vertical line at x: 0 when the line crosses it."""
    return 0.0 if shape.left <= x <= shape.right else min(abs(x - shape.left), abs(x - shape.right))


def read_strokes(strokes: list, caption: str = "", labels: list | None = None) -> DrawnSketch:
    """The sketch a freehand drawing gives, read by rules, with where each surface, block and pulley is drawn. A value
    typed next to an element on the drawing (a label) is that element's; the caption's values go, in order, to what no
    label gave a value."""
    reading = classify(strokes)
    values = _labels(labels)
    # The caption's pulley mass ("a 2 kg pulley") is the drawn pulley's, and not a block's.
    caption_wheel, words = pulley_mass((caption or "").lower().replace("°", " degrees").replace("º", " degrees"))
    notes = [SketchNote(kind="simplified", about=None, text="Read without the AI, so check every value.")]
    if reading.ground:
        notes.append(SketchNote(kind="assumed", about=None, text="No ground is drawn, so it runs along the bottom of the drawing."))
    if reading.pattern:
        notes.append(SketchNote(kind="left out", about=None, text="Lines drawn across each other are read as a pattern, so they push nothing."))
    empty = dict(startsFrom="nothing", g=9.8, surfaces=[], blocks=[], pulleys=[], ropes=[], touching=[], pushes=[], springs=[], notes=[], drawn=[])
    if not reading.blocks:
        return DrawnSketch(drawable=False, reason=NO_BLOCK, **empty)

    # Surfaces, left to right; one that starts where the last one ends joins it (decided once the walls' sides are).
    lines = sorted(reading.lines, key=lambda line: line.start[0])
    surfaces: list[dict] = []
    for index, line in enumerate(lines):
        if line.upright:
            angle = 90.0
        else:
            angle = _snap(line.angle)
            angle = 0.0 if angle < 5 else min(angle, 75.0)
        surfaces.append(dict(id=f"s{index + 1}", line=line, angleDeg=angle, risesTo=line.rises_to if angle else "right",
                             wall=line.upright, side=None, blocks=[]))
    caption_angle = _first(NUMBER + r"\s*(?:degrees?|deg)\b", words)
    slopes = [surface for surface in surfaces if surface["angleDeg"] and not surface["wall"]]
    middle = {surface["id"]: surface["line"].at(0.5) for surface in slopes}
    given = {}
    for where, kind, value in values:
        if kind == "angle" and (target := _nearest(where, middle)):
            given[target] = value
    if caption_angle is not None and len(slopes) == 1 and not given:
        given[slopes[0]["id"]] = caption_angle
    for surface in slopes:
        if surface["id"] in given:
            surface["angleDeg"] = min(max(given[surface["id"]], 0.0), 75.0)
        else:
            notes.append(SketchNote(kind="assumed", about=surface["id"], text=f"The slope is read from the drawing as {surface['angleDeg']:g}°."))

    # Blocks: labelled left to right (higher first), at most four.
    shapes = sorted(reading.blocks, key=lambda shape: (round(shape.centre[0] / 40), shape.centre[1]))
    if len(shapes) > 4:
        notes.append(SketchNote(kind="left out", about=None, text="AnySics draws four blocks at most, so the rest are left out."))
    shapes = shapes[:4]
    label_of = {id(shape): LABELS[i] for i, shape in enumerate(shapes)}
    on: dict[str, str] = {}
    on_block: dict[str, str] = {}

    def reach(shape: Shape) -> list[tuple[tuple[bool, float], dict, float, str | None]]:
        """The surfaces a block is drawn on, nearest first, a level or slanted one before a wall: (key, surface, where
        along it, and for a wall the side it stands on, right when the block is on its left)."""
        out = []
        for surface in surfaces:
            t, distance, side = surface["line"].locate(shape.centre)
            if not (-0.05 <= t <= 1.05 and distance <= 0.5 * shape.size + NEAR):
                continue
            if surface["wall"]:
                out.append(((True, distance), surface, t, "right" if side < 0 else "left"))
            elif side < 0:
                out.append(((False, distance), surface, t, None))
        return sorted(out, key=lambda item: item[0])

    def under(shape: Shape) -> Shape | None:
        return next((other for other in shapes if other is not shape and abs(shape.bottom - other.top) < NEAR
                     and shape.left < other.right and other.left < shape.right and shape.centre[1] < other.centre[1]), None)

    def wall_of(shape: Shape) -> tuple[dict, str] | None:
        return next(((surface, way) for _, surface, _, way in reach(shape) if surface["wall"]), None)

    for shape in shapes:
        label = label_of[id(shape)]
        below = under(shape)
        if below is not None:
            # A box drawn on a box that rests against a wall, and against that wall too, rests on the wall above it.
            mine, theirs = wall_of(shape), wall_of(below)
            against = theirs is not None and reach(below)[0][1] is theirs[0]
            if not (against and mine is not None and mine[0] is theirs[0] and mine[1] == theirs[1]):
                on_block[label] = label_of[id(below)]
                continue
        for _, surface, t, way in reach(shape):
            if surface["wall"]:
                if surface["side"] not in (None, way):
                    continue  # the wall's blocks are on its other side
                surface["side"] = surface["risesTo"] = way
            on[label] = surface["id"]
            surface["blocks"].append((t, label))
            break
    for shape in shapes:
        label = label_of[id(shape)]
        if label in on or label in on_block:
            continue
        # A box pressed against a box that rests against a wall, on the side away from the wall, sits on it.
        for other in shapes:
            base = label_of[id(other)]
            wall = next((s for s in surfaces if s["wall"] and s["id"] == on.get(base)), None)
            if wall is None or base in on_block or not (shape.top < other.bottom and other.top < shape.bottom):
                continue
            gap = other.left - shape.right if wall["side"] == "right" else shape.left - other.right
            if abs(gap) < NEAR:
                on_block[label] = base
                break
    def run_ends(surface: dict) -> tuple[Point, Point]:
        line = surface["line"]
        return (line.end, line.start) if surface["wall"] and surface["risesTo"] == "left" else (line.start, line.end)

    for index, surface in enumerate(surfaces):
        start, previous = run_ends(surface)[0], run_ends(surfaces[index - 1])[1] if index else None
        surface["joins"] = previous is not None and hypot(start[0] - previous[0], start[1] - previous[1]) < 2 * NEAR
    for base in set(on_block.values()):
        if base in on_block:  # three blocks stacked: the top one comes off
            top = next(label for label, under in on_block.items() if under == base)
            del on_block[top]
            notes.append(SketchNote(kind="left out", about=None, text=f"AnySics stacks two blocks at most, so block {top} is left out."))
            label_of = {key: value for key, value in label_of.items() if value != top}
    labels = [label for label in LABELS if label in label_of.values()]
    in_air = [label for label in labels if label not in on and label not in on_block]

    shape_of = {label_of[id(shape)]: shape for shape in shapes if id(shape) in label_of}
    mass: dict[str, float] = {}
    # A mass typed in or right beside a pulley's circle, nearer to it than to any block, is the pulley's own.
    wheels = sorted(reading.pulleys, key=lambda shape: shape.centre[0])[:3]
    wheel_mass: dict[int, float] = {}
    for where, kind, value in values:
        if kind != "mass":
            continue
        target = _nearest(where, {label: shape_of[label].centre for label in labels})
        wheel = min(wheels, key=lambda shape: hypot(shape.centre[0] - where[0], shape.centre[1] - where[1]), default=None)
        reach = hypot(wheel.centre[0] - where[0], wheel.centre[1] - where[1]) if wheel is not None else float("inf")
        if wheel is not None and reach <= wheel.size / 2 + NEAR and (
                target is None or reach < hypot(shape_of[target].centre[0] - where[0], shape_of[target].centre[1] - where[1])):
            wheel_mass[id(wheel)] = value
        elif target:
            mass[target] = value
    if caption_wheel and len(wheels) == 1:
        wheel_mass.setdefault(id(wheels[0]), caption_wheel)
    masses = iter(_masses(words))
    for label in labels:
        if label not in mass:
            mass[label] = next(masses, None)
            if mass[label] is None:
                mass[label] = 2.0
                notes.append(SketchNote(kind="assumed", about=label, text=f"No mass is given, so {label} is 2 kg."))
    mu_s, mu_k = _friction(words)
    friction = {}
    for where, kind, value in values:
        if kind == "mu" and (target := _nearest(where, {s["id"]: s["line"].at(0.5) for s in surfaces})):
            friction[target] = value

    # Pulleys: at the end of a surface they sit by, else on the ceiling.
    pulleys, ropes, tied, pulley_centre = [], [], set(), {}
    for pulley in wheels:
        pid, centre = f"p{len(pulleys) + 1}", pulley.centre
        pulley_centre[pid] = centre
        mount = None
        for surface in surfaces:
            line = surface["line"]
            for point, side in ((line.start, "left"), (line.end, "right")):
                distance = hypot(point[0] - centre[0], point[1] - centre[1])
                if distance <= pulley.size / 2 + 2 * NEAR and (mount is None or distance < mount[0]):
                    end = side if not surface["angleDeg"] else ("top" if point == line.high() else "bottom")
                    mount = (distance, surface, end, point)
        hanging = sorted((label for label in in_air if label not in tied and shape_of[label].top > centre[1]
                          and _beside(shape_of[label], centre[0]) < 160),
                         key=lambda label: _beside(shape_of[label], centre[0]))
        # A rope drawn from block to block over this pulley says which two blocks it joins (one on a surface first).
        drawn_rope = next(([label_of[id(a)], label_of[id(b)]] for a, b, over in reading.ropes if over is pulley
                           and id(a) in label_of and id(b) in label_of and not {label_of[id(a)], label_of[id(b)]} & tied), None)
        if drawn_rope is not None:
            drawn_rope.sort(key=lambda label: label not in on)
        if mount is not None:
            _, surface, end, point = mount
            # The block on this surface nearest the pulley, or on the surface meeting it there, takes the rope.
            candidates = sorted((label for label in on if label not in tied), key=lambda label: hypot(shape_of[label].centre[0] - point[0], shape_of[label].centre[1] - point[1]))
            first = candidates[0] if candidates else None
            if drawn_rope is not None:
                first, second = drawn_rope
            elif first is not None and hanging:
                second = hanging[0]
            elif first is not None:
                others = [label for label in candidates[1:] if on[label] != on[first]]
                second = others[0] if others else None
            else:
                second = None
            pulleys.append(SketchPulley(id=pid, surface=surface["id"], end=end, massKg=wheel_mass.get(id(pulley), 0.0)))
            if first and second:
                ropes.append(SketchRope(id=f"r{len(ropes) + 1}", blocks=[first, second], pulley=pid))
                tied |= {first, second}
        else:
            pulleys.append(SketchPulley(id=pid, surface=None, end=None, massKg=wheel_mass.get(id(pulley), 0.0)))
            left = [label for label in hanging if shape_of[label].centre[0] <= centre[0]]
            right = [label for label in hanging if shape_of[label].centre[0] > centre[0]]
            if drawn_rope is not None:
                ropes.append(SketchRope(id=f"r{len(ropes) + 1}", blocks=drawn_rope, pulley=pid))
                tied |= set(drawn_rope)
            elif left and right:
                ropes.append(SketchRope(id=f"r{len(ropes) + 1}", blocks=[left[0], right[0]], pulley=pid))
                tied |= {left[0], right[0]}
    if len(reading.pulleys) > 3:
        notes.append(SketchNote(kind="left out", about=None, text="AnySics draws three pulleys at most, so the rest are left out."))
    used = {rope.pulley for rope in ropes}
    for pulley in pulleys:
        if pulley.id not in used:
            notes.append(SketchNote(kind="left out", about=None, text="A pulley had no two blocks to join, so it is left out."))
    pulleys = [pulley for pulley in pulleys if pulley.id in used]

    # Pushes: an arrow from (or onto) a block, straight down from the middle being its weight.
    pushes = []
    force = _first(NUMBER + r"\s*(?:n|newtons?)\b(?!\s*/)", words)
    arrow_force = {}
    for where, kind, value in values:
        if kind == "force" and reading.arrows:
            arrow_force[_nearest(where, {i: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for i, (a, b) in enumerate(reading.arrows)})] = value
    def owner_at(point: Point) -> str | None:
        """The block nearest the point, of those it is near (two blocks drawn close together are both near it)."""
        close = [(shape_of[label].distance(point), label) for label in labels if shape_of[label].near(point)]
        return min(close)[1] if close else None

    def post_end(owner: str, far: Point) -> str | None:
        """The end of its block's surface a line from the block reaches, as an anchor, when it reaches one."""
        surface = next((item for item in surfaces if item["id"] == on.get(owner)), None)
        if surface is None:
            return None
        line = surface["line"]
        for point, first in ((line.start, True), (line.end, False)):
            if hypot(point[0] - far[0], point[1] - far[1]) <= NEAR:
                if surface["wall"]:
                    return "bottom" if first else "top"  # a wall's line runs from its foot up
                if not surface["angleDeg"]:
                    return "left" if first else "right"
                return "top" if point == line.high() else "bottom"
        return None

    def ceiling_above(owner: str, far: Point) -> bool:
        """Whether a line from a block in the air goes up to a level line above it (the ceiling), or to where the
        caption puts one."""
        shape = shape_of[owner]
        if far[1] >= shape.top or abs(far[0] - shape.centre[0]) > shape.size:
            return False
        level = [item["line"].locate(far) for item in surfaces if not item["angleDeg"] and not item["blocks"]]
        return "ceiling" in words or any(-0.05 <= t <= 1.05 and distance <= NEAR for t, distance, _ in level)

    # A line from a block to an end of its surface, or up to the ceiling, is a rope tied there.
    tethers, tether_ends = [], {}
    for number, (tail, tip) in enumerate(reading.arrows):
        owner = owner_at(tail) or owner_at(tip)
        if owner is None:
            continue
        far = tip if owner_at(tail) == owner else tail
        anchor = post_end(owner, far) if owner in on else "ceiling" if owner in in_air and owner not in tied and ceiling_above(owner, far) else None
        if anchor is None or any(t.block == owner for t in tethers) or any(p.surface == on.get(owner) and p.end == anchor for p in pulleys):
            continue
        tethers.append(SketchTether(id=f"t{len(tethers) + 1}", block=owner, anchor=anchor))
        tether_ends[tethers[-1].id] = (far, shape_of[owner].centre)
        tied.add(owner)
    taken = {number for number, (tail, tip) in enumerate(reading.arrows)
             if any(far in (tail, tip) for far, _ in tether_ends.values())}

    for number, (tail, tip) in enumerate(reading.arrows):
        owner = owner_at(tail) or owner_at(tip)
        if owner is None or number in taken:
            continue
        angle = _snap(degrees(atan2(-(tip[1] - tail[1]), tip[0] - tail[0])) % 360) % 360
        if abs(angle - 270) <= 10 and abs(tail[0] - shape_of[owner].centre[0]) < shape_of[owner].size / 3:
            notes.append(SketchNote(kind="left out", about=owner, text="AnySics works out the weight itself."))
            continue
        if any(push.block == owner for push in pushes):
            notes.append(SketchNote(kind="left out", about=owner, text=f"AnySics draws one push per block, so {owner} keeps the first."))
            continue
        if owner in in_air and owner not in tied:
            angle = 90.0 if sin(radians(angle)) >= 0 else 270.0
        magnitude = arrow_force.get(number, force if force is not None and not pushes else None)
        pushes.append(SketchPush(id=f"f{len(pushes) + 1}", block=owner, magnitudeN=magnitude if magnitude is not None else 10.0, angleDeg=angle))
        if magnitude is None:
            notes.append(SketchNote(kind="assumed", about=f"f{len(pushes)}", text=f"No force is given, so the push on {owner} is 10 N."))

    # A spring: one, on a single block with no rope.
    springs = []
    typed_k = next((value for _, kind, value in values if kind == "k"), None)
    k = typed_k or _first(NUMBER + r"\s*(?:n\s*/\s*m|newtons? per met(?:er|re))", words) or 50.0
    for a, b in reading.springs[:1]:
        owner = next((label for label in labels if shape_of[label].near(a) or shape_of[label].near(b)), None)
        if owner is None or owner in tied or owner in on_block or len(labels) != 1:
            notes.append(SketchNote(kind="left out", about=None, text="AnySics draws a spring only on a single block with no rope."))
            continue
        other = b if shape_of[owner].near(a) else a
        if owner in on:
            surface = next(s for s in surfaces if s["id"] == on[owner])
            t, _, _ = surface["line"].locate(other)
            left_end = t < surface["line"].locate(shape_of[owner].centre)[0]
            if surface["wall"]:
                anchor = "bottom" if left_end else "top"  # a wall's line runs from its foot up
            else:
                anchor = ("left" if left_end else "right") if not surface["angleDeg"] else (
                    "top" if (surface["risesTo"] == "left") == left_end else "bottom")
        else:
            anchor = "ceiling"
        springs.append(SketchSpring(id="k1", block=owner, kNPerM=k, anchor=anchor, restM=None, stretchM=0.0))
        if typed_k is None and "n/m" not in words and "per met" not in words:
            notes.append(SketchNote(kind="assumed", about="k1", text="No stiffness is given, so k is 50 N/m."))

    # Blocks side by side on a surface that nearly touch press on each other.
    touching = []
    for surface in surfaces:
        order = [label for _, label in sorted(surface["blocks"])]
        surface["order"] = order
        for first, second in zip(order, order[1:]):
            a, b = shape_of[first], shape_of[second]
            gap = a.top - b.bottom if surface["wall"] else b.left - a.right  # on a wall, from the foot up
            if gap < NEAR and not any(set(rope.blocks) == {first, second} for rope in ropes):
                touching.append(SketchTouch(blocks=[first, second]))
    for label in in_air:
        if label not in tied and not any(spring.block == label for spring in springs):
            notes.append(SketchNote(kind="assumed", about=label, text=f"Nothing holds {label}, so it falls freely."))

    # A circle drawn with no mark is a ball, unless the caption names one other round thing (a wheel, a hoop).
    # Beside a pulley, a disc or a wheel the caption names is the pulley itself.
    round_words = {**ROUND_WORDS, "cylinder": r"\bcylinders?\b"} if "pulley" in (caption or "").lower() else ROUND_WORDS
    named = [kind for kind, pattern in round_words.items() if re.search(pattern, words)]
    form = {label: shape_of[label].form for label in labels}
    for label in labels:
        if form[label] == "ball" and len(named) == 1:
            form[label] = named[0]
        elif form[label] == "car":
            notes.append(SketchNote(kind="assumed", about=label, text=f"The shape {label} on two wheels is read as a car."))
        elif form[label] == "ball" and not named:
            notes.append(SketchNote(kind="assumed", about=label, text=f"The circle {label} on the line is read as a ball."))
    blocks = [SketchBlock(label=label, massKg=mass[label], on=on.get(label), onBlock=on_block.get(label),
                          muS=(mu_s or 0.0) if label in on_block else None, muK=(mu_k or 0.0) if label in on_block else None, shape=form[label])
              for label in labels]
    # A surface is drawn when something is on it or a pulley sits at its end, and so is a slope or ground that runs on
    # from one that is (the ramp a car drives up).
    shown = {s["id"] for s in surfaces if s["order"] or any(p.surface == s["id"] for p in pulleys)}
    for _ in surfaces:
        for index, s in enumerate(surfaces):
            after = surfaces[index + 1] if index + 1 < len(surfaces) else None
            if s["joins"] and surfaces[index - 1]["id"] in shown or after is not None and after["joins"] and after["id"] in shown:
                shown.add(s["id"])
    sketch_surfaces = [SketchSurface(id=s["id"], angleDeg=s["angleDeg"], risesTo=s["risesTo"], muS=friction.get(s["id"], mu_s or 0.0), muK=friction.get(s["id"], mu_k or 0.0),
                                     blocks=s["order"], joinsPrevious=s["joins"]) for s in surfaces if s["id"] in shown]
    kept = {s.id for s in sketch_surfaces}
    renumber = {old: f"s{i + 1}" for i, old in enumerate(s.id for s in sketch_surfaces)}
    for surface in sketch_surfaces:
        surface.id = renumber[surface.id]
    for block in blocks:
        block.on = renumber.get(block.on) if block.on else None
    for pulley in pulleys:
        pulley.surface = renumber.get(pulley.surface) if pulley.surface in kept else None
    for note in notes:
        if note.about in renumber:
            note.about = renumber[note.about]
        elif note.about and note.about.startswith("s") and note.about not in kept:
            note.about = None
    point = lambda where: DrawnPoint(x=round(where[0], 1), y=round(where[1], 1))  # noqa: E731
    drawn = [DrawnPlace(of=renumber[s["id"]], points=[point(s["line"].start), point(s["line"].end)]) for s in surfaces if s["id"] in renumber]
    drawn += [DrawnPlace(of=label, points=[point(shape_of[label].centre)]) for label in labels]
    drawn += [DrawnPlace(of=pulley.id, points=[point(pulley_centre[pulley.id])]) for pulley in pulleys]
    drawn += [DrawnPlace(of=tether_id, points=[point(far), point(near)]) for tether_id, (far, near) in tether_ends.items()]
    return DrawnSketch(startsFrom="nothing", drawable=True, reason=None, g=9.8, surfaces=sketch_surfaces, blocks=blocks, pulleys=pulleys,
                       ropes=ropes, touching=touching, pushes=pushes, springs=springs, tethers=tethers, notes=notes, drawn=drawn)
