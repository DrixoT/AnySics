import { describe, expect, it } from "vitest";
import { agentChoicePoints, crowdedStudentSymbols, layoutFlags, magnitudeChipPlacement, referenceArrows, referenceMatches } from "./flagLayout";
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
      for (const body of bodies) {
        const angle = body.rotationDeg * Math.PI / 180, dx = point.x - body.x, dy = point.y - body.y;
        const x = dx * Math.cos(angle) + dy * Math.sin(angle), y = -dx * Math.sin(angle) + dy * Math.cos(angle);
        expect(Math.hypot(Math.max(0, Math.abs(x) - body.halfSize), Math.max(0, Math.abs(y) - body.halfSize))).toBeGreaterThanOrEqual(22);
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
    expect(Math.hypot(Math.max(0, Math.abs(points[0].x - 24) - 28), Math.max(0, Math.abs(points[0].y - 24) - 28))).toBeGreaterThanOrEqual(22);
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
