import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { springGeometry } from "../scene/geometry";
import type { Analysis } from "./api";
import { SPRING_RUN_MAX, springKinematics, springRun, springSceneAt } from "./oscillation";
import { motionAt, travelTime } from "./timeline";
import { sceneAt } from "./labels";

// Preset 7: 1 kg on a flat surface, k 20 N/m, stretched x0 = 1.5 m, μs 0.35, μk 0.3, g 9.8.
const flat = presets[6];
// The solver's answer by hand: Fs = 30 N toward the post (180°), f = μk·N = 2.94 N, a = (30 − 2.94)/1 = 27.06 m/s², μsN = 3.43 N.
const moving: Analysis = {
  supported: true, drive: -30, maxStaticFriction: 3.43, regime: "moving", acceleration: 27.06, tension: null, hint: "",
  motion: [{ bodyId: "b1", directionDeg: 180 }],
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 9.8, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 9.8, angleDeg: 90, exertedBy: "s1", regime: null },
    { bodyId: "b1", type: "friction", magnitude: 2.94, angleDeg: 0, exertedBy: "s1", regime: "kinetic" },
    { bodyId: "b1", type: "spring", magnitude: 30, angleDeg: 180, exertedBy: "k1", regime: null },
  ],
};
const stretch = (scene: typeof flat) => springGeometry(scene, scene.springs[0])!.x;

describe("a released block on a spring", () => {
  it("swings about centres shifted by f/k until the spring cannot beat μsN", () => {
    const run = springRun(flat, moving)!;
    // ω = √(k/m) = √20, so each half-swing lasts π/√20 = 0.7025 s.
    expect(run.omega).toBeCloseTo(Math.sqrt(20), 6);
    expect(run.direction).toBe(-1);
    // Stretch at each turning point: 1.5 → −1.206 → 0.912 → −0.618 → 0.324 → −0.030 (each swing 2f/k = 0.294 m narrower);
    // there |k·x| = 0.6 N ≤ μsN = 3.43 N, so it stays.
    const turns = [...run.swings.map(({ from }) => from), run.rest].map((q) => 1.5 + q);
    [1.5, -1.206, 0.912, -0.618, 0.324, -0.03].forEach((value, index) => expect(turns[index]).toBeCloseTo(value, 3));
    expect(run.swings).toHaveLength(5);
    expect(run.duration).toBeCloseTo(5 * Math.PI / Math.sqrt(20), 6);
    expect(stretch(springSceneAt(flat, run, run.duration))).toBeCloseTo(-0.03, 3);
  });

  it("puts the first swing's centre where the AI's own a says: q = a·m/k", () => {
    const run = springRun(flat, moving)!;
    expect(run.swings[0].centre).toBeCloseTo(-27.06 / 20, 6);
    const wrong = springRun(flat, { ...moving, acceleration: 13.53 })!;
    expect(wrong.swings[0].centre).toBeCloseTo(-13.53 / 20, 6);
  });

  it("starts from rest at the stated a and gives one clock to bodies, graphs and the run's length", () => {
    const run = springRun(flat, moving)!, dt = 1e-4;
    expect(springKinematics(run, 0)).toEqual({ x: 0, v: 0 });
    expect(springKinematics(run, dt).v / dt).toBeCloseTo(27.06, 1);
    expect(motionAt(flat, moving, 0.3)).toEqual(springKinematics(run, 0.3));
    // The run is a property of the scene, not the window: the same at any camera scale.
    expect(travelTime(flat, moving, 0.5)).toBe(travelTime(flat, moving, 2));
    expect(travelTime(flat, moving)).toBe(Math.ceil(run.duration * 100) / 100);
    expect(motionAt(flat, moving, travelTime(flat, moving)).v).toBe(0);
    // sceneAt reads progress as RUN_SECONDS per unit, past 1 for a run longer than 2 s.
    expect(sceneAt(flat, moving, 1.5).bodies[0].s).toBeCloseTo(springSceneAt(flat, run, 3).bodies[0].s, 9);
    // x(t) stays between the release and the first turn, so the graph never dips below its axis.
    const xs = Array.from({ length: 200 }, (_, index) => springKinematics(run, run.duration * index / 199).x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.max(...xs)).toBeCloseTo(2 * 27.06 / 20, 3);
  });

  it("does not move for a static answer, and a frictionless one is capped", () => {
    expect(springRun(presets[7], { ...moving, regime: "static", acceleration: 0, motion: [] })).toBeNull();
    const free = springRun(flat, { ...moving, acceleration: 30, maxStaticFriction: 0, forces: moving.forces.filter(({ type }) => type !== "friction") })!;
    expect(free.duration).toBe(SPRING_RUN_MAX);
  });
});
