import { describe, expect, it } from "vitest";
import { presets } from "./presets";
import { validate } from "./validate";
import type { Body, Scene } from "./types";

const clean: Scene = {
  version: 2,
  g: 9.8,
  surfaces: [{ id: "s1", x: 200, y: 480, length: 500, angleDeg: 0, muS: 0.5, muK: 0.4 }],
  bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: 0.5, x: 0, y: 0 }],
  pulleys: [],
  ropes: [],
  appliedForces: [],
  springs: [], tethers: [],
};

const twoBodies: Scene = {
  ...clean,
  bodies: [clean.bodies[0], { id: "b2", label: "B", mass: 3, surfaceId: null, s: 0, x: 700, y: 300 }],
  pulleys: [{ id: "p1", x: 600, y: 160 }],
  ropes: [{ id: "r1", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" }],
};

const block = (id: string, extra: Partial<Body> = {}): Body => ({ id, label: "C", mass: 1, surfaceId: "s1", s: .2, x: 0, y: 0, ...extra });
const onTop = (id: string, baseId: string, extra: Partial<Body> = {}) => block(id, { surfaceId: null, s: 0, onBodyId: baseId, muS: .4, muK: .3, ...extra });

const cases: [string, Scene, (scene: Scene) => void][] = [
  ["too_many_bodies", twoBodies, (s) => s.bodies.push(block("b3", { s: .05 }), block("b4", { s: .25 }), block("b5", { s: .75 }))],
  ["too_many_ropes", twoBodies, (s) => s.ropes.push(...["r2", "r3", "r4"].map((id) => ({ id, fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" })))],
  ["too_many_pulleys", twoBodies, (s) => s.pulleys.push({ id: "p2", x: 1, y: 1 }, { id: "p3", x: 2, y: 2 }, { id: "p4", x: 3, y: 3 })],
  ["too_many_forces", clean, (s) => s.appliedForces.push({ id: "f1", bodyId: "b1", magnitude: 1, angleDeg: 0 }, { id: "f2", bodyId: "b1", magnitude: 1, angleDeg: 0 })],
  ["rope_same_body", twoBodies, (s) => { s.ropes[0].toBodyId = "b1"; }],
  ["rope_unknown_ref", twoBodies, (s) => { s.ropes[0].toBodyId = "missing"; }],
  ["body_two_ropes", twoBodies, (s) => { s.bodies.push(block("b3", { s: .8 })); s.ropes.push({ id: "r2", fromBodyId: "b1", toBodyId: "b3", pulleyId: null }, { id: "r3", fromBodyId: "b1", toBodyId: "b3", pulleyId: null }); }],
  ["hanging_two_ropes", twoBodies, (s) => { s.bodies.push(block("b3")); s.pulleys.push({ id: "p2", x: 100, y: 160 }); s.ropes.push({ id: "r2", fromBodyId: "b3", toBodyId: "b2", pulleyId: "p2" }); }],
  ["pulley_one_rope", twoBodies, (s) => { s.bodies.push(block("b3"), { ...block("b4"), surfaceId: null, x: 500, y: 300 }); s.ropes.push({ id: "r2", fromBodyId: "b3", toBodyId: "b4", pulleyId: "p1" }); }],
  ["rope_needs_pulley", twoBodies, (s) => { s.ropes[0].pulleyId = null; }],
  ["rope_same_surface", twoBodies, (s) => { s.bodies[1] = { ...s.bodies[1], surfaceId: "s1", s: .9 }; }],
  ["angle_range", clean, (s) => { s.surfaces[0].angleDeg = -76; }],
  ["mass_positive", clean, (s) => { s.bodies[0].mass = 0; }],
  ["friction_order", clean, (s) => { s.surfaces[0].muK = 0.6; }],
  ["unknown_surface", clean, (s) => { s.bodies[0].surfaceId = "missing"; }],
  ["blocks_overlap", clean, (s) => s.bodies.push(block("b2", { s: .55 }))],
  ["stack_unknown", clean, (s) => s.bodies.push(onTop("b2", "missing"))],
  ["stack_base", twoBodies, (s) => s.bodies.push(onTop("b3", "b2"))],
  ["stack_one", clean, (s) => s.bodies.push(onTop("b2", "b1"), onTop("b3", "b1"))],
  ["stack_rope", twoBodies, (s) => { s.bodies.push(onTop("b3", "b1"), block("b4", { s: .9 })); s.ropes.push({ id: "r2", fromBodyId: "b3", toBodyId: "b4", pulleyId: null }); }],
  ["force_unknown_body", clean, (s) => s.appliedForces.push({ id: "f1", bodyId: "missing", magnitude: 1, angleDeg: 0 })],
  ["too_many_springs", clean, (s) => s.springs.push({ id: "k1", bodyId: "b1", end: 0, k: 20, rest: 3 }, { id: "k2", bodyId: "b1", end: 1, k: 20, rest: 3 })],
  ["spring_unknown_ref", clean, (s) => s.springs.push({ id: "k1", bodyId: "b1", end: "hook", k: 20, rest: 1, hookY: 100 })],
  ["spring_hook", clean, (s) => { s.bodies[0] = { ...s.bodies[0], surfaceId: null, x: 300, y: 300 }; s.springs.push({ id: "k1", bodyId: "b1", end: "hook", k: 20, rest: 1, hookY: 290 }); }],
  ["spring_k", clean, (s) => s.springs.push({ id: "k1", bodyId: "b1", end: 0, k: 0, rest: 3 })],
];

describe("scene validation", () => {
  it("takes a surface up to 75° either way, or stood upright as a wall at 90° either way", () => {
    for (const [angleDeg, ok] of [[75, true], [-75, true], [90, true], [-90, true], [80, false], [-89, false], [120, false]] as const) {
      const scene = structuredClone(presets[0]); scene.surfaces[0].angleDeg = angleDeg;
      expect(validate(scene).some((item) => item.code === "angle_range")).toBe(!ok);
    }
  });
  it("loads every preset and validates each", () => {
    expect(presets.length).toBeGreaterThanOrEqual(16);
    for (const scene of presets) expect(validate(scene)).toEqual([]);
  });

  it("accepts the new setups: blocks in the air, stacked, tied straight, touching, hung from a hook", () => {
    expect(validate({ ...clean, bodies: [{ ...clean.bodies[0], surfaceId: null, x: 300, y: 200 }] })).toEqual([]);
    expect(validate({ ...clean, bodies: [clean.bodies[0], onTop("b2", "b1")] })).toEqual([]);
    expect(validate({ ...clean, bodies: [clean.bodies[0], block("b2", { s: .5 + 56 / 500 })], ropes: [{ id: "r1", fromBodyId: "b1", toBodyId: "b2", pulleyId: null }] })).toEqual([]);
    expect(validate({ ...clean, bodies: [{ ...clean.bodies[0], surfaceId: null, x: 300, y: 300 }], springs: [{ id: "k1", bodyId: "b1", end: "hook", k: 20, rest: 1, hookY: 200 }] })).toEqual([]);
    expect(validate({ ...clean, surfaces: [{ ...clean.surfaces[0], angleDeg: -45 }] })).toEqual([]);
  });

  for (const [code, base, breakRule] of cases) {
    it(`accepts a passing scene for ${code}`, () => {
      expect(validate(base)).not.toContainEqual(expect.objectContaining({ code }));
    });

    it(`reports ${code} for a broken scene`, () => {
      const scene = structuredClone(base);
      breakRule(scene);
      expect(validate(scene)).toContainEqual(expect.objectContaining({ code }));
    });
  }
});

describe("rope over a pulley", () => {
  it("joins blocks on different surfaces or in the air", () => {
    const scene = structuredClone(presets[2]);
    scene.bodies[1] = { ...scene.bodies[1], surfaceId: scene.surfaces[0].id, s: 0.3 };
    expect(validate(scene).map((item) => item.code)).toEqual(["rope_same_surface"]);
  });
});
