import { describe, expect, it } from "vitest";
import type { Analysis, StudentForce } from "../analyze/api";
import { presets } from "../scene/presets";
import { agrees, planPlay, playedAngle, playedShift, playedSize, PLAY_MAX_SECONDS, PLAY_REACH_METRES } from "./playForces";

/** Preset 3: block A (2 kg) on a 30° incline with μk 0.30, tied over the pulley to block B (3 kg) hanging. */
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
  motion: [{ bodyId: "b1", directionDeg: 30 }, { bodyId: "b2", directionDeg: 270 }],
  hint: "",
};
const scene = presets[2];
const drawn = (bodyId: string, type: StudentForce["type"], angleDeg: number, magnitude?: number): StudentForce => ({ id: `${bodyId}-${type}-${angleDeg}`, bodyId, type, exertedBy: "", angleDeg, magnitude });
const correct = incline.forces.map((force) => drawn(force.bodyId, force.type, force.angleDeg));

describe("play my forces", () => {
  it("plays an arrow Check calls right (within 10°) as the real force, and one further off as drawn", () => {
    const sloppy = correct.map((force) => force.bodyId === "b1" && force.type === "gravity" ? { ...force, angleDeg: 262 } : force);
    expect(playedAngle(sloppy[0], incline)).toBe(270);
    expect(planPlay(scene, sloppy, incline).matches).toBe(true);
    expect(playedAngle({ ...sloppy[0], angleDeg: 255 }, incline)).toBe(255);
  });

  it("plays a correct diagram just like the real motion", () => {
    const plan = planPlay(scene, correct, incline);
    expect(plan.matches).toBe(true);
    expect(plan.verdict).toBe("Your forces move the blocks just as the real ones do.");
    for (const body of plan.bodies) expect(agrees(body.mine, body.real)).toBe(true);
  });

  it("plays the forces alone: an acceleration arrow (a) drawn, whichever way, changes nothing", () => {
    const accel = (bodyId: string, angleDeg: number): StudentForce => ({ id: `${bodyId}-a`, bodyId, type: "acceleration", exertedBy: "", angleDeg, magnitude: 9 });
    expect(planPlay(scene, [...correct, accel("b1", 30), accel("b2", 90)], incline)).toEqual(planPlay(scene, correct, incline));
  });

  it("uses the student's size, else the real force's, else the block's weight", () => {
    const block = scene.bodies[0];
    expect(playedSize(drawn("b1", "normal", 90, 5), block, incline, 9.8)).toBe(5);
    expect(playedSize(drawn("b1", "normal", 90), block, incline, 9.8)).toBeCloseTo(16.97);
    expect(playedSize(drawn("b1", "motion", 30), block, incline, 9.8)).toBeCloseTo(block.mass * 9.8);
  });

  it("sends the block another way when the normal force points straight up (N = mg thinking)", () => {
    const forces = correct.map((force) => force.bodyId === "b1" && force.type === "normal" ? { ...force, angleDeg: 90 } : force);
    const plan = planPlay(scene, forces, incline);
    expect(plan.matches).toBe(false);
    expect(plan.verdict).toBe("Your forces push block A into the slope, but the real one moves along it.");
  });

  it("says when the student's forces cancel out on a block that really moves", () => {
    const forces = [drawn("b2", "gravity", 270), drawn("b2", "tension", 90, 29.4), ...correct.filter(({ bodyId }) => bodyId === "b1")];
    expect(planPlay(scene, forces, incline).verdict).toBe("Your forces cancel out on block B, but the real one speeds up.");
  });

  it("flags a force of motion on a block the real forces hold still", () => {
    const still: Analysis = { ...incline, regime: "static", acceleration: 0, motion: [] };
    const forces = [drawn("b1", "gravity", 270, 19.6), drawn("b1", "normal", 120, 16.97), drawn("b1", "motion", 30)];
    const single = { ...scene, bodies: scene.bodies.slice(0, 1), ropes: [] };
    expect(planPlay(single, forces, still).verdict).toBe("Your forces would move the block, but the real forces hold it still.");
  });

  it("keeps the play on screen: the fastest block travels PLAY_REACH_METRES", () => {
    const plan = planPlay(scene, correct, incline);
    const fastest = Math.max(...plan.bodies.map(({ mine, real }) => Math.max(Math.hypot(mine.x, mine.y), Math.hypot(real.x, real.y))));
    expect(0.5 * fastest * plan.seconds ** 2).toBeLessThanOrEqual(PLAY_REACH_METRES + 1e-9);
    expect(plan.seconds).toBeLessThanOrEqual(PLAY_MAX_SECONDS);
  });

  it("moves the drawn block by s = ½at², up on screen when a points up", () => {
    expect(playedShift({ x: 0, y: 2 }, 1)).toEqual({ dx: 0, dy: -40 });
    expect(playedShift({ x: 1, y: 0 }, 2)).toEqual({ dx: 80, dy: -0 });
  });

  it("lifts a block off a slope when its normal force is too big", () => {
    const forces = correct.map((force) => force.bodyId === "b1" && force.type === "normal" ? { ...force, magnitude: 40 } : force);
    expect(planPlay(scene, forces, incline).verdict).toBe("Your forces lift block A off the slope, but the real one stays on it.");
  });
});

describe("play my forces on a round body", () => {
  it("names a ball as a ball", () => {
    const ball = { ...scene, bodies: scene.bodies.map((body) => body.id === "b1" ? { ...body, shape: "ball" as const } : body) };
    const alone = { ...ball, bodies: ball.bodies.filter(({ id }) => id === "b1"), ropes: [], pulleys: [] };
    const moving: Analysis = { ...incline, forces: incline.forces.filter(({ bodyId }) => bodyId === "b1"), motion: [{ bodyId: "b1", directionDeg: 30 }] };
    expect(planPlay(alone, [], moving).verdict).toBe("Your forces cancel out on the ball, but the real one speeds up.");
    expect(planPlay(ball, [], incline).verdict).toContain("ball A");
  });
});
