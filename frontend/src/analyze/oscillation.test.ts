import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { springGeometry } from "../scene/geometry";
import type { Analysis } from "./api";
import { SPRING_RUN_MAX, answerAt, springForcesAt, springKinematics, springRun, springSceneAt } from "./oscillation";
import { laneSpeedAt, motionAt, travelTime } from "./timeline";
import { aiForceSegments, sceneAt } from "./labels";

// Preset 7: 1.0 kg on a flat surface, k 10 N/m, stretched x0 = 1.00 m, μs 0.15, μk 0.10, g 9.8.
const flat = presets[6];
// The solver's answer by hand: N = 9.8 N, Fs = k·x0 = 10 N toward the post (180°), f = μk·N = 0.98 N,
// a = (10 − 0.98)/1 = 9.02 m/s² toward the post, μsN = 1.47 N.
const moving: Analysis = {
  supported: true, drive: -10, maxStaticFriction: 1.47, regime: "moving", acceleration: 9.02, tension: null, hint: "",
  motion: [{ bodyId: "b1", directionDeg: 180 }],
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 9.8, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 9.8, angleDeg: 90, exertedBy: "s1", regime: null },
    { bodyId: "b1", type: "friction", magnitude: 0.98, angleDeg: 0, exertedBy: "s1", regime: "kinetic" },
    { bodyId: "b1", type: "spring", magnitude: 10, angleDeg: 180, exertedBy: "k1", regime: null },
  ],
};
const stretch = (scene: typeof flat) => springGeometry(scene, scene.springs[0])!.x;
const omega = Math.sqrt(10), half = Math.PI / omega; // 3.162 rad/s, 0.9935 s
const force = (forces: Analysis["forces"], type: string) => forces.find((item) => item.type === type)!;

describe("a released block on a spring", () => {
  it("starts at the textbook preset: x = 1.00 m", () => {
    expect(stretch(flat)).toBeCloseTo(1, 9);
  });

  it("swings about centres shifted by f/k until the spring cannot beat μsN", () => {
    const run = springRun(flat, moving)!;
    expect(run.omega).toBeCloseTo(omega, 9);
    expect(run.direction).toBe(-1);
    // Stretch at each turning point: 1.00 → −0.804 → 0.608 → −0.412 → 0.216 → −0.020, each swing 2f/k = 0.196 m
    // narrower; there |k·x| = 0.2 N ≤ μsN = 1.47 N, so it stays.
    const turns = [...run.swings.map(({ from }) => from), run.rest].map((q) => 1 + run.sign * q);
    [1, -0.804, 0.608, -0.412, 0.216, -0.02].forEach((value, index) => expect(turns[index]).toBeCloseTo(value, 3));
    expect(run.swings).toHaveLength(5);
    expect(run.stopped).toBe(false);
    expect(run.duration).toBeCloseTo(5 * half, 9);
    expect(stretch(springSceneAt(flat, run, run.duration))).toBeCloseTo(-0.02, 3);
  });

  it("puts the first swing's centre where the AI's own a says: q = a·m/k", () => {
    expect(springRun(flat, moving)!.swings[0].centre).toBeCloseTo(-9.02 / 10, 9);
    expect(springRun(flat, { ...moving, acceleration: 4.51 })!.swings[0].centre).toBeCloseTo(-4.51 / 10, 9);
  });

  it("reads x as the spring's stretch with v = dx/dt, the same numbers as the tick in Build", () => {
    const run = springRun(flat, moving)!, dt = 1e-5;
    expect(springKinematics(run, 0)).toEqual({ x: 1, v: 0 });
    for (const t of [0.3, 1.2, 2.5]) {
      expect(motionAt(flat, moving, t).x).toBeCloseTo(stretch(springSceneAt(flat, run, t)), 9);
      expect(motionAt(flat, moving, t).v).toBeCloseTo((springKinematics(run, t + dt).x - springKinematics(run, t - dt).x) / (2 * dt), 4);
    }
    // At a quarter period the block passes the first swing's centre: x = 1 − 0.902 = 0.098 m at top speed 0.902·ω.
    expect(motionAt(flat, moving, half / 2).x).toBeCloseTo(0.098, 9);
    expect(motionAt(flat, moving, half / 2).v).toBeCloseTo(-0.902 * omega, 9);
    // The v arrow's lane points the way the block set off (toward the post), so there the speed is positive.
    expect(laneSpeedAt(flat, moving, half / 2)).toBeCloseTo(0.902 * omega, 9);
  });

  it("draws the forces and a of each instant, adding up to m·a", () => {
    const run = springRun(flat, moving)!;
    const at = (t: number) => springForcesAt(run, moving, t);
    // t = 0: the AI's own release answer.
    const start = at(0);
    expect([force(start.forces, "spring").magnitude, force(start.forces, "spring").angleDeg]).toEqual([10, 180]);
    expect([force(start.forces, "friction").magnitude, force(start.forces, "friction").angleDeg, force(start.forces, "friction").regime]).toEqual([0.98, 0, "kinetic"]);
    expect(start.aStretch).toBeCloseTo(-9.02, 9);
    // A quarter period: Fs = 10 × 0.098 = 0.98 N toward the post, balanced by the 0.98 N kinetic friction, so a = 0.
    const quarter = at(half / 2);
    expect(force(quarter.forces, "spring").magnitude).toBeCloseTo(0.98, 9);
    expect(force(quarter.forces, "spring").angleDeg).toBe(180);
    expect(force(quarter.forces, "friction").angleDeg).toBe(0);
    expect(quarter.aStretch).toBeCloseTo(0, 9);
    // The first turn (x = −0.804 m): the squeezed spring pushes 8.04 N away from the post; friction opposes the swing
    // about to start, so a = (8.04 − 0.98)/1 = 7.06 m/s², stretch rising.
    const turn = at(half);
    expect(force(turn.forces, "spring").magnitude).toBeCloseTo(8.04, 9);
    expect(force(turn.forces, "spring").angleDeg).toBe(0);
    expect([force(turn.forces, "friction").magnitude, force(turn.forces, "friction").angleDeg]).toEqual([0.98, 180]);
    expect(turn.aStretch).toBeCloseTo(7.06, 9);
    // At rest (x = −0.020 m): the spring's 0.20 N push away from the post is held by 0.20 N of static friction, a = 0.
    const rest = at(run.duration);
    expect(rest.resting).toBe(true);
    expect(force(rest.forces, "spring").magnitude).toBeCloseTo(0.2, 9);
    expect(force(rest.forces, "spring").angleDeg).toBe(0);
    expect(force(rest.forces, "friction").magnitude).toBeCloseTo(0.2, 9);
    expect([force(rest.forces, "friction").angleDeg, force(rest.forces, "friction").regime]).toEqual([180, "static"]);
    expect(rest.aStretch).toBe(0);
    // N and mg never change, and every t gives forces whose sum along the surface is m·a.
    for (const t of [0, 0.4, half / 2, half, 2.1, 3.3, run.duration]) {
      const live = at(t), along = (type: string) => { const item = force(live.forces, type); return item.magnitude * Math.cos(item.angleDeg * Math.PI / 180); };
      expect(force(live.forces, "normal")).toEqual(moving.forces[1]);
      expect(force(live.forces, "gravity")).toEqual(moving.forces[0]);
      expect(along("spring") + along("friction")).toBeCloseTo(live.a, 9);
    }
    // The answer drawn at t carries d²x/dt² as its `a`.
    expect(answerAt(flat, moving, half).acceleration).toBeCloseTo(7.06, 9);
  });

  it("draws a spring run's arrows on one scale, so Fs visibly grows and shrinks", () => {
    const run = springRun(flat, moving)!, length = (t: number) => aiForceSegments(springSceneAt(flat, run, t), answerAt(flat, moving, t)).find(({ force }) => force.type === "spring")!.length;
    // The largest force of the run is the 10 N release pull, drawn 96 long (9.6 per newton).
    expect(length(0)).toBeCloseTo(96, 9);
    expect(length(half)).toBeCloseTo(8.04 * 9.6, 6);
    expect(length(half / 2)).toBe(14);
  });

  it("ends the run, still, where a limit stops a swing", () => {
    // A stiff spring stretched far: the first swing would squeeze it past its shortest length.
    const scene = { ...flat, springs: [{ ...flat.springs[0], rest: 0.5 }] }, x0 = stretch(scene);
    const run = springRun(scene, { ...moving, acceleration: 10 * x0 - 0.98 })!;
    expect(run.stopped).toBe(true);
    expect(run.swings).toHaveLength(1);
    expect(run.swings[0].length).toBeLessThan(half);
    // At the limit the spring is at its 24-unit shortest length (0.6 m), and nothing moves after it.
    expect(stretch(springSceneAt(scene, run, run.duration)) + 0.5).toBeCloseTo(24 / 40, 6);
    expect(motionAt(scene, { ...moving, acceleration: 10 * x0 - 0.98 }, run.duration).v).toBe(0);
    expect(springKinematics(run, run.duration - 1e-3).v).not.toBe(0);
  });

  it("gives one clock to bodies, graphs and the run's length", () => {
    const run = springRun(flat, moving)!;
    expect(travelTime(flat, moving, 0.5)).toBe(travelTime(flat, moving, 2));
    expect(travelTime(flat, moving)).toBe(Math.ceil(run.duration * 100) / 100);
    expect(motionAt(flat, moving, travelTime(flat, moving)).v).toBe(0);
    expect(sceneAt(flat, moving, 1.5).bodies[0].s).toBeCloseTo(springSceneAt(flat, run, 3).bodies[0].s, 9);
  });

  it("does not move for a static answer, and a frictionless one is capped", () => {
    expect(springRun(presets[7], { ...moving, regime: "static", acceleration: 0, motion: [] })).toBeNull();
    const free = springRun(flat, { ...moving, acceleration: 10, maxStaticFriction: 0, forces: moving.forces.filter(({ type }) => type !== "friction") })!;
    expect(free.duration).toBe(SPRING_RUN_MAX);
  });
});
