import { describe, expect, it } from "vitest";
import { agentChoicePoints, layoutFlags } from "./flagLayout";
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
