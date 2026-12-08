import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { BODY_SIZE, blocksTouching, bodyPose, forceAnchor, pulleyRadius } from "../scene/geometry";
import type { Analysis, Force, Motion } from "./api";
import { PULLEY_GAP, PX_PER_METRE, movesOf, runEnd } from "./displacement";
import { COLLINEAR_GAP, aiForceSegments, endSceneForAnswer, layoutAnalyzeLabels, sceneAt } from "./labels";
import { motionAt, travelTime } from "./timeline";
import { SPRING_RUN_MAX, answerAt, springRun } from "./oscillation";
import { freeBodyOf } from "./freeBody";
import { planPlay } from "../exercise/playForces";
import { analyzeLiveText } from "./AnalyzeLayer";

const preset = (number: number) => structuredClone(presets[number - 1]);
const answer = (motion: Motion[], forces: Force[] = []): Analysis => ({ supported: true, forces, drive: 0, maxStaticFriction: 0, regime: motion.length ? "moving" : "static", acceleration: motion[0]?.acceleration ?? 0, motion, hint: "" });
const force = (bodyId: string, type: Force["type"], magnitude: number, angleDeg: number, exertedBy: string): Force => ({ bodyId, type, magnitude, angleDeg, exertedBy, regime: null });
const shift = (from: ReturnType<typeof bodyPose>, to: ReturnType<typeof bodyPose>) => Math.hypot(to.x - from.x, to.y - from.y);

// The solver's answer for preset 13 pushed with 40 N: the top block slips back on the base.
const slipping = answer([{ bodyId: "b1", directionDeg: 0, acceleration: 7.4275 }, { bodyId: "b2", directionDeg: 0, acceleration: 2.94 }]);

describe("each block at its own acceleration", () => {
  it("slides a slipping top block back until its centre is over the base's edge, and stops every block then", () => {
    const scene = preset(13), slip = 7.4275 - 2.94, end = Math.sqrt(2 * (BODY_SIZE / 2) / (slip * PX_PER_METRE));
    expect(runEnd(scene, movesOf(scene, slipping))).toBeCloseTo(end, 6);
    expect(travelTime(scene, slipping)).toBe(Math.floor(end * 100) / 100);
    const last = sceneAt(scene, slipping, 1), [base, top] = last.bodies;
    expect(top.s).toBeCloseTo(-BODY_SIZE / 2, 6);
    expect(bodyPose(last, top).x - bodyPose(last, base).x).toBeCloseTo(-BODY_SIZE / 2, 6);
    expect(shift(bodyPose(scene, scene.bodies[0]), bodyPose(last, base)) / PX_PER_METRE).toBeCloseTo(0.5 * 7.4275 * end * end, 6);
    expect(shift(bodyPose(scene, scene.bodies[1]), bodyPose(last, top)) / PX_PER_METRE).toBeCloseTo(0.5 * 2.94 * end * end, 6);
    expect(motionAt(scene, slipping, end, "b2").v).toBeCloseTo(2.94 * end, 6);
  });

  it("keeps a top block the answer leaves at rest in its ground place while its base slides out", () => {
    const scene = preset(13), moving = answer([{ bodyId: "b1", directionDeg: 0, acceleration: 5 }]), last = sceneAt(scene, moving, 1);
    expect(bodyPose(last, last.bodies[1]).x).toBeCloseTo(bodyPose(scene, scene.bodies[1]).x, 6);
    expect(last.bodies[1].s).toBeCloseTo(-BODY_SIZE / 2, 6);
  });

  it("stops the run when a block catches up with the next one on its surface", () => {
    const scene = preset(12);
    scene.bodies[1].s = .6;
    const gap = (.6 - .3) * scene.surfaces[0].length - BODY_SIZE, chasing = answer([{ bodyId: "b1", directionDeg: 0, acceleration: 3 }]);
    expect(runEnd(scene, movesOf(scene, chasing))).toBeCloseTo(Math.sqrt(2 * gap / (3 * PX_PER_METRE)), 6);
    const last = sceneAt(scene, chasing, 1);
    expect((last.bodies[1].s - last.bodies[0].s) * scene.surfaces[0].length).toBeCloseTo(BODY_SIZE, 6);
  });

  it("stops a block short of a pulley at either end of its surface, and a hanging block short of its pulley", () => {
    const scene = preset(10), table = answer([{ bodyId: "b1", directionDeg: 270, acceleration: 2.94 }, { bodyId: "b2", directionDeg: 180, acceleration: 2.94 }, { bodyId: "b3", directionDeg: 90, acceleration: 2.94 }]);
    const last = endSceneForAnswer(scene, table), [left, right] = scene.pulleys, radius = pulleyRadius(scene, left);
    expect(travelTime(scene, table)).toBeGreaterThan(.3);
    expect(bodyPose(last, last.bodies[1]).x - left.x).toBeGreaterThanOrEqual(radius + PULLEY_GAP + BODY_SIZE / 2 - 1e-6);
    expect(bodyPose(last, last.bodies[2]).y - BODY_SIZE / 2).toBeGreaterThanOrEqual(right.y + pulleyRadius(scene, right) + PULLEY_GAP - 1e-6);
    // Tied by ropes, all three travel the same distance.
    const travelled = [0, 1, 2].map((index) => shift(bodyPose(scene, scene.bodies[index]), bodyPose(last, last.bodies[index])));
    expect(travelled[0]).toBeCloseTo(travelled[1], 6);
    expect(travelled[2]).toBeCloseTo(travelled[1], 6);
  });

  it("uses each block's own acceleration in the free-body panel and in Play my forces", () => {
    const scene = preset(13);
    expect(freeBodyOf(scene, slipping, "b1")?.accel).toBeCloseTo(7.4275);
    expect(freeBodyOf(scene, slipping, "b2")).toMatchObject({ accel: 2.94, hanging: false, slopeDeg: 0 });
    expect(planPlay(scene, [], slipping).bodies.find(({ bodyId }) => bodyId === "b2")?.real.x).toBeCloseTo(2.94);
  });
});

describe("labels for several ropes and blocks", () => {
  it("gives each rope its own tension value", () => {
    const scene = preset(9), chain = answer([{ bodyId: "b1", directionDeg: 0, acceleration: 3.08 }, { bodyId: "b2", directionDeg: 0, acceleration: 3.08 }, { bodyId: "b3", directionDeg: 270, acceleration: 3.08 }], [
      force("b1", "tension", 10.08, 0, "r1"), force("b2", "tension", 10.08, 180, "r1"), force("b2", "tension", 20.16, 0, "r2"), force("b3", "tension", 20.16, 90, "r2"),
    ]);
    const labels = layoutAnalyzeLabels(endSceneForAnswer(scene, chain), chain, 1).filter(({ kind }) => kind === "tension").map(({ text }) => text);
    expect(labels.sort()).toEqual(["T = 10.1 N", "T = 20.2 N"]);
  });

  it("says each block's own a when blocks move apart, and each rope's T", () => {
    expect(analyzeLiveText(slipping, preset(13))).toBe("A a 7.43 m/s², B a 2.94 m/s²");
    const chain = { ...answer([{ bodyId: "b1", directionDeg: 0, acceleration: 3.08 }], [force("b1", "tension", 10.08, 0, "r1"), force("b2", "tension", 20.16, 0, "r2")]), tension: 10.08 };
    expect(analyzeLiveText(chain, preset(9))).toBe("a 3.08 m/s² T 10.1 N, 20.2 N");
  });

  it("gives blocks that move apart a badge each, and tied blocks one badge", () => {
    const badges = (scene: ReturnType<typeof preset>, shown: Analysis) => layoutAnalyzeLabels(endSceneForAnswer(scene, shown), shown, 1).filter(({ kind, hidden }) => kind === "acceleration" && !hidden).map(({ text }) => text);
    expect(badges(preset(13), slipping).sort()).toEqual(["a = 2.94 m/s²", "a = 7.43 m/s²"]);
    expect(badges(preset(10), answer([{ bodyId: "b1", directionDeg: 270, acceleration: 2.94 }, { bodyId: "b2", directionDeg: 180, acceleration: 2.94 }, { bodyId: "b3", directionDeg: 90, acceleration: 2.94 }]))).toEqual(["a = 2.94 m/s²"]);
  });
});

describe("a block hung from a hook spring", () => {
  it("swings straight down and back with no friction for the whole run", () => {
    const scene = preset(16), hung = answer([{ bodyId: "b1", directionDeg: 270, acceleration: 9.8 }], [force("b1", "gravity", 19.6, 270, "earth")]);
    const run = springRun(scene, hung)!, half = Math.PI / Math.sqrt(20 / 2);
    expect(run).toMatchObject({ theta: 90, kinetic: 0, holds: 0, settled: false });
    expect(run.duration).toBe(SPRING_RUN_MAX);
    expect(motionAt(scene, hung, half).x).toBeCloseTo(2 * 2 * 9.8 / 20, 6);
    expect(motionAt(scene, hung, 2 * half).x).toBeCloseTo(0, 6);
    expect(sceneAt(scene, hung, half / 2).bodies[0].y - scene.bodies[0].y).toBeCloseTo(2 * 9.8 / 20 * 2 * PX_PER_METRE, 6);
    // Released at its natural length, the spring's force grows from zero: twice the weight, upward, at the bottom.
    expect(answerAt(scene, hung, 0).forces.find(({ type }) => type === "spring")?.magnitude).toBe(0);
    expect(answerAt(scene, hung, half).forces.find(({ type }) => type === "spring")).toMatchObject({ magnitude: expect.closeTo(39.2, 6), angleDeg: 90 });
    expect(freeBodyOf(scene, answerAt(scene, hung, half), "b1")?.rows[0]).toMatchObject({ terms: "ΣF = mg − Fs", balanced: true });
  });
});

describe("arrows on touching and stacked blocks", () => {
  it("draws a force whose face a touching block covers as a push from the other side", () => {
    const scene = preset(12), [a, b] = scene.bodies, poseA = bodyPose(scene, a);
    expect(blocksTouching(scene, a).map(({ id }) => id)).toEqual([b.id]);
    const push = forceAnchor(scene, a, 0, 60);
    expect(push.pushed).toBe(true);
    expect(push.end.x).toBeCloseTo(poseA.x - BODY_SIZE / 2, 6);
    expect(push.start.x).toBeCloseTo(poseA.x - BODY_SIZE / 2 - 60, 6);
    expect(forceAnchor(scene, b, 0, 60).pushed).toBe(false);
    const stack = preset(13);
    expect(blocksTouching(stack, stack.bodies[0]).map(({ id }) => id)).toEqual(["b2"]);
    expect(blocksTouching(stack, stack.bodies[1]).map(({ id }) => id)).toEqual(["b1"]);
  });

  it("spreads arrows that overlap on one line, pointing the same way or opposite ways", () => {
    const scene = preset(13), forces = [force("b1", "gravity", 39.2, 270, "earth"), force("b1", "normal", 49, 90, "s1"), force("b1", "normal", 9.8, 270, "b2")];
    const xs = aiForceSegments(scene, answer([{ bodyId: "b1", directionDeg: 0, acceleration: 2.53 }], forces)).map(({ start }) => start.x).sort((first, second) => first - second);
    expect(xs[1] - xs[0]).toBeCloseTo(COLLINEAR_GAP, 6);
    expect(xs[2] - xs[1]).toBeCloseTo(COLLINEAR_GAP, 6);
  });
});

describe("the free-body panel on the new setups", () => {
  it("points ⊥ away from the surface and names θ on a falling slope", () => {
    const scene = preset(11), shown = answer([{ bodyId: "b1", directionDeg: 30, acceleration: 1.0649 }, { bodyId: "b2", directionDeg: 315, acceleration: 1.0649 }], [
      force("b2", "gravity", 29.4, 270, "earth"), force("b2", "normal", 20.79, 45, "s2"), force("b2", "friction", 3.12, 135, "s2"), force("b2", "tension", 14.48, 135, "r1"),
    ]);
    const view = freeBodyOf(scene, shown, "b2")!;
    expect(view.rows.map(({ terms }) => terms)).toEqual(["ΣF∥ = mg sin θ − f − T", "ΣF⊥ = N − mg cos θ"]);
    expect(view.acrossDeg).toBe(45);
  });

  it("keeps ⊥ pointing up from a floor for a block moving left", () => {
    const scene = preset(10), shown = answer([{ bodyId: "b2", directionDeg: 180, acceleration: 2.94 }], [
      force("b2", "gravity", 19.6, 270, "earth"), force("b2", "normal", 19.6, 90, "s1"), force("b2", "friction", 1.96, 0, "s1"), force("b2", "tension", 20.58, 180, "r1"), force("b2", "tension", 12.74, 0, "r2"),
    ]);
    expect(freeBodyOf(scene, shown, "b2")?.rows.map(({ terms }) => terms)).toEqual(["ΣF∥ = T − f − T", "ΣF⊥ = N − mg"]);
  });
});
