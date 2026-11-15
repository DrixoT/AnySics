import { describe, expect, it } from "vitest";
import { presets } from "./presets";
import { validate } from "./validate";
import type { Scene } from "./types";

const clean: Scene = {
  version: 2,
  g: 9.8,
  surfaces: [{ id: "s1", x: 200, y: 480, length: 500, angleDeg: 0, muS: 0.5, muK: 0.4 }],
  bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: 0.5, x: 0, y: 0 }],
  pulleys: [],
  ropes: [],
  appliedForces: [],
  springs: [],
};

const twoBodies: Scene = {
  ...clean,
  bodies: [clean.bodies[0], { id: "b2", label: "B", mass: 3, surfaceId: null, s: 0, x: 700, y: 300 }],
  pulleys: [{ id: "p1", x: 600, y: 160 }],
  ropes: [{ id: "r1", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" }],
};

const cases: [string, (scene: Scene) => void][] = [
  ["too_many_bodies", (s) => s.bodies.push({ id: "b3", label: "A", mass: 1, surfaceId: "s1", s: 0.2, x: 0, y: 0 })],
  ["too_many_ropes", (s) => s.ropes.push({ id: "r2", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" })],
  ["too_many_pulleys", (s) => s.pulleys.push({ id: "p2", x: 1, y: 1 })],
  ["too_many_forces", (s) => s.appliedForces.push({ id: "f2", bodyId: "b1", magnitude: 1, angleDeg: 0 })],
  ["hanging_without_rope", (s) => { s.bodies[0].surfaceId = null; }],
  ["rope_same_body", (s) => { s.ropes[0].toBodyId = "b1"; }],
  ["rope_unknown_ref", (s) => { s.ropes[0].toBodyId = "missing"; }],
  ["body_two_ropes", (s) => s.ropes.push({ id: "r2", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" })],
  ["angle_range", (s) => { s.surfaces[0].angleDeg = 76; }],
  ["mass_positive", (s) => { s.bodies[0].mass = 0; }],
  ["friction_order", (s) => { s.surfaces[0].muK = 0.6; }],
  ["unknown_surface", (s) => { s.bodies[0].surfaceId = "missing"; }],
  ["force_unknown_body", (s) => s.appliedForces.push({ id: "f1", bodyId: "missing", magnitude: 1, angleDeg: 0 })],
  ["too_many_springs", (s) => s.springs.push({ id: "k1", bodyId: "b1", end: 0, k: 20, rest: 3 }, { id: "k2", bodyId: "b1", end: 1, k: 20, rest: 3 })],
  ["spring_unknown_ref", (s) => s.springs.push({ id: "k1", bodyId: "missing", end: 0, k: 20, rest: 3 })],
  ["spring_k", (s) => s.springs.push({ id: "k1", bodyId: "b1", end: 0, k: 0, rest: 3 })],
];

describe("scene validation", () => {
  it("loads all eight presets and validates each", () => {
    expect(presets).toHaveLength(8);
    for (const scene of presets) expect(validate(scene)).toEqual([]);
  });

  for (const [code, breakRule] of cases) {
    it(`accepts a passing scene for ${code}`, () => {
      expect(validate(clean)).not.toContainEqual(expect.objectContaining({ code }));
    });

    it(`reports ${code} for a broken scene`, () => {
      const base = ["too_many_bodies", "too_many_ropes", "too_many_pulleys", "rope_same_body", "rope_unknown_ref", "body_two_ropes"].includes(code)
        ? twoBodies
        : clean;
      const scene = structuredClone(base);
      if (code === "too_many_pulleys") scene.pulleys.push({ id: "p2", x: 1, y: 1 });
      if (code === "too_many_forces") scene.appliedForces.push({ id: "f1", bodyId: "b1", magnitude: 1, angleDeg: 0 });
      if (code === "rope_same_body" || code === "rope_unknown_ref") scene.ropes = structuredClone(twoBodies.ropes);
      breakRule(scene);
      expect(validate(scene)).toContainEqual(expect.objectContaining({ code }));
    });
  }
});

describe("rope over a pulley", () => {
  it("needs one hanging block", () => {
    const scene = structuredClone(presets[2]);
    scene.bodies[1] = { ...scene.bodies[1], surfaceId: scene.surfaces[0].id, s: 0.3 };
    expect(validate(scene).map((item) => item.code)).toEqual(["rope_needs_hanging"]);
  });
});
