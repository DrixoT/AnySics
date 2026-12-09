import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { BODY_SIZE } from "../scene/geometry";
import { buoyancy, dragTerms, terminalSpeed } from "../scene/fluids";
import type { Scene } from "../scene/types";
import type { Analysis, Force } from "./api";
import { FLUID_RUN_SECONDS, movesOf, travelAt } from "./displacement";
import { fluidAnswerAt, fluidRunOf } from "./drag";
import { freeBodyOf } from "./freeBody";
import { endSceneForAnswer, labelsNow, sceneAt } from "./labels";
import { answerAt, freeBodyAnswerAt } from "./oscillation";
import { physicsRun } from "./physics";
import { laneSpeedAt, motionAt, progressAt, travelTime } from "./timeline";

const drop = presets[22], atwood = presets[3];
const inWater = (scene: Scene): Scene => ({ ...structuredClone(scene), medium: "water" });
const weight = (bodyId: string, mass: number): Force => ({ bodyId, type: "gravity", magnitude: mass * 9.8, angleDeg: 270, exertedBy: "earth", regime: null });
const lift = (bodyId: string, magnitude: number): Force => ({ bodyId, type: "buoyancy", magnitude, angleDeg: 90, exertedBy: "fluid", regime: null });
const B = 998 * 0.0005 * 9.8;

// The solver's answer for preset 23 (A 1 kg, B 5 kg, both 0.5 L) in water: each sinks at first at (mg - B)/m.
const sinking: Analysis = {
  supported: true, drive: 0, maxStaticFriction: 0, regime: "moving", acceleration: 9.8 - B, tension: null, hint: "",
  motion: [{ bodyId: "b1", directionDeg: 270, acceleration: 9.8 - B }, { bodyId: "b2", directionDeg: 270, acceleration: 9.8 - B / 5 }],
  forces: [weight("b1", 1), lift("b1", B), weight("b2", 5), lift("b2", B)],
};
// The solver's answer for preset 4 (2 kg and 3 kg over a pulley, both 0.5 L) in water: the buoyancies cancel across the pulley.
const tied: Analysis = {
  supported: true, drive: 9.8, maxStaticFriction: 0, regime: "moving", acceleration: 1.96, tension: 18.6298, hint: "",
  motion: [{ bodyId: "b1", directionDeg: 90, acceleration: 1.96 }, { bodyId: "b2", directionDeg: 270, acceleration: 1.96 }],
  forces: [weight("b1", 2), lift("b1", B), { bodyId: "b1", type: "tension", magnitude: 18.6298, angleDeg: 90, exertedBy: "r1", regime: null },
    weight("b2", 3), lift("b2", B), { bodyId: "b2", type: "tension", magnitude: 18.6298, angleDeg: 90, exertedBy: "r1", regime: null }],
};

/** dv/dt = a0 - (b v + c v²)/m from rest, stepped by RK4: what `travelAt` works out exactly. */
function stepped(a0: number, m: number, b: number, c: number, t: number) {
  const steps = 4000, dt = t / steps, accel = (v: number) => a0 - (b * v + c * v * v) / m;
  let x = 0, v = 0;
  for (let index = 0; index < steps; index++) {
    const k1 = accel(v), k2 = accel(v + dt / 2 * k1), k3 = accel(v + dt / 2 * k2), k4 = accel(v + dt * k3);
    x += dt * (v + dt / 6 * (k1 + k2 + k3));
    v += dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  return { x, v };
}
/** Σ of the free-body view's ∥ row against m·a: zero when the forces add up. */
const unbalanced = (scene: Scene, answer: Analysis, bodyId: string) => {
  const view = freeBodyOf(scene, answer, bodyId)!, sum = view.forces.reduce((total, force) => total + force.along, 0);
  return sum - view.mass * view.accel;
};

describe("a run in a fluid", () => {
  it("holds each body back with a drag that grows with its speed, worked out exactly", () => {
    const water = inWater(drop), { b, c } = dragTerms(water, water.bodies[0]);
    for (const [a0, m] of [[9.8 - B, 1], [9.8 - B / 5, 5]]) for (const t of [0.1, 0.5, 2]) {
      const exact = travelAt({ acceleration: a0, fluid: { m, b, c } }, t), numeric = stepped(a0, m, b, c, t);
      expect(exact.x).toBeCloseTo(numeric.x, 6);
      expect(exact.v).toBeCloseTo(numeric.v, 6);
    }
    // Only the viscous part (a thick fluid at a crawl): v rises to a0 m / b.
    const slow = travelAt({ acceleration: 2, fluid: { m: 1, b: 4, c: 0 } }, 3), numeric = stepped(2, 1, 4, 0, 3);
    expect(slow.x).toBeCloseTo(numeric.x, 6);
    expect(slow.v).toBeCloseTo(0.5, 3);
    // Without a fluid, ½·a·t².
    expect(travelAt({ acceleration: 2 }, 3)).toEqual({ x: 9, v: 6, a: 2 });
  });

  it("drops the heavy box faster than the light one in water, each toward its own top speed", () => {
    const water = inWater(drop), moves = movesOf(water, sinking);
    expect(moves.map(({ fluid }) => fluid?.m)).toEqual([1, 5]);
    expect(fluidRunOf(water, sinking)).toHaveLength(2);
    expect(physicsRun(water)).toBeNull();
    // B (5 kg) reaches the ground first, in about 1.6 s instead of the 1.01 s it takes both in a vacuum.
    const travel = travelTime(water, sinking), height = (water.surfaces[0].y - (water.bodies[1].y + BODY_SIZE / 2)) / 40;
    expect(travelTime(drop, { ...sinking, motion: sinking.motion.map((item) => ({ ...item, acceleration: 9.8 })) })).toBe(1.01);
    expect(travel).toBeGreaterThan(1.5);
    expect(travel).toBeLessThan(1.8);
    expect(motionAt(water, sinking, travel, "b2").x).toBeCloseTo(height, 1);
    const end = endSceneForAnswer(water, sinking), [a, b] = end.bodies;
    expect(b.y + BODY_SIZE / 2).toBeCloseTo(water.surfaces[0].y, 0);
    // A has sunk less than half as far, and both are near their top speeds.
    expect(a.y - drop.bodies[0].y).toBeLessThan((b.y - drop.bodies[1].y) / 2);
    const top = (mass: number) => terminalSpeed(mass * 9.8 - B, dragTerms(water, water.bodies[0]))!;
    expect(laneSpeedAt(water, sinking, travel, "b1")).toBeCloseTo(top(1), 2);
    expect(laneSpeedAt(water, sinking, travel, "b2")).toBeLessThan(top(5));
    expect(laneSpeedAt(water, sinking, travel, "b2")).toBeGreaterThan(0.8 * top(5));
    // Frame by frame, B below A.
    for (const progress of [0.1, 0.3, 0.6]) {
      const [first, second] = sceneAt(water, sinking, progress).bodies;
      expect(second.y).toBeGreaterThan(first.y);
    }
  });

  it("plays a run in honey past RUN_SECONDS, the boxes creeping down", () => {
    const honey: Scene = { ...structuredClone(drop), medium: "honey" }, lifted = 1420 * 0.0005 * 9.8;
    const slow: Analysis = { ...sinking, motion: [{ bodyId: "b1", directionDeg: 270, acceleration: 9.8 - lifted }, { bodyId: "b2", directionDeg: 270, acceleration: 9.8 - lifted / 5 }], forces: [weight("b1", 1), lift("b1", lifted), weight("b2", 5), lift("b2", lifted)] };
    const travel = travelTime(honey, slow);
    expect(travel).toBeGreaterThan(2);
    expect(travel).toBeLessThanOrEqual(FLUID_RUN_SECONDS);
    expect(sceneAt(honey, slow, progressAt(travel)).bodies[1].y).toBeGreaterThan(sceneAt(honey, slow, 1).bodies[1].y + 10);
    // A, at 1 kg in 0.5 L, creeps at about 0.27 m/s.
    expect(laneSpeedAt(honey, slow, travel, "b1")).toBeCloseTo(0.27, 2);
  });

  it("draws the drag as it grows and the acceleration it leaves, the forces still adding up to m·a", () => {
    const water = inWater(drop);
    const start = fluidAnswerAt(water, sinking, 0)!, later = fluidAnswerAt(water, sinking, 1)!;
    expect(start.forces.some((force) => force.type === "drag")).toBe(false);
    const drag = later.forces.filter((force) => force.type === "drag");
    expect(drag.map(({ bodyId, angleDeg, exertedBy }) => ({ bodyId, angleDeg, exertedBy }))).toEqual([{ bodyId: "b1", angleDeg: 90, exertedBy: "fluid" }, { bodyId: "b2", angleDeg: 90, exertedBy: "fluid" }]);
    // A is nearly at its top speed: its drag almost balances its weight less its buoyancy, and its a has nearly gone.
    expect(drag[0].magnitude).toBeCloseTo(9.8 - B, 0);
    expect(later.motion[0].acceleration).toBeLessThan(0.1);
    expect(later.motion[1].acceleration).toBeLessThan(9.8 - B / 5);
    for (const t of [0, 0.3, 1]) for (const bodyId of ["b1", "b2"]) expect(unbalanced(water, freeBodyAnswerAt(water, sinking, t), bodyId)).toBeCloseTo(0, 6);
    // One arrow scale over the whole run, so the drag visibly grows; the AI's own answer stays as it was.
    expect(later.newtonLength).toBe(start.newtonLength);
    expect(answerAt(water, sinking, 1).forces).toHaveLength(6);
    expect(sinking.forces).toHaveLength(4);
    // Its label reads its value as it grows.
    const labels = labelsNow(sceneAt(water, sinking, progressAt(1)), water, sinking, 1, [], 1);
    expect(labels.some((label) => /^Fd = \d+\.\d N$/.test(label.text))).toBe(true);
  });

  it("moves blocks tied over a pulley as one, the rope taking up the change so each block's forces still add up", () => {
    const water = inWater(atwood), moves = movesOf(water, tied), { b, c } = dragTerms(water, water.bodies[0]);
    expect(moves[0].fluid).toBe(moves[1].fluid);
    expect(moves[0].fluid).toEqual({ m: 5, b: 2 * b, c: 2 * c });
    for (const t of [0.5, 1.5]) {
      const now = fluidAnswerAt(water, tied, t)!, ropes = now.forces.filter((force) => force.type === "tension");
      // Both sides of a light pulley pull alike, and the drag on both blocks slows them.
      expect(ropes[0].magnitude).toBeCloseTo(ropes[1].magnitude, 9);
      expect(now.motion[0].acceleration).toBeLessThan(1.96);
      for (const bodyId of ["b1", "b2"]) expect(unbalanced(water, freeBodyAnswerAt(water, tied, t), bodyId)).toBeCloseTo(0, 6);
    }
  });

  it("leaves a vacuum's runs as they were", () => {
    expect(movesOf(drop, sinking).every((move) => move.fluid === undefined)).toBe(true);
    expect(fluidRunOf(drop, sinking)).toBeNull();
    expect(answerAt(drop, sinking, 1)).toBe(sinking);
    expect(FLUID_RUN_SECONDS).toBeGreaterThan(2);
  });
});

describe("the physics engine in a fluid", () => {
  const thrown = (medium?: Scene["medium"]): Scene => ({ ...structuredClone(drop), bodies: [{ ...structuredClone(drop.bodies[1]), shape: "ball", vx: 4, vy: 0 }], ...(medium ? { medium } : {}) });

  it("drags a thrown ball back and buoys it up", () => {
    const vacuum = physicsRun(thrown())!, water = physicsRun(thrown("water"))!;
    const reach = (scene: Scene, run: typeof vacuum) => { const end = run.frames[run.frames.length - 1].bodies[0]; return end.x - scene.bodies[0].x; };
    // It lands far short of where it lands in a vacuum, and takes longer to fall.
    expect(reach(thrown("water"), water)).toBeLessThan(0.7 * reach(thrown(), vacuum));
    const landed = (run: typeof vacuum) => run.frames.findIndex((frame) => frame.bodies[0].y + BODY_SIZE / 2 >= drop.surfaces[0].y - 1);
    expect(landed(water)).toBeGreaterThan(landed(vacuum));
  });

  it("lets a body lighter than the water it takes the room of rise", () => {
    const floating: Scene = { ...thrown("water"), bodies: [{ ...thrown("water").bodies[0], mass: 1, volume: 5, vx: 1 }] };
    expect(buoyancy(floating, floating.bodies[0])).toBeGreaterThan(9.8);
    const run = physicsRun(floating)!, frames = run.frames;
    expect(frames[Math.min(frames.length - 1, 30)].bodies[0].y).toBeLessThan(floating.bodies[0].y);
  });
});
