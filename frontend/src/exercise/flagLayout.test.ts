import { describe, expect, it } from "vitest";
import { agentChoicePoints, crowdedStudentSymbols, layoutFlags, magnitudeChipPlacement, referenceArrows, referenceMatches, momentChipPlacement, crosses } from "./flagLayout";
import { presets } from "../scene/presets";
import type { Analysis, StudentForce } from "../analyze/api";
import type { FlagArrow, FlagBody } from "./flagLayout";

const bodies: FlagBody[] = [
  { id: "A", x: 350, y: 280, halfSize: 40, rotationDeg: -30 },
  { id: "B", x: 590, y: 380, halfSize: 40, rotationDeg: 0 },
];
const arrows: FlagArrow[] = [
  { id: "a", start: { x: 390, y: 260 }, tip: { x: 460, y: 220 }, angleDeg: 30 },
  { id: "b", start: { x: 390, y: 260 }, tip: { x: 460, y: 220 }, angleDeg: 30 },
  { id: "c", start: { x: 590, y: 420 }, tip: { x: 590, y: 500 }, angleDeg: 270 },
];
const flags = [
  { key: "A:missing", bodyId: "A", studentForceId: null },
  { key: "A:extra:a", bodyId: "A", studentForceId: "a" },
  { key: "A:extra:b", bodyId: "A", studentForceId: "b" },
  { key: "B:missing", bodyId: "B", studentForceId: null },
  { key: "B:extra:c", bodyId: "B", studentForceId: "c" },
];

describe("layoutFlags", () => {
  for (const width of [768, 1280]) it(`keeps targets separated, clear of bodies and arrows, and inside ${width}px`, () => {
    const points = layoutFlags(flags, bodies, arrows, { width, height: 600 });
    expect(points).toHaveLength(flags.length);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(22);
      expect(point.x).toBeLessThanOrEqual(width - 22);
      expect(point.y).toBeGreaterThanOrEqual(22);
      expect(point.y).toBeLessThanOrEqual(578);
      for (const other of points.filter((other) => other.key !== point.key)) expect(Math.hypot(point.x - other.x, point.y - other.y)).toBeGreaterThanOrEqual(40);
      const anchor = flags.find(({ key }) => key === point.key)!;
      for (const body of bodies) {
        const angle = body.rotationDeg * Math.PI / 180, dx = point.x - body.x, dy = point.y - body.y;
        const x = dx * Math.cos(angle) + dy * Math.sin(angle), y = -dx * Math.sin(angle) + dy * Math.cos(angle);
        const minGap = !anchor.studentForceId && anchor.bodyId === body.id ? 12 : 22;
        expect(Math.hypot(Math.max(0, Math.abs(x) - body.halfSize), Math.max(0, Math.abs(y) - body.halfSize))).toBeGreaterThanOrEqual(minGap);
      }
      for (const arrow of arrows) {
        expect(Math.hypot(point.x - arrow.tip.x, point.y - arrow.tip.y)).toBeGreaterThanOrEqual(28);
        const dx = arrow.tip.x - arrow.start.x, dy = arrow.tip.y - arrow.start.y;
        const t = Math.max(0, Math.min(1, ((point.x - arrow.start.x) * dx + (point.y - arrow.start.y) * dy) / (dx * dx + dy * dy)));
        expect(Math.hypot(point.x - arrow.start.x - dx * t, point.y - arrow.start.y - dy * t)).toBeGreaterThanOrEqual(28);
      }
    }
    expect(points.find(({ key }) => key === "A:missing")!.y).toBeLessThan(bodies[0].y);
  });

  it("keeps every mark off drawn lines such as a slope or a rope", () => {
    const size = { width: 1280, height: 600 }, free = layoutFlags(flags, bodies, arrows, size);
    const segments = free.map((point) => ({ from: { x: point.x - 60, y: point.y + 30 }, to: { x: point.x + 60, y: point.y - 30 } }));
    for (const point of layoutFlags(flags, bodies, arrows, size, [], [], segments)) for (const { from, to } of segments) {
      const dx = to.x - from.x, dy = to.y - from.y, t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy)));
      expect(Math.hypot(point.x - from.x - dx * t, point.y - from.y - dy * t)).toBeGreaterThanOrEqual(26);
    }
  });

  it("never puts a drawn line between a mark and the arrowhead it judges", () => {
    const size = { width: 1280, height: 600 }, free = layoutFlags(flags, bodies, arrows, size);
    // A wall just past each arrow-anchored mark's natural spot, between it and its arrowhead.
    const segments = free.flatMap((point) => {
      const tip = arrows.find(({ id }) => id === flags.find(({ key }) => key === point.key)?.studentForceId)?.tip;
      if (!tip) return [];
      const mid = { x: (point.x + tip.x) / 2, y: (point.y + tip.y) / 2 }, dx = point.y - tip.y, dy = tip.x - point.x, n = Math.hypot(dx, dy) || 1;
      return [{ from: { x: mid.x - dx / n * 30, y: mid.y - dy / n * 30 }, to: { x: mid.x + dx / n * 30, y: mid.y + dy / n * 30 } }];
    });
    expect(segments.length).toBeGreaterThan(0);
    const side = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    for (const point of layoutFlags(flags, bodies, arrows, size, [], [], segments)) {
      const tip = arrows.find(({ id }) => id === flags.find(({ key }) => key === point.key)?.studentForceId)?.tip;
      if (tip) for (const { from, to } of segments) expect(side(point, tip, from) * side(point, tip, to) < 0 && side(from, to, point) * side(from, to, tip) < 0).toBe(false);
    }
  });

  it("retains surviving positions after findings are removed or reordered", () => {
    const size = { width: 768, height: 600 }, original = layoutFlags(flags, bodies, arrows, size);
    const remaining = flags.slice(1).reverse();
    const previous = original.map((point) => ({ ...point, exiting: true, steps: 5 }));
    expect(layoutFlags(remaining, bodies, arrows, size, previous)).toEqual(remaining.map(({ key }) => original.find((point) => point.key === key)));
  });

  it("nudges a flag near a canvas corner around the body", () => {
    const points = layoutFlags([{ key: "edge", bodyId: "edge", studentForceId: null }], [{ id: "edge", x: 24, y: 24, halfSize: 28, rotationDeg: 0 }], [], { width: 768, height: 600 });
    expect(points).toHaveLength(1);
    expect(points[0].x).toBeGreaterThanOrEqual(22);
    expect(points[0].y).toBeGreaterThanOrEqual(22);
    expect(Math.hypot(Math.max(0, Math.abs(points[0].x - 24) - 28), Math.max(0, Math.abs(points[0].y - 24) - 28))).toBeGreaterThanOrEqual(12);
  });

  it("anchors a missing-forces flag 14px outside the corner farthest from its block's arrows", () => {
    const slopeBlock: FlagBody = { id: "A", x: 360, y: 280, halfSize: 34, rotationDeg: -30 };
    const slopeArrows: FlagArrow[] = [
      // Normal (120°), friction (30°), gravity (270°), and applied (0°) on block A.
      { id: "n", bodyId: "A", start: { x: 343, y: 251 }, tip: { x: 303, y: 181 }, angleDeg: 120 },
      { id: "f", bodyId: "A", start: { x: 389, y: 263 }, tip: { x: 459, y: 223 }, angleDeg: 30 },
      { id: "mg", bodyId: "A", start: { x: 360, y: 319 }, tip: { x: 360, y: 399 }, angleDeg: 270 },
      { id: "F", bodyId: "A", start: { x: 399, y: 280 }, tip: { x: 479, y: 280 }, angleDeg: 0 },
      // An arrow on another block should not affect which corner block A picks.
      { id: "other", bodyId: "B", start: { x: 260, y: 260 }, tip: { x: 200, y: 260 }, angleDeg: 180 },
    ];
    const [point] = layoutFlags([{ key: "A:missing", bodyId: "A", studentForceId: null }], [slopeBlock], slopeArrows, { width: 1280, height: 720 });
    const rad = slopeBlock.rotationDeg * Math.PI / 180, dx = point.x - slopeBlock.x, dy = point.y - slopeBlock.y;
    const lx = dx * Math.cos(rad) + dy * Math.sin(rad), ly = -dx * Math.sin(rad) + dy * Math.cos(rad);
    // Sits at the block's upper-left corner, 14px radially outward from the corner and well clear of N's arrowhead.
    expect(Math.hypot(Math.max(0, Math.abs(lx) - slopeBlock.halfSize), Math.max(0, Math.abs(ly) - slopeBlock.halfSize))).toBeCloseTo(14, 1);
    expect(lx).toBeLessThan(0);
    expect(ly).toBeLessThan(0);
    expect(Math.hypot(point.x - slopeArrows[0].tip.x, point.y - slopeArrows[0].tip.y)).toBeGreaterThanOrEqual(40);
  });

  it("keeps a corner-anchored missing-forces flag at the usual distance from other blocks and falls back when corners are blocked", () => {
    const a: FlagBody = { id: "A", x: 300, y: 300, halfSize: 30, rotationDeg: 0 };
    const b: FlagBody = { id: "B", x: 372, y: 260, halfSize: 30, rotationDeg: 0 };
    const [point] = layoutFlags([{ key: "A:missing", bodyId: "A", studentForceId: null }], [a, b], [], { width: 768, height: 600 });
    // Top-right corner of A would intrude on B, so another clear corner is picked while keeping >= 24px from B.
    expect(Math.hypot(Math.max(0, Math.abs(point.x - b.x) - b.halfSize), Math.max(0, Math.abs(point.y - b.y) - b.halfSize))).toBeGreaterThanOrEqual(24);
    expect(Math.hypot(Math.max(0, Math.abs(point.x - a.x) - a.halfSize), Math.max(0, Math.abs(point.y - a.y) - a.halfSize))).toBeCloseTo(14, 1);

    // Block all four corners with gizmo obstacles: falls back to the spiral search.
    const reach = a.halfSize + 14 / Math.SQRT2;
    const obstacles = [[1, -1], [-1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: a.x + sx * reach, y: a.y + sy * reach, radius: 32 }));
    const [fallback] = layoutFlags([{ key: "A:missing", bodyId: "A", studentForceId: null }], [a], [], { width: 768, height: 600 }, [], obstacles);
    expect(fallback).toBeDefined();
    for (const obstacle of obstacles) expect(Math.hypot(fallback.x - obstacle.x, fallback.y - obstacle.y)).toBeGreaterThanOrEqual(54);
  });

  it("keeps flag targets outside round gizmo obstacles", () => {
    const point = layoutFlags([{ key: "missing", bodyId: "A", studentForceId: null }], [bodies[0]], [], { width: 768, height: 600 }, [], [{ x: 350, y: 120, radius: 32 }])[0];
    expect(Math.hypot(point.x - 350, point.y - 120)).toBeGreaterThanOrEqual(54);
  });

  it("gives flags first choice of position when laid out alongside correct check marks", () => {
    const flagOnly = layoutFlags([{ key: "A:extra:a", bodyId: "A", studentForceId: "a" }], bodies, arrows, { width: 768, height: 600 });
    const together = layoutFlags(
      [{ key: "A:extra:a", bodyId: "A", studentForceId: "a" }, { key: "correct:b", bodyId: "A", studentForceId: "b" }],
      bodies, arrows, { width: 768, height: 600 },
    );
    expect(together).toHaveLength(2);
    expect(together.find(({ key }) => key === "A:extra:a")).toEqual(flagOnly[0]);
    const check = together.find(({ key }) => key === "correct:b")!;
    expect(Math.hypot(check.x - flagOnly[0].x, check.y - flagOnly[0].y)).toBeGreaterThanOrEqual(44);
  });

  it("sets a 22px check mark closer to its arrowhead than a 44px flag, clear of the arrow and of a flag", () => {
    const size = { width: 768, height: 600 }, tip = arrows[2].tip, far = (point: { x: number; y: number }) => Math.hypot(point.x - tip.x, point.y - tip.y);
    const [flag] = layoutFlags([{ key: "B:extra:c", bodyId: "B", studentForceId: "c" }], bodies, arrows, size);
    const [check] = layoutFlags([{ key: "correct:c", bodyId: "B", studentForceId: "c", half: 11 }], bodies, arrows, size);
    expect(far(check)).toBeLessThan(far(flag));
    expect(far(check)).toBeLessThanOrEqual(26);
    expect(far(check)).toBeGreaterThanOrEqual(17);
    const label = { x: tip.x, y: tip.y + 10, width: 20, height: 20 }, labelled = arrows.map((arrow) => arrow.id === "c" ? { ...arrow, label } : arrow);
    const [beside] = layoutFlags([{ key: "correct:c", bodyId: "B", studentForceId: "c", half: 11 }], bodies, labelled, size);
    expect(Math.hypot(Math.max(0, label.x - beside.x, beside.x - label.x - label.width), Math.max(0, label.y - beside.y, beside.y - label.y - label.height))).toBeGreaterThanOrEqual(13);
    const both = layoutFlags([{ key: "A:extra:a", bodyId: "A", studentForceId: "a" }, { key: "correct:b", bodyId: "A", studentForceId: "b", half: 11 }], bodies, arrows, size);
    expect(Math.hypot(both[0].x - both[1].x, both[0].y - both[1].y)).toBeGreaterThanOrEqual(33);
  });
});

it("keeps the agent arc's targets separate at canvas edges", () => {
  for (const tip of [{ x: 740, y: 40 }, { x: 20, y: 550 }]) {
    const points = agentChoicePoints(tip, { x: 384, y: 300 }, 4, { width: 768, height: 600 });
    for (const [index, point] of points.entries()) {
      expect(point.x).toBeGreaterThanOrEqual(26);
      expect(point.x).toBeLessThanOrEqual(742);
      expect(point.y).toBeGreaterThanOrEqual(26);
      expect(point.y).toBeLessThanOrEqual(490);
      for (const other of points.slice(index + 1)) expect(Math.hypot(point.x - other.x, point.y - other.y)).toBeGreaterThanOrEqual(44);
    }
  }
});

describe("a mark on the acceleration arrow (a)", () => {
  // Block A, and its `a` drawn up and to the right of it, pointing back left: its head is the end nearer the block.
  const block: FlagBody = { id: "A", x: 300, y: 300, halfSize: 40, rotationDeg: 0 };
  const accel: FlagArrow = { id: "acc", bodyId: "A", start: { x: 424, y: 240 }, tip: { x: 380, y: 240 }, angleDeg: 180, mark: { tie: { x: 424, y: 240 }, at: { x: 428, y: 240 } } };
  const flag = { key: "A:acceleration:misdirected:acc", bodyId: "A", studentForceId: "acc" };

  it("sits past its end further from the block, not between the arrow and the block", () => {
    expect(layoutFlags([flag], [block], [accel], { width: 800, height: 600 })).toEqual([{ key: flag.key, x: 452, y: 240 }]);
    expect(layoutFlags([{ ...flag, half: 11 }], [block], [accel], { width: 800, height: 600 })).toEqual([{ key: flag.key, x: 441, y: 240 }]);
    // Without a mark, a flag goes off the head, toward the block.
    const [offHead] = layoutFlags([flag], [block], [{ ...accel, mark: undefined }], { width: 800, height: 600 });
    expect(offHead.x).toBeLessThan(380);
  });
});

describe("magnitude chip", () => {
  const size = { width: 1280, height: 744 }, chip = (left: number, top: number, symbol: string) => ({ x: left, y: top, width: (symbol.length + 6) * 8 + 40, height: 44 });
  const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

  it.each([[270, "mg"], [0, "F"], [90, "N"], [180, "f"], [30, "T"], [120, "N"]])("sits past the %i° arrow's %s label, along the arrow", (angleDeg, symbol) => {
    const tip = { x: 640, y: 360 }, scale = 1.2, { left, top } = magnitudeChipPlacement(tip, angleDeg, scale, symbol, size);
    const radians = -angleDeg * Math.PI / 180, dx = Math.cos(radians), dy = Math.sin(radians);
    const label = { x: tip.x + dx * 15 * scale, y: tip.y + (dy * 15 - 8) * scale, width: symbol.length * 8 * scale, height: 16 * scale };
    const box = chip(left, top, symbol);
    expect(apart(box, label)).toBe(true);
    expect((box.x + box.width / 2 - tip.x) * dx + (box.y + box.height / 2 - tip.y) * dy).toBeGreaterThan(0);
  });

  it("stays inside the canvas at its edges", () => {
    for (const [tip, angleDeg] of [[{ x: 1270, y: 360 }, 0], [{ x: 640, y: 740 }, 270], [{ x: 4, y: 4 }, 135]] as const) {
      const box = chip(...Object.values(magnitudeChipPlacement(tip, angleDeg, 1, "mg", size)) as [number, number], "mg");
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.y).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width - 8);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height - 8);
    }
  });
});

describe("overlay step symbols", () => {
  const incline: Analysis = {
    supported: true, drive: 19.6, maxStaticFriction: 6.8, regime: "moving", acceleration: 2.9, tension: 20.7, motion: [], hint: "",
    forces: [
      { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "Earth", regime: null },
      { bodyId: "b1", type: "tension", magnitude: 20.7, angleDeg: 30, exertedBy: "rope", regime: null },
    ],
  };
  const scene = presets[2];

  it("hides a student symbol within 12px of the reference symbol, and only that one", () => {
    const students: StudentForce[] = [
      { id: "mg", bodyId: "b1", type: "gravity", angleDeg: 270, exertedBy: "earth" },
      { id: "N", bodyId: "b1", type: "normal", angleDeg: 120, exertedBy: "surface" },
    ];
    expect([...crowdedStudentSymbols(scene, students, incline, "b1", 1)]).toEqual(["mg"]);
  });

  it("moves the reference T label off its rope, upward", () => {
    const tension = referenceArrows(scene, incline, "b1", 1).find(({ force }) => force.type === "tension")!;
    expect(tension.labelOffset!.y).toBeLessThan(0);
    expect(Math.hypot(tension.labelOffset!.x, tension.labelOffset!.y)).toBeCloseTo(14);
    // Perpendicular to the 30° arrow, so it leaves the rope line.
    expect(tension.labelOffset!.x * Math.cos(Math.PI / 6) - tension.labelOffset!.y * Math.sin(Math.PI / 6)).toBeCloseTo(0);
  });
});

it("lets a reference arrow stand alone over the ✓ arrow it repeats (same type, within 10°)", () => {
  const reference = { forces: [{ bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "Earth", regime: null }] } as unknown as Analysis;
  const correct: StudentForce[] = [
    { id: "close", bodyId: "b1", type: "gravity", angleDeg: 262, exertedBy: "earth" },
    { id: "far", bodyId: "b1", type: "gravity", angleDeg: 250, exertedBy: "earth" },
    { id: "other", bodyId: "b2", type: "gravity", angleDeg: 270, exertedBy: "earth" },
    { id: "wrap", bodyId: "b1", type: "normal", angleDeg: 355, exertedBy: "surface" },
  ];
  expect([...referenceMatches(correct, reference, "b1")]).toEqual(["close"]);
  const wrap = { forces: [{ bodyId: "b1", type: "normal", magnitude: 1, angleDeg: 3, exertedBy: "s", regime: null }] } as unknown as Analysis;
  expect([...referenceMatches(correct, wrap, "b1")]).toEqual(["wrap"]);
});

describe("a mark on an arrow lying along a line", () => {
  it("may sit across that line, beside its own head, rather than off along a line that runs close above", () => {
    // Friction along a level surface from a block, and the x axis running 30px above and beyond it: above the arrow the
    // axis leaves no room, so the check goes below the surface, by f's head. The head rides a pixel above the line, as drawn.
    const bodies = [{ id: "a", x: 400, y: 380, halfSize: 20, rotationDeg: 0 }];
    const arrows = [{ id: "f", bodyId: "a", start: { x: 420, y: 399 }, tip: { x: 500, y: 399 }, angleDeg: 0 }];
    const segments = [{ from: { x: 100, y: 400 }, to: { x: 1100, y: 400 } }, { from: { x: 400, y: 370 }, to: { x: 700, y: 370 } }];
    const [mark] = layoutFlags([{ key: "f", bodyId: "a", studentForceId: "f", half: 11 }], bodies, arrows, { width: 1200, height: 800 }, [], [], segments);
    expect(mark.y).toBeGreaterThan(400);
    expect(Math.hypot(mark.x - 500, mark.y - 400)).toBeLessThan(60);
  });
  it("but not across either line at a corner, where the head ends one line and another starts", () => {
    // The level line ends at the head, where a slope runs down to the right; the spots above and ahead are taken.
    const bodies = [{ id: "a", x: 400, y: 380, halfSize: 20, rotationDeg: 0 }];
    const arrows = [{ id: "f", bodyId: "a", start: { x: 420, y: 399 }, tip: { x: 499, y: 399 }, angleDeg: 0 }];
    const segments = [{ from: { x: 100, y: 400 }, to: { x: 500, y: 400 } }, { from: { x: 500, y: 400 }, to: { x: 800, y: 700 } }];
    const taken = [{ x: 500, y: 330, radius: 60 }, { x: 580, y: 380, radius: 50 }];
    const [mark] = layoutFlags([{ key: "f", bodyId: "a", studentForceId: "f", half: 11 }], bodies, arrows, { width: 1200, height: 800 }, [], taken, segments);
    for (const { from, to } of segments) expect(crosses(mark, { x: 499, y: 399 }, from, to)).toBe(false);
  });
});

describe("moment chip placement", () => {
  const size = { width: 1200, height: 800 };
  const centre = (spot: { left: number; top: number }) => ({ x: spot.left + 65, y: spot.top + 22 });
  it("sits beside the middle of the shaft on its clockwise side", () => {
    // An arrow pointing right from (400, 400) to (480, 400): the chip goes below its middle.
    const right = momentChipPlacement({ x: 400, y: 400 }, { x: 480, y: 400 }, 0, size, 130);
    expect(centre(right).x).toBeCloseTo(440);
    expect(right.top).toBeGreaterThan(400);
    // An arrow pointing up: the chip goes to its right.
    const up = momentChipPlacement({ x: 400, y: 400 }, { x: 400, y: 320 }, 90, size, 130);
    expect(up.left).toBeGreaterThan(400);
    expect(centre(up).y).toBeCloseTo(360);
  });
  it("moves toward the head, then further out, to keep off another arrow; its centre stays between the arrow's ends", () => {
    // Friction up a 30° slope from (600, 420), and the weight straight down just left of its middle: the
    // middle spot would sit on the weight's shaft.
    const start = { x: 600, y: 420 }, tip = { x: 600 + 80 * Math.cos(Math.PI / 6), y: 420 - 80 * Math.sin(Math.PI / 6) };
    const weight = { from: { x: 610, y: 420 }, to: { x: 610, y: 520 }, clear: 8 };
    const free = momentChipPlacement(start, tip, 30, size, 130, [weight]);
    expect(free).not.toEqual(momentChipPlacement(start, tip, 30, size, 130));
    expect(free.left).toBeGreaterThanOrEqual(610 + 8);
    const along = ((centre(free).x - start.x) * (tip.x - start.x) + (centre(free).y - start.y) * (tip.y - start.y)) / 80;
    expect(along).toBeGreaterThanOrEqual(0);
    expect(along).toBeLessThanOrEqual(80);
  });
  it("with every spot blocked, takes the one that comes least close", () => {
    // A badge right where the middle spot's centre would be, asking for more room than any spot can give: the spot
    // furthest out (the middle, 48px further out) keeps furthest from it.
    const blocked = momentChipPlacement({ x: 400, y: 400 }, { x: 480, y: 400 }, 0, size, 130, [{ from: { x: 440, y: 436 }, to: { x: 440, y: 436 }, clear: 200 }]);
    expect(blocked.left + 65).toBeCloseTo(440);
    expect(blocked.top).toBeCloseTo(400 + 14 + 48);
  });
});
