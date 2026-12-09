"""The sketch pad without the AI: pen strokes read by rules into a sketch AnySics lays out and solves."""

from math import cos, pi, radians, sin

import pytest

from app.sketch import lay_out
from app.solver import solve
from app.strokes import NO_BLOCK, classify, read_strokes, written


def box(cx, cy, size=50, tilt=0.0, steps=6):
    """A hand-drawn box: its outline in many points, a little open at the end, possibly tilted."""
    half, corners = size / 2, [(-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -0.9)]
    points = []
    for (ax, ay), (bx, by) in zip(corners, corners[1:]):
        points += [(half * (ax + (bx - ax) * i / steps), half * (ay + (by - ay) * i / steps)) for i in range(steps)]
    c, s = cos(radians(tilt)), sin(radians(tilt))
    return [[cx + x * c - y * s, cy + x * s + y * c] for x, y in points]


def circle(cx, cy, r=14):
    return [[cx + r * cos(t * pi / 12), cy + r * sin(t * pi / 12)] for t in range(25)]


def line(a, b, n=12):
    return [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] for i in range(n + 1)]


def arrow(tail, tip):
    """One stroke: out to the tip, then back along one barb of the head."""
    dx, dy = tip[0] - tail[0], tip[1] - tail[1]
    return line(tail, tip) + [[tip[0] - 0.2 * dx + 0.1 * dy, tip[1] - 0.2 * dy - 0.1 * dx]]


def zigzag(a, b, teeth=6):
    points = []
    for i in range(2 * teeth + 1):
        t = i / (2 * teeth)
        x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        points.append([x + (8 if i % 2 else -8) * (0 < i < 2 * teeth), y])
    return points


def scene_of(strokes, caption=""):
    sketch = read_strokes(strokes, caption)
    drawing = lay_out(sketch)
    assert drawing.problems == []
    return sketch, drawing.scene


def incline(angle=30.0, length=400.0, start=(100.0, 450.0)):
    a = radians(angle)
    return start, (start[0] + length * cos(a), start[1] - length * sin(a))


def on_line(a, b, t, lift=30.0):
    """A point at fraction t along a to b, lifted off the line on its upper side."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    norm = (dx * dx + dy * dy) ** 0.5
    x, y = a[0] + t * dx, a[1] + t * dy
    return x + lift * dy / norm, y - lift * dx / norm


def test_shapes_are_told_apart():
    reading = classify([box(100, 100), box(300, 100, tilt=-30), circle(500, 100), line((0, 300), (400, 300))])
    assert (len(reading.blocks), len(reading.pulleys), len(reading.lines)) == (2, 1, 1)


def wobbly_circle(cx, cy, r, turns=1.1):
    """A hand-drawn circle: a little uneven, and going on past where it started."""
    steps = int(36 * turns)
    return [[cx + (r + 0.06 * r * sin(5 * t)) * cos(t), cy + (r + 0.06 * r * sin(5 * t)) * 0.92 * sin(t)]
            for t in (2 * pi * i / 36 for i in range(steps + 1))]


def rounded_box(cx, cy, size=120, corner=0.2):
    """A hand-drawn box whose corners are rounded."""
    half, radius = size / 2, corner * size / 2
    points = []
    for qx, qy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(7):
            angle = radians(start + 15 * i)
            points.append([cx + qx * (half - radius) + radius * cos(angle), cy + qy * (half - radius) + radius * sin(angle)])
    return points + points[:1]


def test_a_round_shape_of_any_size_is_a_pulley_and_a_box_with_round_corners_a_block():
    reading = classify([wobbly_circle(500, 120, 45), wobbly_circle(800, 120, 14), rounded_box(200, 300), box(400, 300, size=200, tilt=-25)])
    assert (len(reading.pulleys), len(reading.blocks)) == (2, 2)


def test_the_reading_says_where_each_element_was_drawn():
    low, high = incline(30)
    centre = on_line(low, high, 0.5)
    strokes = [line(low, high), box(*centre, tilt=-30), wobbly_circle(high[0] + 10, high[1] - 10, 30),
               box(high[0] + 24, high[1] + 160)]
    sketch = read_strokes(strokes)
    places = {place.of: [(point.x, point.y) for point in place.points] for place in sketch.drawn}
    assert set(places) == {"s1", "A", "B", "p1"}
    assert places["s1"] == [pytest.approx(low, abs=0.1), pytest.approx(high, abs=0.1)]
    assert places["A"][0] == pytest.approx(centre, abs=1)
    assert places["p1"][0] == pytest.approx((high[0] + 10, high[1] - 10), abs=4)


def test_a_rope_drawn_from_block_to_block_over_the_pulley_ties_them():
    # The hanging block is drawn well to the side of the pulley, but the rope runs to it.
    low, high = incline(30)
    centre = on_line(low, high, 0.5)
    over = [list(centre), [high[0] - 10, high[1] - 30], [high[0] + 30, high[1] - 32], [high[0] + 250, high[1] + 200]]
    strokes = [line(low, high), box(*centre, size=80, tilt=-30), wobbly_circle(high[0] + 10, high[1] - 10, 30), over,
               box(high[0] + 300, high[1] + 280, size=120)]
    sketch = read_strokes(strokes)
    assert [rope.blocks for rope in sketch.ropes] == [["A", "B"]]


def test_a_block_on_an_incline_tied_over_the_top_pulley_to_a_hanging_block():
    low, high = incline(30)
    centre = on_line(low, high, 0.5)
    strokes = [line(low, high), box(*centre, tilt=-30), circle(high[0] + 10, high[1] - 10), line(centre, high),
               box(high[0] + 24, high[1] + 160)]
    sketch, scene = scene_of(strokes, "A is 4 kg and B is 3 kg")
    assert [(s.angleDeg, s.risesTo, s.blocks) for s in sketch.surfaces] == [(30, "right", ["A"])]
    assert [(p.surface, p.end) for p in sketch.pulleys] == [("s1", "top")]
    assert [r.blocks for r in sketch.ropes] == [["A", "B"]]
    assert [b.massKg for b in sketch.blocks] == [4, 3]
    # (3 - 4 sin 30) g / 7 = 1.4 m/s²
    assert solve(scene).acceleration == pytest.approx(1.4, abs=0.01)


def test_the_caption_angle_wins_and_an_unwritten_one_is_noted():
    low, high = incline(27)
    centre = on_line(low, high, 0.5)
    sketch = read_strokes([line(low, high), box(*centre, tilt=-27)], "30 degrees")
    assert sketch.surfaces[0].angleDeg == 30
    sketch = read_strokes([line(low, high), box(*centre, tilt=-27)])
    assert sketch.surfaces[0].angleDeg == 25
    assert any(note.about == "s1" and note.kind == "assumed" for note in sketch.notes)
    assert any(note.about == "A" and "2 kg" in note.text for note in sketch.notes)


def test_a_table_block_pulled_over_the_edge_by_a_hanging_block():
    strokes = [line((100, 300), (500, 300)), box(250, 274), circle(512, 288), line((275, 274), (505, 280)), box(530, 450)]
    sketch, scene = scene_of(strokes, "2 kg, 1 kg, mu = 0.1")
    assert [(p.surface, p.end) for p in sketch.pulleys] == [("s1", "right")]
    assert sketch.surfaces[0].muK == pytest.approx(0.1)
    assert solve(scene).regime == "moving"


def test_two_blocks_over_a_ceiling_pulley():
    strokes = [circle(300, 80, 20), line((285, 85), (260, 300)), box(260, 320), box(340, 320)]
    sketch, scene = scene_of(strokes, "3 kg and 5 kg")
    assert [(p.surface, p.end) for p in sketch.pulleys] == [(None, None)]
    assert [r.blocks for r in sketch.ropes] == [["A", "B"]]
    assert solve(scene).acceleration == pytest.approx(9.8 * 2 / 8, abs=0.01)


def test_a_mass_typed_in_a_pulley_is_the_pulley_s_own():
    strokes = [circle(300, 80, 20), line((285, 85), (260, 300)), box(260, 320), box(340, 320)]
    labels = [{"text": "3 kg", "x": 220, "y": 380}, {"text": "5 kg", "x": 320, "y": 380}, {"text": "2 kg", "x": 288, "y": 82}]
    sketch = read_strokes(strokes, "", labels)
    scene = lay_out(sketch).scene
    assert [b.massKg for b in sketch.blocks] == [3, 5] and [p.massKg for p in sketch.pulleys] == [2]
    assert [p.mass for p in scene.pulleys] == [2]
    assert solve(scene).acceleration == pytest.approx(9.8 * 2 / 9, abs=0.01)


def test_a_pulley_mass_in_the_caption_goes_to_the_one_pulley_drawn():
    strokes = [circle(300, 80, 20), line((285, 85), (260, 300)), box(260, 320), box(340, 320)]
    sketch, scene = scene_of(strokes, "3 kg and 5 kg over a 2 kg pulley")
    assert [b.massKg for b in sketch.blocks] == [3, 5] and [p.massKg for p in sketch.pulleys] == [2]


def test_an_arrow_from_a_block_is_a_push_and_one_straight_down_is_its_weight():
    strokes = [line((100, 300), (500, 300)), box(250, 274), arrow((276, 274), (360, 274)), arrow((250, 274), (250, 360))]
    sketch, scene = scene_of(strokes, "5 kg pushed with 20 N")
    assert [(p.block, p.magnitudeN, p.angleDeg) for p in sketch.pushes] == [("A", 20, 0)]
    assert any("weight" in note.text for note in sketch.notes)
    assert solve(scene).acceleration == pytest.approx(4.0, abs=0.01)


def test_blocks_side_by_side_touch_and_a_block_on_a_block_sits_on_it():
    sketch, _ = scene_of([line((100, 300), (600, 300)), box(250, 274), box(301, 274), arrow((150, 274), (224, 274))])
    assert [t.blocks for t in sketch.touching] == [["A", "B"]]
    assert sketch.pushes[0].block == "A"
    sketch, _ = scene_of([line((100, 300), (600, 300)), box(300, 270, size=60), box(300, 220, size=40)])
    assert [(b.label, b.on, b.onBlock) for b in sketch.blocks] == [("A", None, "B"), ("B", "s1", None)]


def test_a_block_hanging_from_a_spring():
    sketch, scene = scene_of([zigzag((300, 60), (300, 200)), box(300, 225)], "2 kg, k = 80 N/m")
    assert [(s.block, s.anchor, s.kNPerM) for s in sketch.springs] == [("A", "ceiling", 80)]
    assert scene.springs


def test_a_drawing_without_a_block_is_not_drawn():
    sketch = read_strokes([line((0, 300), (400, 300))])
    assert not sketch.drawable and sketch.reason == NO_BLOCK
    assert not read_strokes([[[1, 2], "junk"], "nope", []]).drawable


@pytest.mark.parametrize("text, reading", [
    ("2 kg", ("mass", 2)), ("m = 3", ("mass", 3)), ("30°", ("angle", 30)), ("θ = 25", ("angle", 25)), ("μ = 0.2", ("mu", 0.2)),
    ("mu 0,3", ("mu", 0.3)), ("10 N", ("force", 10)), ("F = 12", ("force", 12)), ("k = 80 N/m", ("k", 80)), ("A", None),
])
def test_a_typed_label_gives_one_value(text, reading):
    assert written(text) == reading


def test_typed_labels_go_to_the_nearest_element_and_win_over_the_caption():
    low, high = incline(28)
    centre = on_line(low, high, 0.5)
    strokes = [line(low, high), box(*centre, tilt=-28), circle(high[0] + 10, high[1] - 10), line(centre, high),
               box(high[0] + 24, high[1] + 160)]
    labels = [{"text": "5 kg", "x": centre[0] - 20, "y": centre[1] - 50}, {"text": "1 kg", "x": high[0] + 60, "y": high[1] + 160},
              {"text": "30°", "x": low[0] + 60, "y": low[1] - 12}, {"text": "μ = 0.1", "x": low[0] + 200, "y": low[1] + 10}]
    sketch = read_strokes(strokes, "9 kg", labels)
    assert lay_out(sketch).problems == []
    assert [b.massKg for b in sketch.blocks] == [5, 1]
    assert (sketch.surfaces[0].angleDeg, sketch.surfaces[0].muK) == (30, 0.1)
    assert not any(note.kind == "assumed" for note in sketch.notes)


@pytest.mark.parametrize("side", [-1, 1])
def test_an_upright_line_is_a_wall_and_a_box_drawn_against_it_rests_on_it(side):
    # The wall drawn from its top down; the block against it, pushed into it from the other side.
    strokes = [line((400, 120), (400, 480)), box(400 + side * 26, 300), arrow((400 + side * 130, 300), (400 + side * 52, 300))]
    sketch, scene = scene_of(strokes, "2 kg, 50 N, mu = 0.5")
    assert [(s.angleDeg, s.risesTo, s.blocks) for s in sketch.surfaces] == [(90, "right" if side < 0 else "left", ["A"])]
    assert [(p.block, p.angleDeg) for p in sketch.pushes] == [("A", 0 if side < 0 else 180)]
    assert solve(scene).regime == "static"


def test_boxes_against_a_wall_one_above_the_other_touch_and_one_beside_another_sits_on_it():
    strokes = [line((400, 500), (400, 100)), box(374, 330), box(374, 279), arrow((300, 330), (348, 330))]
    sketch, scene = scene_of(strokes, "2 kg, 1 kg, 60 N, mu = 0.6")
    assert sketch.surfaces[0].blocks == ["B", "A"]  # from the foot up: A is drawn higher, so it is labelled first
    assert [t.blocks for t in sketch.touching] == [["B", "A"]]
    assert sketch.pushes[0].block == "B"  # the arrow ends at the lower box, though it comes near the upper one
    assert solve(scene).regime == "static"
    strokes = [line((400, 500), (400, 100)), box(374, 300), box(323, 300), arrow((230, 300), (297, 300))]
    sketch, scene = scene_of(strokes, "1 kg, 2 kg, 80 N, mu = 0.6")
    assert [(b.label, b.on, b.onBlock) for b in sketch.blocks] == [("A", None, "B"), ("B", "s1", None)]
    assert solve(scene).regime == "static"


def test_a_circle_resting_on_a_line_is_a_ball_and_one_at_its_end_a_pulley():
    low, high = incline(30)
    centre = on_line(low, high, 0.5, lift=28)
    strokes = [line(low, high), wobbly_circle(*centre, 28), circle(high[0] + 10, high[1] - 10), line(centre, high),
               box(high[0] + 24, high[1] + 160)]
    sketch, scene = scene_of(strokes, "A is 2 kg and B is 3 kg, mu = 0.5")
    assert [(block.label, block.shape) for block in sketch.blocks] == [("A", "ball"), ("B", "block")]
    assert [(p.surface, p.end) for p in sketch.pulleys] == [("s1", "top")]
    assert "The circle A on the line is read as a ball." in [note.text for note in sketch.notes]
    assert "rolls without slipping" in solve(scene).hint


@pytest.mark.parametrize(("marks", "caption", "shape"), [
    ([], "a wheel", "cylinder"),
    ([[[0, 0], [2, 1], [1, 2]]], "", "cylinder"),  # a dot at its middle marks a cylinder's axle
    ([[[1, 1]]], "", "cylinder"),  # even a tap of the pen
    ([circle(0, 0, 9)], "", "cylinder"),  # so does a small circle
    ([wobbly_circle(0, 0, 21)], "", "ring"),  # two circles close in size are a ring
    ([], "a hoop rolls down", "ring"),
])
def test_marks_and_words_tell_a_cylinder_or_a_ring_from_a_ball(marks, caption, shape):
    low, high = incline(20)
    cx, cy = on_line(low, high, 0.5, lift=30)
    strokes = [line(low, high), wobbly_circle(cx, cy, 30)] + [[[cx + x, cy + y] for x, y in mark] for mark in marks]
    sketch, scene = scene_of(strokes, caption)
    assert [(block.label, block.shape) for block in sketch.blocks] == [("A", shape)]
    assert scene.bodies[0].shape == shape


def test_a_line_from_a_block_to_the_top_of_its_incline_is_a_rope_tied_there():
    foot, top = incline()
    block = on_line(foot, top, 0.5)
    sketch, scene = scene_of([line(foot, top), box(*block, tilt=-30), line(on_line(foot, top, 0.58), top)], "2 kg")
    assert [(t.block, t.anchor) for t in sketch.tethers] == [("A", "top")]
    assert sketch.pushes == []
    assert [(t.bodyId, t.end) for t in scene.tethers] == [("b1", 1)]
    result = solve(scene)
    assert result.regime == "static" and result.tension == pytest.approx(9.8, abs=0.01)
    assert any(place.of == "t1" for place in sketch.drawn)


def test_a_line_from_a_block_to_the_left_end_of_a_table_ties_it_there_and_an_arrow_still_pushes():
    strokes = [line((100, 300), (500, 300)), box(300, 274), line((274, 290), (100, 300)), arrow((326, 274), (420, 274))]
    sketch, scene = scene_of(strokes, "4 kg pushed with 10 N")
    assert [(t.block, t.anchor) for t in sketch.tethers] == [("A", "left")]
    assert [(p.block, p.angleDeg) for p in sketch.pushes] == [("A", 0)]
    assert solve(scene).tension == pytest.approx(10, abs=0.01)


def test_a_line_up_from_a_hanging_block_to_a_ceiling_line_ties_it_to_the_ceiling():
    strokes = [line((200, 60), (400, 60)), box(300, 225), line((300, 200), (300, 62))]
    sketch, scene = scene_of(strokes, "3 kg")
    assert [(t.block, t.anchor) for t in sketch.tethers] == [("A", "ceiling")]
    assert sketch.surfaces == [] and sketch.pushes == []
    assert not any("falls freely" in note.text for note in sketch.notes)
    assert solve(scene).tension == pytest.approx(3 * 9.8, abs=0.01)
    # Without a ceiling, a line up from a block in the air is still a push.
    sketch, _ = scene_of([box(300, 225), arrow((300, 200), (300, 100))], "3 kg pushed up with 40 N")
    assert sketch.tethers == [] and [p.angleDeg for p in sketch.pushes] == [90]


# A drawing from a tablet, as its strokes: a truck on its wheels, a ramp, and a house with a grid on its roof.
def path(*corners, n=8):
    """A freehand stroke through the corners, `n` points to each leg."""
    points = []
    for (ax, ay), (bx, by) in zip(corners, corners[1:]):
        points += [[ax + (bx - ax) * i / n, ay + (by - ay) * i / n] for i in range(n)]
    return points + [list(corners[-1])]




TRUCK = [
    path((172, 520), (177, 457), (235, 456), (250, 412), (327, 405), (330, 462), (392, 456), (400, 510), (327, 510)),
    path((182, 517), (220, 510)),
    path((250, 510), (287, 507)),
    circle(235, 511, 16) + circle(235, 511, 16)[1:2],
    circle(306, 506, 21) + circle(306, 506, 21)[1:2],
]
RAMP = [path((432, 510), (687, 389), (690, 515), (435, 509))]
BUILDING = [path((750, 387), (760, 505), (972, 500), (972, 375), (752, 385))]
GRID = [path((747, y), (900, y)) for y in (320, 340, 360, 380)] + [path((x, 315), (x, 385)) for x in (775, 800, 820, 845, 865, 885)]
CHIMNEYS = [path((910, 375), (911, 330), (930, 327), (932, 375)), path((935, 375), (936, 327), (952, 327), (950, 375))]
DRAWING = TRUCK + RAMP + BUILDING + GRID + CHIMNEYS


def test_a_truck_a_ramp_and_a_house_on_a_tablet_read_as_a_car_a_slope_and_a_block_on_the_ground():
    sketch, scene = scene_of(DRAWING)
    assert [(b.label, b.shape, b.on, b.onBlock) for b in sketch.blocks] == [("A", "car", "s1", None), ("B", "block", "s3", None)]
    assert [(s.angleDeg, s.blocks, s.joinsPrevious) for s in sketch.surfaces] == [(0.0, ["A"], False), (25.0, [], True), (0.0, ["B"], False)]
    assert sketch.pushes == [] and sketch.pulleys == []  # the roof's grid pushes nothing, and the wheels are no pulleys
    notes = [note.text for note in sketch.notes]
    assert not any("falls freely" in text or "pulley" in text or "weight itself" in text for text in notes)
    assert "No ground is drawn, so it runs along the bottom of the drawing." in notes
    assert len(scene.surfaces) == 3
    # Laid where it was drawn, the ground on both sides of the ramp is one height.
    from app.drawn import Frame, place_as_drawn
    placed = place_as_drawn(lay_out(sketch), sketch.drawn, Frame(left=0, top=0, scale=1, width=1194, height=834)).scene
    grounds = [s for s in placed.surfaces if float(s.angleDeg) == 0]
    assert len(grounds) == 2 and grounds[0].y == grounds[1].y
    # The wheels alone, the ramp alone, the house alone: two wheels without a body are no car, nor is a lone ramp a block.
    assert [b.form for b in classify(TRUCK[3:]).blocks] == []
    assert classify(RAMP).blocks == [] and len(classify(RAMP).lines) == 1
    assert classify(BUILDING + GRID + CHIMNEYS).arrows == []


def test_a_box_on_a_triangle_rests_on_its_slope():
    a, b = (100.0, 450.0), (100.0 + 400 * cos(radians(30)), 450.0 - 400 * sin(radians(30)))
    triangle = line(a, b) + line(b, (b[0], a[1]))[1:] + line((b[0], a[1]), a)[1:-1]
    sketch, scene = scene_of([triangle, box(*on_line(a, b, 0.5), tilt=-30)], "2 kg")
    assert [(s.angleDeg, s.blocks) for s in sketch.surfaces] == [(30.0, ["A"])]
    assert solve(scene).regime == "moving"
