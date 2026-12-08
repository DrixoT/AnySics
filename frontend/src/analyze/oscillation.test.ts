import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { springGeometry } from "../scene/geometry";
import type { Analysis } from "./api";
import type { Scene } from "../scene/types";
import { freeBodyOf } from "./freeBody";
import { SPRING_RUN_MAX, answerAt, firstTurn, freeBodyAnswerAt, springForcesAt, springGaugeAt, springKinematics, springRun, springSceneAt, stopSentence, withSpringMotion } from "./oscillation";
import { playable } from "./physics";
import { laneSpeedAt, motionAt, travelTime } from "./timeline";
import { COLLINEAR_GAP, aiForceSegments, labelsNow, sceneAt } from "./labels";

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

  it("sums the forces of each instant to m·a along the way the block sets off, in the free-body view", () => {
    // The block sets off toward the post (180°), the way x shrinks, so its a along that way is −d²x/dt².
    for (const t of [0, 0.5, 1.2, half * 5]) {
      const view = freeBodyOf(flat, freeBodyAnswerAt(flat, moving, t), "b1")!;
      expect(view.axisDeg).toBe(180);
      expect(view.rows.every(({ balanced }) => balanced)).toBe(true);
    }
    expect(freeBodyOf(flat, freeBodyAnswerAt(flat, moving, 0), "b1")!.accel).toBeCloseTo(9.02, 9);
    expect(freeBodyAnswerAt({ ...flat, springs: [] }, moving, 0.5)).toBe(moving);
  });

  it("draws a spring run's arrows on one scale, so Fs visibly grows and shrinks", () => {
    const run = springRun(flat, moving)!, length = (t: number) => aiForceSegments(springSceneAt(flat, run, t), answerAt(flat, moving, t)).find(({ force }) => force.type === "spring")!.length;
    // The largest force of the run is the 10 N release pull, drawn 96 long (9.6 per newton).
    expect(length(0)).toBeCloseTo(96, 9);
    expect(length(half)).toBeCloseTo(8.04 * 9.6, 6);
    expect(length(half / 2)).toBe(14);
  });

  it("makes the gauge live and says why the block stopped, from the run's own numbers", () => {
    const run = springRun(flat, moving)!;
    // Release: the 10 N pull against μsN 1.47 N, moving, with the AI's own sentence; the track's full width is that 10 N.
    expect(springGaugeAt(run, moving, 0)).toEqual({ drive: 10, full: 10, regime: "moving", hint: moving.hint });
    // The first turn: the squeezed spring's 8.04 N, still moving.
    expect(springGaugeAt(run, moving, half).drive).toBeCloseTo(8.04, 9);
    // At rest, x = −0.020 m: the spring's 0.2 N push, inside the capacity, static, and the stop sentence.
    const rest = springGaugeAt(run, moving, run.duration);
    expect(rest.drive).toBeCloseTo(0.2, 9);
    expect(rest.regime).toBe("static");
    expect(rest.hint).toBe("At x = -0.02 m the spring's 0.2 N push is under friction's 1.5 N limit, so the block stops.");
    // Released at x = 0.90 m (s = (28 + 4.2·40)/500): 0.90 → −0.704 → 0.508 → −0.312 → 0.116 m, a stretched rest that pulls 1.16 N.
    const shorter = { ...flat, bodies: [{ ...flat.bodies[0], s: 0.392 }] }, from = { ...moving, acceleration: 9 - 0.98 };
    const stretchedRun = springRun(shorter, from)!;
    expect(run.x0 + run.sign * run.rest).toBeCloseTo(-0.02, 9);
    expect(stretchedRun.x0 + stretchedRun.sign * stretchedRun.rest).toBeCloseTo(0.116, 9);
    expect(stopSentence(stretchedRun, from)).toBe("At x = 0.12 m the spring's 1.2 N pull is under friction's 1.5 N limit, so the block stops.");
  });

  it("names the limit a stopped run met", () => {
    const squeezed = { ...flat, springs: [{ ...flat.springs[0], rest: 0.5 }] }, toward = { ...moving, acceleration: 10 * 3.8 - 0.98 };
    // Its shortest length, 24 units, is 0.60 m against a 0.50 m natural length: x = 0.10 m.
    expect(stopSentence(springRun(squeezed, toward)!, toward)).toBe("At x = 0.10 m the spring is squeezed as short as it goes, so the block stops.");
    // Squeezed far (x0 = −5.0 m with a 9.3 m natural length) the first swing would reach s = 1.18; it stops at the
    // surface's end, s = 1 − 28/500 = 0.944, which is q = 0.544 × 500/40 = 6.8 m on, so x = −5.0 + 6.8 = 1.80 m.
    const flung = { ...flat, springs: [{ ...flat.springs[0], rest: 9.3 }] }, away = { ...moving, acceleration: 10 * 5 - 0.98, motion: [{ bodyId: "b1", directionDeg: 0 }] };
    const run = springRun(flung, away)!;
    expect(run.stopped).toBe(true);
    expect(stopSentence(run, away)).toBe("At x = 1.80 m the block reaches the end of the surface, so it stops.");
  });

  it("spreads friction and the spring force apart when they point the same way", () => {
    // Just before the first turn (0.99 s) the block still moves toward the post: friction and the squeezed spring both point away.
    const run = springRun(flat, moving)!, turn = aiForceSegments(springSceneAt(flat, run, 0.99), answerAt(flat, moving, 0.99));
    const spring = turn.find(({ force }) => force.type === "spring")!, friction = turn.find(({ force }) => force.type === "friction")!;
    expect(spring.force.angleDeg).toBe(friction.force.angleDeg);
    expect(Math.hypot(spring.start.x - friction.start.x, spring.start.y - friction.start.y)).toBeCloseTo(COLLINEAR_GAP, 9);
    // At release they point opposite ways and keep their anchor.
    const start = aiForceSegments(flat, answerAt(flat, moving, 0)), [a, b] = ["spring", "friction"].map((type) => start.find(({ force }) => force.type === type)!);
    expect(a.start.x - b.start.x).not.toBeCloseTo(0);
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
    // A stiff, light, frictionless spring runs out of counted swings before it runs out of time: at the end it is
    // still moving, so nothing may call it at rest or say why it stopped.
    const stiff = { ...flat, bodies: [{ ...flat.bodies[0], mass: 0.1 }], springs: [{ ...flat.springs[0], k: 2000 }] };
    const answer = { ...moving, hint: "released", acceleration: 10, maxStaticFriction: 0, forces: moving.forces.filter(({ type }) => type !== "friction") };
    const cut = springRun(stiff, answer)!;
    expect(cut.duration).toBeLessThan(SPRING_RUN_MAX);
    expect(springForcesAt(cut, answer, cut.duration).resting).toBe(false);
    expect(springGaugeAt(cut, answer, cut.duration)).toMatchObject({ regime: "moving", hint: "released" });
  });
});

// A 1000 kg car on a floor 1000 long (25 m), 7.5 m from a post at its start, driving away at 5 m/s with its 2000 N/m
// spring at its natural length (the post to its near face: 300 − 28 = 272 units, 6.8 m). ω = √2 rad/s.
const road: Scene = {
  version: 2, g: 9.8, pulleys: [], ropes: [], appliedForces: [], tethers: [], pieces: [],
  surfaces: [{ id: "s1", x: 0, y: 400, length: 1000, angleDeg: 0, muS: 0.5, muK: 0.4 }],
  bodies: [{ id: "b1", label: "A", mass: 1000, surfaceId: "s1", s: 0.3, x: 0, y: 0, shape: "car", vx: 5, vy: 0 }],
  springs: [{ id: "k1", bodyId: "b1", end: 0, k: 2000, rest: 6.8 }],
};
// The solver's answer: nothing pulls it yet, so its forces balance and it keeps its speed at that instant.
const coasting: Analysis = {
  supported: true, drive: 0, maxStaticFriction: 0, regime: "static", acceleration: 0, tension: null, motion: [],
  hint: "The car sets off to the right at 5.0 m/s with the spring at its natural length, so nothing pulls it yet.",
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 9800, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 9800, angleDeg: 90, exertedBy: "s1", regime: null },
  ],
};
const carOmega = Math.SQRT2, reach = 5 / carOmega; // 3.54 m: ½mv² = ½kx²

describe("a car let go moving on a spring", () => {
  it("plays when its forces balance at the start: the car moves the way it drives, with a = 0", () => {
    const answer = playable(road, coasting);
    expect(answer).toMatchObject({ regime: "moving", acceleration: 0, motion: [{ bodyId: "b1", directionDeg: 0, acceleration: 0 }] });
    // An answer that already sets it off, or a scene where nothing moves, stays as it is.
    const pulled = { ...coasting, regime: "moving" as const, acceleration: 2, motion: [{ bodyId: "b1", directionDeg: 180 }] };
    expect(withSpringMotion(road, pulled)).toBe(pulled);
    const parked = { ...road, bodies: [{ ...road.bodies[0], vx: 0 }] };
    expect(withSpringMotion(parked, coasting)).toBe(coasting);
  });

  it("stretches the spring until it stops the car, then swings back through the start at the same speed", () => {
    const answer = playable(road, coasting), run = springRun(road, answer)!;
    expect(run.omega).toBeCloseTo(carOmega, 9);
    // It passes the natural length at 5 m/s a quarter swing after the unseen turning point behind it.
    expect(run.swings[0].start).toBeCloseTo(-Math.PI / 2 / carOmega, 9);
    expect(springKinematics(run, 0).x).toBeCloseTo(0, 9);
    expect(springKinematics(run, 0).v).toBeCloseTo(5, 9);
    expect(laneSpeedAt(road, answer, 0)).toBeCloseTo(5, 9);
    // The first turn, a quarter swing on: stretched v0/ω = 3.54 m, at rest for an instant, the spring pulling k·x = 7071 N.
    const turn = firstTurn(run);
    expect(turn).toBeCloseTo(Math.PI / 2 / carOmega, 9);
    expect(motionAt(road, answer, turn).x).toBeCloseTo(reach, 9);
    expect(motionAt(road, answer, turn).v).toBeCloseTo(0, 9);
    const spring = (t: number) => force(springForcesAt(run, answer, t).forces, "spring");
    expect(spring(0).magnitude).toBe(0);
    expect(spring(turn)).toMatchObject({ angleDeg: 180 });
    expect(spring(turn).magnitude).toBeCloseTo(2000 * reach, 6);
    expect(answerAt(road, answer, turn).acceleration).toBeCloseTo(-2 * reach, 9);
    // Its arrow reads the spring's force of the instant; at the start, at its natural length, it has none.
    const springLabel = (t: number) => labelsNow(springSceneAt(road, run, t), road, answer, 1, [], t).find(({ color }) => color === "force-spring")?.text;
    expect(springLabel(turn)).toBe("Fs = 7071.1 N");
    expect(springLabel(0)).toBeUndefined();
    // Driving at a post at the floor's end, its free-body sums still add up as the spring pushes it back.
    const atEnd = { ...road, bodies: [{ ...road.bodies[0], s: 0.7 }], springs: [{ ...road.springs[0], end: 1 as const }] }, toward = playable(atEnd, coasting);
    for (const t of [0.4, 1.5, 3]) expect(freeBodyOf(atEnd, freeBodyAnswerAt(atEnd, toward, t), "b1")!.rows.every(({ balanced }) => balanced)).toBe(true);
    expect(labelsNow(flat, flat, moving, 1, [], 0).find(({ color }) => color === "force-spring")?.text).toBe("Fs = 10.0 N");
    // Back through the start a half swing later, the other way at 5 m/s, squeezing the spring as far.
    expect(springKinematics(run, turn + Math.PI / carOmega / 2).v).toBeCloseTo(-5, 9);
    expect(springKinematics(run, turn + Math.PI / carOmega).x).toBeCloseTo(-reach, 9);
    // Nothing rubs it, so it swings until the run's cap, and the gauge's track spans the largest pull it reaches.
    expect(run.duration).toBe(SPRING_RUN_MAX);
    expect(travelTime(road, answer)).toBe(SPRING_RUN_MAX);
    expect(springGaugeAt(run, answer, 0)).toMatchObject({ drive: expect.closeTo(0, 9), regime: "moving", hint: coasting.hint });
    expect(springGaugeAt(run, answer, 0).full).toBeCloseTo(2000 * reach, 6);
  });

  it("let go already stretched, reaches √(x0² + m·v0²/k) and names the car where a limit stops it", () => {
    // Stretched 1 m (natural length 5.8 m): the spring pulls 2000 N back, 2 m/s² toward the post.
    const stretched = { ...road, springs: [{ ...road.springs[0], rest: 5.8 }] };
    const pulled: Analysis = { ...coasting, regime: "moving", acceleration: 2, drive: -2000, motion: [{ bodyId: "b1", directionDeg: 180 }], forces: [...coasting.forces, { bodyId: "b1", type: "spring", magnitude: 2000, angleDeg: 180, exertedBy: "k1", regime: null }] };
    const run = springRun(stretched, pulled)!;
    expect(run.direction).toBe(-1);
    expect(springKinematics(run, 0)).toMatchObject({ x: expect.closeTo(1, 9), v: expect.closeTo(5, 9) });
    expect(motionAt(stretched, pulled, firstTurn(run)).x).toBeCloseTo(Math.sqrt(1 + 1000 * 25 / 2000), 9);
    // The `v` lane points the way `a` does: the car's 5 m/s away from the post reads −5 along it.
    expect(laneSpeedAt(stretched, pulled, 0)).toBeCloseTo(-5, 9);
    // Driving at the post on a soft spring, it squeezes the spring as short as it goes and stops there.
    const toward = { ...road, bodies: [{ ...road.bodies[0], vx: -5 }], springs: [{ ...road.springs[0], k: 100 }] };
    const squeezing = playable(toward, coasting), stopped = springRun(toward, squeezing)!;
    expect(stopped.stopped).toBe(true);
    expect(stopSentence(stopped, squeezing)).toBe("At x = -6.20 m the spring is squeezed as short as it goes, so the car stops.");
  });
});
