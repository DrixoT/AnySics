import { describe, expect, it } from "vitest";
import { BODY_SIZE, PX_PER_METRE } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { movesOf, runEnd, runSceneAt, ROUND_RADIUS_M } from "./displacement";
import { weighsPull } from "./gauge";

/** A 2 kg ball on a 30° incline that rises to the right, set going down it (to the lower left). */
const incline: Scene = {
  version: 2, g: 9.8,
  surfaces: [{ id: "s1", x: 100, y: 500, length: 500, angleDeg: 30, muS: .5, muK: .4 }],
  bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: .7, x: 0, y: 0, shape: "ball" }],
  pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [],
};
/** The answer with friction up the slope (or none), the ball moving down it at `acceleration`. */
const down = (friction: { magnitude: number; regime: "static" | "kinetic" } | null, acceleration: number): Analysis => ({
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 16.97, angleDeg: 120, exertedBy: "s1", regime: null },
    ...(friction ? [{ bodyId: "b1", type: "friction" as const, magnitude: friction.magnitude, angleDeg: 30, exertedBy: "s1", regime: friction.regime }] : []),
  ],
  drive: 9.8, maxStaticFriction: 8.49, regime: "moving", acceleration, tension: null,
  motion: [{ bodyId: "b1", directionDeg: 210 }], hint: "",
});
const rolls = down({ magnitude: 2.8, regime: "static" }, 3.5), slips = down({ magnitude: 1.36, regime: "kinetic" }, 4.22), slides = down(null, 4.9);
const at = (answer: Analysis, t: number) => { const moves = movesOf(incline, answer), end = runEnd(incline, moves); return runSceneAt(incline, moves, Math.min(t, end), end).bodies[0]; };

describe("a round body in Analyze", () => {
  it("rolls with static friction, slips with kinetic friction and slides unturned without friction", () => {
    expect(movesOf(incline, rolls)[0].spin).toBe("roll");
    // Kinetic friction up the slope turns it the way it rolls down (anticlockwise on screen) at f/(k·m·r).
    expect(movesOf(incline, slips)[0].spin).toBeCloseTo(-1.36 / (2 / 5 * 2 * ROUND_RADIUS_M) * 180 / Math.PI, 6);
    expect(movesOf(incline, slides)[0].spin).toBeUndefined();
    expect(movesOf({ ...incline, bodies: [{ ...incline.bodies[0], shape: undefined }] }, rolls)[0].spin).toBeUndefined();
  });

  it("turns a rolling ball by its travel over its radius, anticlockwise as it rolls to the left", () => {
    const ball = at(rolls, 1), travelled = (ball.s - incline.bodies[0].s) * 500;
    expect(-travelled).toBeCloseTo(0.5 * 3.5 * PX_PER_METRE, 6);
    expect(ball.turnDeg).toBeCloseTo(travelled / (BODY_SIZE / 2) * 180 / Math.PI, 6);
    expect(ball.turnDeg!).toBeLessThan(0);
  });

  it("turns a slipping ball by ½·α·t², less than rolling the same way would", () => {
    const ball = at(slips, 1), rolled = (ball.s - incline.bodies[0].s) * 500 / (BODY_SIZE / 2) * 180 / Math.PI;
    expect(ball.turnDeg).toBeCloseTo(0.5 * (movesOf(incline, slips)[0].spin as number), 6);
    expect(ball.turnDeg!).toBeLessThan(0);
    expect(Math.abs(ball.turnDeg!)).toBeLessThan(Math.abs(rolled));
  });

  it("leaves a sliding ball unturned", () => {
    expect(at(slides, 1).turnDeg).toBeUndefined();
  });

  it("stands the net-pull gauge down while a round body rests on a rough surface", () => {
    expect(weighsPull(incline)).toBe(false);
    expect(weighsPull({ ...incline, surfaces: [{ ...incline.surfaces[0], muS: 0, muK: 0 }] })).toBe(true);
    expect(weighsPull({ ...incline, bodies: [{ ...incline.bodies[0], shape: undefined }] })).toBe(true);
  });
});
