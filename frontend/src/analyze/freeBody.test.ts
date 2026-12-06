import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import type { Analysis } from "./api";
import { freeBodyOf } from "./freeBody";

/** Preset 3 as the solver answers it: block A (2 kg) slides up the 30° incline, block B (3 kg) falls. */
const incline: Analysis = {
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 16.974, angleDeg: 120, exertedBy: "s1", regime: null },
    { bodyId: "b1", type: "friction", magnitude: 5.092, angleDeg: 210, exertedBy: "s1", regime: "kinetic" },
    { bodyId: "b1", type: "tension", magnitude: 20.7, angleDeg: 30, exertedBy: "r1", regime: null },
    { bodyId: "b2", type: "gravity", magnitude: 29.4, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b2", type: "tension", magnitude: 20.7, angleDeg: 90, exertedBy: "r1", regime: null },
  ],
  drive: 19.6, maxStaticFriction: 6.79, regime: "moving", acceleration: 2.9, tension: 20.7,
  motion: [{ bodyId: "b1", directionDeg: 30 }, { bodyId: "b2", directionDeg: 270 }],
  hint: "",
};

describe("free-body view", () => {
  it("writes ΣF = m·a along the slope for a block pulled up an incline", () => {
    const view = freeBodyOf(presets[2], incline, "b1")!;
    expect(view.axisDeg).toBe(30);
    const [along, across] = view.rows;
    expect(along.terms).toBe("ΣF∥ = T − mg sin θ − f");
    expect(along.rhs).toBe("m·a");
    expect(along.sum).toBe("20.70 − 9.80 − 5.09 = 5.81 N");
    expect(along.product).toBe("2.0 × 2.90 = 5.80 N");
    expect(along.balanced).toBe(true);
    expect(across.terms).toBe("ΣF⊥ = N − mg cos θ");
    expect(across.rhs).toBe("0");
    expect(across.balanced).toBe(true);
  });

  it("uses one vertical axis, pointing the way it moves, for a hanging block", () => {
    const view = freeBodyOf(presets[2], incline, "b2")!;
    expect(view.hanging).toBe(true);
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0].terms).toBe("ΣF = mg − T");
    expect(view.rows[0].sum).toBe("29.40 − 20.70 = 8.70 N");
    expect(view.rows[0].balanced).toBe(true);
  });

  it("says when an answer breaks Newton's second law", () => {
    const wrong = { ...incline, acceleration: 4.9 };
    expect(freeBodyOf(presets[2], wrong, "b1")!.rows[0].balanced).toBe(false);
  });

  it("writes an angled push with its angle, and nothing for a static block's acceleration", () => {
    const push: Analysis = {
      supported: true, drive: 0, maxStaticFriction: 0, regime: "static", acceleration: 0, tension: null, motion: [], hint: "",
      forces: [
        { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
        { bodyId: "b1", type: "normal", magnitude: 16.18, angleDeg: 90, exertedBy: "s1", regime: null },
        { bodyId: "b1", type: "applied", magnitude: 10, angleDeg: 20, exertedBy: "hand", regime: null },
        { bodyId: "b1", type: "friction", magnitude: 9.4, angleDeg: 180, exertedBy: "s1", regime: "static" },
      ],
    };
    const flat = { ...presets[0], surfaces: presets[0].surfaces.map((surface) => ({ ...surface, angleDeg: 0 })) };
    const view = freeBodyOf(flat, push, flat.bodies[0].id)!;
    expect(view.rows[0].terms).toBe("ΣF∥ = F cos 20° − f");
    expect(view.rows[0].rhs).toBe("0");
    expect(view.rows[1].terms).toBe("ΣF⊥ = N + F sin 20° − mg");
  });
});

describe("free-body view of a round body", () => {
  /** A 2 kg ball rolling down a 30° incline: a = 3.5 m/s², with 2.8 N of static friction up the slope. */
  const scene = { ...presets[0], surfaces: [{ id: "s1", x: 100, y: 500, length: 500, angleDeg: 30, muS: .5, muK: .4 }], bodies: [{ id: "b1", label: "A" as const, mass: 2, surfaceId: "s1", s: .7, x: 0, y: 0, shape: "ball" as const }], pulleys: [], ropes: [], appliedForces: [], springs: [] };
  const answer = (friction: number, regime: "static" | "kinetic", acceleration: number): Analysis => ({
    supported: true,
    forces: [
      { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
      { bodyId: "b1", type: "normal", magnitude: 16.974, angleDeg: 120, exertedBy: "s1", regime: null },
      { bodyId: "b1", type: "friction", magnitude: friction, angleDeg: 30, exertedBy: "s1", regime },
    ],
    drive: 9.8, maxStaticFriction: 8.49, regime: "moving", acceleration, tension: null, motion: [{ bodyId: "b1", directionDeg: 210 }], hint: "",
  });

  it("adds the turning law that sets a rolling ball's friction: f = 2/5·m·a", () => {
    const view = freeBodyOf(scene, answer(2.8, "static", 3.5), "b1")!;
    expect(view.shape).toBe("ball");
    expect(view.rows.every(({ balanced }) => balanced)).toBe(true);
    expect(view.roll).toEqual({ law: "f·r = I·α, α = a/r, so f = 2/5·m·a", product: "2/5 × 2.0 × 3.50 = 2.80 N", friction: "f = 2.80 N", balanced: true });
  });

  it("says when the friction is not what rolling takes, and writes a ring's as m·a", () => {
    expect(freeBodyOf(scene, answer(4.0, "static", 3.5), "b1")!.roll?.balanced).toBe(false);
    const ring = { ...scene, bodies: [{ ...scene.bodies[0], shape: "ring" as const }] }, view = freeBodyOf(ring, answer(4.9, "static", 2.45), "b1")!;
    expect(view.roll).toMatchObject({ law: "f·r = I·α, α = a/r, so f = m·a", product: "2.0 × 2.45 = 4.90 N", balanced: true });
  });

  it("has no turning law for a ball that slips, nor for a block", () => {
    expect(freeBodyOf(scene, answer(1.36, "kinetic", 4.22), "b1")!.roll).toBeUndefined();
    const block = { ...scene, bodies: [{ ...scene.bodies[0], shape: undefined }] };
    expect(freeBodyOf(block, answer(2.8, "static", 3.5), "b1")!.roll).toBeUndefined();
    expect(freeBodyOf(block, answer(2.8, "static", 3.5), "b1")!.shape).toBe("block");
  });
});
