import { describe, expect, it } from "vitest";
import type { Analysis, StudentForce } from "../analyze/api";
import { presets } from "../scene/presets";
import { axisChoices, naturalAxes, naturalAxis, workingOf } from "./axes";

const incline: Analysis = {
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 16.97, angleDeg: 120, exertedBy: "s1", regime: null },
    { bodyId: "b1", type: "friction", magnitude: 5.09, angleDeg: 210, exertedBy: "s1", regime: "kinetic" },
    { bodyId: "b1", type: "tension", magnitude: 20.7, angleDeg: 30, exertedBy: "r1", regime: null },
    { bodyId: "b2", type: "gravity", magnitude: 29.4, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b2", type: "tension", magnitude: 20.7, angleDeg: 90, exertedBy: "r1", regime: null },
  ],
  drive: 19.6, maxStaticFriction: 6.79, regime: "moving", acceleration: 2.9, tension: 20.7,
  motion: [{ bodyId: "b1", directionDeg: 30 }, { bodyId: "b2", directionDeg: 270 }], hint: "",
};
const scene = presets[2];
const drawn = (bodyId: string, type: StudentForce["type"], angleDeg: number, magnitude?: number): StudentForce => ({ id: `${bodyId}-${type}-${angleDeg}`, bodyId, type, exertedBy: "", angleDeg, magnitude });
const correct = incline.forces.map((force) => drawn(force.bodyId, force.type, force.angleDeg));

describe("exercise axes", () => {
  it("offers level axes on a flat scene and slope axes on either incline direction", () => {
    expect(axisChoices(presets[0], presets[0].bodies[0])).toEqual([{ deg: 0, kind: "level" }]);
    expect(axisChoices(scene, scene.bodies[0])).toEqual([{ deg: 0, kind: "level" }, { deg: 30, kind: "slope" }]);
    const descending = { ...scene, surfaces: scene.surfaces.map((surface) => ({ ...surface, angleDeg: -30 })) };
    expect(axisChoices(descending, descending.bodies[0])).toEqual([{ deg: 0, kind: "level" }, { deg: 330, kind: "slope" }]);
  });

  it("writes the working along the slope a body rests on, and level otherwise", () => {
    expect(naturalAxis(presets[0], presets[0].bodies[0])).toBe(0);
    expect(naturalAxes(scene)).toEqual({ b1: 30, b2: 0 });
    const descending = { ...scene, surfaces: scene.surfaces.map((surface) => ({ ...surface, angleDeg: -30 })) };
    expect(naturalAxis(descending, descending.bodies[0])).toBe(330);
  });

  it("writes the correct incline equations and keeps acceleration size independent of axes", () => {
    const slope = workingOf(scene, correct, incline, "b1", 30)!;
    expect(slope.rows[0].terms).toBe("ΣFx = T − mg sin θ − f");
    expect(slope.rows[1].terms).toBe("ΣFy = N − mg cos θ");
    expect(slope.rows[1].sum).toBe("16.97 − 16.97 = 0.00 N");
    expect(slope.aligned).toBe(true);
    expect(slope.resultant).toMatch(/^a = 2\.9\d m\/s²$/);
    const level = workingOf(scene, correct, incline, "b1", 0)!;
    expect(level.rows[0].value).not.toBeCloseTo(0);
    expect(level.rows[1].value).not.toBeCloseTo(0);
    expect(level.aligned).toBe(false);
    expect(level.resultant).toContain("√(ax² + ay²)");
    expect(level.size).toBeCloseTo(slope.size);
  });

  it("compares a wrong force diagram with real motion on both axes", () => {
    const missing = correct.filter((force) => !(force.bodyId === "b1" && force.type === "tension"));
    const working = workingOf(scene, missing, incline, "b1", 30)!;
    expect(working.matches).toBe(false);
    expect(working.rows.some((row) => !row.agrees)).toBe(true);
    const empty = workingOf(scene, [], incline, "b1", 30)!;
    expect(empty.rows[0].terms).toBe("ΣFx = 0");
    expect(empty.rows[0].sum).toBe("0.00 N");
  });
});
