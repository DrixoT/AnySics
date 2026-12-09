import { describe, expect, it } from "vitest";
import { GIZMO_OFFSET, PANEL, gizmoSpots, workingDock } from "./axesLayout";

const size = { width: 1000, height: 700 };
const block = (id: string, x: number, y: number) => ({ id, x, y, halfSize: 28, rotationDeg: 0 });
const reach = 28 + GIZMO_OFFSET;

describe("axes gizmo layout", () => {
  it("sits lower-left of a free block", () => {
    expect(gizmoSpots([block("a", 500, 300)], [], [], [], size).a).toEqual({ x: 500 - reach, y: 300 + reach });
  });

  it("moves to the next free corner when an arrow, a body or a control is in the way", () => {
    const arrow = { id: "f", start: { x: 480, y: 330 }, tip: { x: 420, y: 390 }, angleDeg: 225 };
    expect(gizmoSpots([block("a", 500, 300)], [arrow], [], [], size).a).toEqual({ x: 500 + reach, y: 300 + reach });
    expect(gizmoSpots([block("a", 500, 300), block("b", 440, 380)], [], [], [], size).a).toEqual({ x: 500 + reach, y: 300 + reach });
    const actions = { x: 0, y: size.height - 76, width: size.width, height: 76 };
    expect(gizmoSpots([block("a", 500, 600)], [], [], [actions], size).a).toEqual({ x: 500 - reach, y: 600 - reach });
  });

  it("keeps off a surface the block rests on", () => {
    const floor = { from: { x: 0, y: 328 }, to: { x: 1000, y: 328 } };
    expect(gizmoSpots([block("a", 500, 300)], [], [floor], [], size).a).toEqual({ x: 500 - reach, y: 300 - reach });
  });

  it("keeps out of the ground under the slope it rests on", () => {
    const slope = { from: { x: 200, y: 600 }, to: { x: 800, y: 254 }, solid: true };
    expect(gizmoSpots([block("a", 500, 400)], [], [slope], [], size).a).toEqual({ x: 500 - reach, y: 400 - reach });
  });

  it("goes straight above a block on a slope whose normal, friction and weight take every corner", () => {
    const slope = { from: { x: 100, y: 689 }, to: { x: 900, y: 227 }, solid: true };
    const arrow = (id: string, angleDeg: number) => { const r = angleDeg * Math.PI / 180, at = (d: number) => ({ x: 500 + Math.cos(r) * d, y: 400 - Math.sin(r) * d }); return { id, start: at(52), tip: at(132), angleDeg }; };
    const spot = gizmoSpots([{ id: "a", x: 500, y: 400, halfSize: 50, rotationDeg: -30 }], [arrow("n", 120), arrow("f", 30), arrow("w", 270)], [slope], [], size).a;
    expect(spot).toEqual({ x: 500, y: 400 - 1.4 * 80 });
  });

  it("docks the working panel where it covers no body, dropping the diagram only when it must", () => {
    const wide = { width: 1280, height: 800 };
    expect(workingDock([{ x: 600, y: 400, r: 40 }], wide)).toMatchObject({ x: 1280 - 16 - PANEL.width, y: 16, compact: false });
    expect(workingDock([{ x: 1100, y: 300, r: 40 }], wide)).toMatchObject({ x: 16, compact: false });
    expect(workingDock([{ x: 1100, y: 300, r: 40 }, { x: 200, y: 300, r: 40 }], wide)).toMatchObject({ x: 1280 - 16 - PANEL.width, compact: true });
  });

  it("keeps two bodies' gizmos apart and every gizmo inside the gutter", () => {
    const spots = gizmoSpots([block("a", 500, 300), block("b", 500 - 2 * reach, 300 + 2 * reach - 40)], [], [], [], size);
    expect(Math.hypot(spots.a.x - spots.b.x, spots.a.y - spots.b.y)).toBeGreaterThanOrEqual(72);
    const edge = gizmoSpots([block("a", 20, 690)], [], [], [], size).a;
    expect(edge.x).toBeGreaterThanOrEqual(52);
    expect(edge.y).toBeLessThanOrEqual(size.height - 52);
  });
});
