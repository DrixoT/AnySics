"""A sketch read from a drawing is built where the student drew it."""

import json
from math import cos, hypot, radians, sin
from pathlib import Path

import pytest

from app.drawn import END_ROOM, Frame, place_as_drawn, read_frame, spread
from app.schemas import BODY_SIZE, validate_scene
from app.sketch import DrawnPlace, DrawnPoint, Sketch, lay_out
from app.solver import solve
from app.strokes import read_strokes

DRAWINGS = Path(__file__).parent / "drawings"
HALF = BODY_SIZE / 2
# The image pixel (x, y) is the world point (100 + x / 2, 50 + y / 2).
FRAME = Frame(left=100, top=50, scale=2, width=1600, height=1000)


def sketch(**parts) -> Sketch:
    base = dict(startsFrom="nothing", drawable=True, reason=None, g=9.8, surfaces=[], blocks=[], pulleys=[], ropes=[],
                touching=[], pushes=[], springs=[], notes=[])
    return Sketch.model_validate({**base, **parts})


def surface(id="s1", angle=0, rises="right", blocks=(), joins=False, mu=0.0):
    return {"id": id, "angleDeg": angle, "risesTo": rises, "muS": mu, "muK": mu, "blocks": list(blocks), "joinsPrevious": joins}


def block(label, mass=2.0, on=None):
    return {"label": label, "massKg": mass, "on": on, "onBlock": None, "muS": None, "muK": None}


def place(of, *points):
    """A drawn place given in world points, written in the image's pixels."""
    return DrawnPlace(of=of, points=[DrawnPoint(x=(x - FRAME.left) * FRAME.scale, y=(y - FRAME.top) * FRAME.scale) for x, y in points])


def ends(item):
    angle = radians(item.angleDeg)
    return (item.x, item.y), (item.x + item.length * cos(angle), item.y - item.length * sin(angle))


def centre(scene, label):
    body = next(body for body in scene.bodies if body.label == label)
    if body.surfaceId is None:
        return body.x, body.y
    item = next(item for item in scene.surfaces if item.id == body.surfaceId)
    angle = radians(item.angleDeg)
    along = body.s * item.length
    return item.x + along * cos(angle) - HALF * sin(angle), item.y - along * sin(angle) - HALF * cos(angle)


def near(a, b, within=1.0):
    return hypot(a[0] - b[0], a[1] - b[1]) <= within


def placed(drawn_sketch: Sketch, places) -> object:
    drawing = lay_out(drawn_sketch)
    assert drawing.problems == []
    result = place_as_drawn(drawing, places, FRAME)
    assert validate_scene(result.scene) == []
    return result.scene


def test_a_frame_is_read_only_when_it_can_be_used():
    assert read_frame({"left": -20, "top": 10.5, "scale": 1.25, "width": 800, "height": 600}) == Frame(-20, 10.5, 1.25, 800, 600)
    for bad in (None, "frame", {"left": 0, "top": 0, "scale": 0, "width": 10, "height": 10}, {"left": 0, "top": 0, "scale": 1},
                {"left": "x", "top": 0, "scale": 1, "width": 10, "height": 10}, {"left": float("nan"), "top": 0, "scale": 1, "width": 10, "height": 10}):
        assert read_frame(bad) is None


def test_spread_keeps_the_order_the_gaps_and_the_ends():
    # Three blocks drawn on top of each other spread out around where they were drawn, the first two touching.
    positions = spread([300, 300, 300], [56, 80], [True, False], 60, 1000)
    assert positions[1] - positions[0] == pytest.approx(56)
    assert positions[2] - positions[1] == pytest.approx(80)
    assert sum(positions) / 3 == pytest.approx(300, abs=20)
    # Drawn past an end, they stop at it.
    assert spread([-50, 20], [100], [False], 60, 1000) == [60, 160]
    assert spread([990, 2000], [100], [False], 60, 1000) == [900, 1000]
    # Already apart, they stay where they were drawn.
    assert spread([200, 500], [80], [False], 60, 1000) == [200, 500]


def test_a_table_and_its_block_are_built_where_they_were_drawn():
    drawn = sketch(surfaces=[surface(blocks=["A"], mu=0.2)], blocks=[block("A", 4, "s1")],
                   pushes=[{"id": "f1", "block": "A", "magnitudeN": 8, "angleDeg": 0}])
    scene = placed(drawn, [place("s1", (150, 400), (650, 400)), place("A", (250, 372))])
    table = scene.surfaces[0]
    assert near(ends(table)[0], (150, 400)) and near(ends(table)[1], (650, 400))
    assert near(centre(scene, "A"), (250, 372))
    assert solve(scene).acceleration == pytest.approx(0.04, abs=0.01)


def test_a_slope_keeps_its_angle_and_sits_on_the_line_drawn_for_it():
    # Drawn at about 35 degrees, with 30 written beside it: the slope is 30 degrees, centred on the line drawn.
    a, b = (200, 500), (200 + 500 * cos(radians(35)), 500 - 500 * sin(radians(35)))
    drawn = sketch(surfaces=[surface(angle=30, blocks=["A"])], blocks=[block("A", 2, "s1")])
    scene = placed(drawn, [place("s1", a, b), place("A", ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 30))])
    slope = scene.surfaces[0]
    assert slope.angleDeg == 30 and slope.length == pytest.approx(500, abs=0.01)
    middle = ((ends(slope)[0][0] + ends(slope)[1][0]) / 2, (ends(slope)[0][1] + ends(slope)[1][1]) / 2)
    assert near(middle, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
    assert scene.bodies[0].s == pytest.approx(0.5, abs=0.06)


def test_the_pulley_sits_where_it_was_drawn_and_the_hanging_block_hangs_at_the_height_drawn():
    drawn = sketch(surfaces=[surface(angle=30, blocks=["A"])], blocks=[block("A", 2, "s1"), block("B", 3)],
                   pulleys=[{"id": "p1", "surface": "s1", "end": "top"}], ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])
    low, high = (150, 600), (150 + 520 * cos(radians(30)), 600 - 520 * sin(radians(30)))
    pulley = (high[0] + 12, high[1] - 8)
    scene = placed(drawn, [place("s1", low, high), place("A", (300, 480)), place("p1", pulley), place("B", (high[0] + 40, 520))])
    [wheel] = scene.pulleys
    assert near((wheel.x, wheel.y), pulley, 12)
    assert near(ends(scene.surfaces[0])[1], (wheel.x, wheel.y), 0.01)
    hanging = next(body for body in scene.bodies if body.label == "B")
    assert hanging.y == 520 and hanging.x > wheel.x
    assert solve(scene).acceleration == pytest.approx(3.92, abs=0.01)  # (3 - 2 sin 30) g / 5


def test_a_hanging_block_drawn_too_high_hangs_just_below_its_pulley():
    drawn = sketch(surfaces=[surface(blocks=["A"])], blocks=[block("A", 2, "s1"), block("B", 1)],
                   pulleys=[{"id": "p1", "surface": "s1", "end": "right"}], ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])
    scene = placed(drawn, [place("s1", (150, 400), (550, 400)), place("A", (300, 372)), place("B", (580, 380))])
    hanging = next(body for body in scene.bodies if body.label == "B")
    assert hanging.y >= scene.pulleys[0].y + 20 + 8 + HALF


def test_touching_blocks_keep_touching_and_others_keep_apart():
    drawn = sketch(surfaces=[surface(blocks=["A", "B", "C"])], blocks=[block("A", 1, "s1"), block("B", 1, "s1"), block("C", 1, "s1")],
                   touching=[{"blocks": ["A", "B"]}])
    # A and B drawn a little apart, C drawn over B.
    scene = placed(drawn, [place("s1", (150, 400), (750, 400)), place("A", (300, 372)), place("B", (370, 372)), place("C", (372, 372))])
    xs = {label: centre(scene, label)[0] for label in "ABC"}
    assert xs["B"] - xs["A"] == pytest.approx(BODY_SIZE, abs=0.01)
    assert xs["C"] - xs["B"] >= BODY_SIZE + 24 - 0.01


def test_a_surface_drawn_too_short_for_its_blocks_is_lengthened():
    drawn = sketch(surfaces=[surface(blocks=["A", "B"])], blocks=[block("A", 1, "s1"), block("B", 1, "s1")])
    scene = placed(drawn, [place("s1", (300, 400), (360, 400)), place("A", (310, 380)), place("B", (350, 380))])
    floor = scene.surfaces[0]
    assert floor.length >= 2 * BODY_SIZE + 24 + 2 * END_ROOM
    assert near(((ends(floor)[0][0] + ends(floor)[1][0]) / 2, floor.y), (330, 400))


def test_a_double_incline_stays_joined_with_its_pulley_at_the_peak():
    drawn = sketch(surfaces=[surface("s1", 30, "right", ["A"]), surface("s2", 45, "left", ["B"], joins=True)],
                   blocks=[block("A", 3, "s1"), block("B", 2, "s2")],
                   pulleys=[{"id": "p1", "surface": "s1", "end": "top"}], ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])
    peak = (500, 250)
    scene = placed(drawn, [place("s1", (200, 430), peak), place("s2", peak, (700, 450)), place("p1", peak),
                           place("A", (330, 330)), place("B", (600, 330))])
    left, right = scene.surfaces
    assert near(ends(left)[1], ends(right)[0], 0.02)
    assert near((scene.pulleys[0].x, scene.pulleys[0].y), ends(left)[1], 0.01)
    assert near(ends(left)[1], peak, 25)


def test_two_blocks_over_a_ceiling_pulley_hang_where_drawn():
    drawn = sketch(blocks=[block("A", 3), block("B", 2)], pulleys=[{"id": "p1", "surface": None, "end": None}],
                   ropes=[{"id": "r1", "blocks": ["A", "B"], "pulley": "p1"}])
    scene = placed(drawn, [place("p1", (500, 150)), place("A", (470, 400)), place("B", (530, 330))])
    [wheel] = scene.pulleys
    assert (wheel.x, wheel.y) == (500, 150)
    heights = {body.label: body.y for body in scene.bodies}
    assert heights == {"A": 400, "B": 330}
    assert solve(scene).acceleration == pytest.approx(1.96, abs=0.01)


def test_a_spring_keeps_its_stretch():
    drawn = sketch(surfaces=[surface(blocks=["A"])], blocks=[block("A", 1, "s1")],
                   springs=[{"id": "k1", "block": "A", "kNPerM": 50, "anchor": "left", "restM": 2, "stretchM": 0.5}])
    before = lay_out(drawn).scene
    scene = placed(drawn, [place("s1", (150, 400), (450, 400)), place("A", (420, 372))])
    stretch = lambda s: (s.bodies[0].s * s.surfaces[0].length - HALF) / 40 - s.springs[0].rest  # noqa: E731
    assert stretch(scene) == pytest.approx(stretch(before)) == pytest.approx(0.5)
    hung = sketch(blocks=[block("A", 1)], springs=[{"id": "k1", "block": "A", "kNPerM": 50, "anchor": "ceiling", "restM": 1, "stretchM": 0.2}])
    scene = placed(hung, [place("A", (400, 420))])
    body, spring = scene.bodies[0], scene.springs[0]
    assert (body.x, body.y) == (400, 420)
    assert (body.y - HALF - spring.hookY) / 40 - spring.rest == pytest.approx(0.2)


def test_without_places_the_scene_is_centred_on_the_drawing_and_unknown_places_are_ignored():
    drawn = sketch(surfaces=[surface(blocks=["A"])], blocks=[block("A", 1, "s1")])
    drawing = lay_out(drawn)
    junk = [place("s9", (0, 0), (10, 10)), place("Z", (5, 5)), DrawnPlace(of="A", points=[DrawnPoint(x=99999, y=5)])]
    scene = place_as_drawn(drawing, junk, FRAME).scene
    floor = scene.surfaces[0]
    assert near(((ends(floor)[0][0] + ends(floor)[1][0]) / 2, floor.y), FRAME.centre, 60)
    assert floor.length == drawing.scene.surfaces[0].length and validate_scene(scene) == []


@pytest.mark.parametrize("name", ["incline-pulley-1", "incline-pulley-2", "incline-pulley-3"])
def test_hand_drawings_of_a_block_tied_over_a_pulley_are_read_and_built_where_drawn(name):
    """Drawings a student made: an incline, a box on it, a circle at its top end and a box hanging from it, the rope
    drawn in one stroke from box to box over the circle."""
    page = json.loads((DRAWINGS / f"{name}.json").read_text())
    drawn = read_strokes(page["strokes"], page["text"], page["labels"])
    assert [(s.blocks, s.risesTo) for s in drawn.surfaces] == [(["A"], "right")]
    assert [(p.surface, p.end) for p in drawn.pulleys] == [("s1", "top")]
    assert [r.blocks for r in drawn.ropes] == [["A", "B"]]
    frame = Frame(left=0, top=0, scale=1, width=1600, height=1000)
    drawing = lay_out(drawn)
    scene = place_as_drawn(drawing, drawn.drawn, frame).scene
    assert validate_scene(scene) == []
    places = {item.of: [(point.x, point.y) for point in item.points] for item in drawn.drawn}
    start, end = ends(scene.surfaces[0])
    assert near(start, places["s1"][0], 25)
    assert near((scene.pulleys[0].x, scene.pulleys[0].y), places["p1"][0], 25)
    # A drawn box is bigger than a block: the block sits on the slope at the box's place along it.
    slope = scene.surfaces[0]
    ux, uy = cos(radians(slope.angleDeg)), -sin(radians(slope.angleDeg))
    (cx, cy), (dx, dy) = centre(scene, "A"), places["A"][0]
    assert abs((cx - dx) * ux + (cy - dy) * uy) < 25
    assert next(body for body in scene.bodies if body.label == "B").y == pytest.approx(places["B"][0][1])
    assert solve(scene).supported


@pytest.mark.parametrize("rises", ["right", "left"])
def test_a_wall_is_built_on_the_line_drawn_for_it_whichever_end_was_drawn_first(rises):
    drawn = sketch(surfaces=[surface(angle=90, rises=rises, blocks=["A"], mu=0.5)], blocks=[block("A", 2, "s1")],
                   pushes=[{"id": "f1", "block": "A", "magnitudeN": 50, "angleDeg": 0 if rises == "right" else 180}])
    side = -1 if rises == "right" else 1  # the block's side of the wall
    for line in [((400, 150), (400, 500)), ((400, 500), (400, 150))]:
        scene = placed(drawn, [place("s1", *line), place("A", (400 + side * HALF, 260))])
        wall = scene.surfaces[0]
        assert sorted([ends(wall)[0][1], ends(wall)[1][1]]) == pytest.approx([150, 500], abs=1)
        assert ends(wall)[0][0] == pytest.approx(400, abs=1)
        assert near(centre(scene, "A"), (400 + side * HALF, 260))
        assert solve(scene).regime == "static"
