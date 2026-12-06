import { describe, expect, it } from "vitest";
import { BODY_SIZE, TETHER_MIN, bodyPose, pointOnSurface, tetherGeometry, tetherPoints } from "../scene/geometry";
import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { displacement, movesOf, runEnd, runSceneAt } from "./displacement";
import { weighsPull } from "./gauge";
import { endSceneForAnswer, layoutAnalyzeLabels, tetherBox, tetherTensions } from "./labels";
import { analyzeLiveText } from "./AnalyzeLayer";

/** Preset 20: a 2 kg block on a smooth 30° slope, held still by a rope to a post at the top. */
const tied = presets.at(-1)!;
const held: Analysis = {
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 17.0, angleDeg: 120, exertedBy: "s1", regime: null },
    { bodyId: "b1", type: "tension", magnitude: 9.8, angleDeg: 30, exertedBy: "t1", regime: null },
  ],
  drive: -9.8, maxStaticFriction: 0, regime: "static", acceleration: 0, tension: 9.8, motion: [],
  hint: "The rope to the post pulls the block up the slope with 9.8 N, so it stays put.",
};

describe("a rope to a post in Analyze", () => {
  it("is preset 20, and the gauge stands down while it can hold a block", () => {
    expect(tied.tethers).toEqual([{ id: "t1", bodyId: "b1", end: 1 }]);
    expect(weighsPull(tied)).toBe(false);
    expect(weighsPull({ ...tied, tethers: [] })).toBe(true);
  });

  it("puts its pull's value on its block's tension arrow", () => {
    expect(tetherTensions(tied, held)).toEqual([{ rope: tied.tethers[0], tension: 9.8, bodyId: "b1" }]);
    const labels = layoutAnalyzeLabels(endSceneForAnswer(tied, held), held, 1);
    expect(labels.filter(({ kind }) => kind === "tension").map(({ text, bodyId }) => ({ text, bodyId }))).toEqual([{ text: "T = 9.8 N", bodyId: "b1" }]);
    // The screen reader hears it too, though the block stays put.
    expect(analyzeLiveText(held, tied)).toBe("a 0 m/s² T 9.8 N");
    expect(analyzeLiveText({ ...held, forces: held.forces.slice(0, 2) }, tied)).toBe("a 0 m/s²");
  });

  it("goes slack as a push drives its block up toward the post, which stops it just short", () => {
    const pushed: Scene = { ...tied, appliedForces: [{ id: "f1", bodyId: "b1", magnitude: 30, angleDeg: 30 }] };
    const climbing: Analysis = { ...held, forces: held.forces.filter(({ type }) => type !== "tension"), regime: "moving", acceleration: 10.1, tension: 0, motion: [{ bodyId: "b1", directionDeg: 30 }] };
    const moves = movesOf(pushed, climbing), end = runEnd(pushed, moves), last = runSceneAt(pushed, moves, end, end, climbing);
    const top = pointOnSurface(pushed.surfaces[0], 1), pose = bodyPose(last, last.bodies[0]);
    const gap = Math.hypot(top.x - pose.x, top.y - pose.y);
    // The block's centre sits half a block below the surface's line (the slope's normal), so measure along the slope.
    expect(Math.sqrt(gap * gap - (BODY_SIZE / 2) ** 2) - BODY_SIZE / 2).toBeCloseTo(TETHER_MIN, 0);
    // Its rope keeps its length from the start, so it sags in the frame and in the box labels keep clear of.
    const layout = tetherGeometry(last, last.tethers[0])!;
    expect(last.tethers[0].length).toBeCloseTo(tetherGeometry(pushed, pushed.tethers[0])!.length);
    const sag = tetherPoints(layout, last.tethers[0].length), box = tetherBox(last, last.tethers[0])!;
    expect(sag.length).toBeGreaterThan(4);
    for (let index = 0; index < sag.length; index += 2) {
      expect(sag[index]).toBeGreaterThanOrEqual(box.x - 1e-9); expect(sag[index]).toBeLessThanOrEqual(box.x + box.width + 1e-9);
      expect(sag[index + 1]).toBeGreaterThanOrEqual(box.y - 1e-9); expect(sag[index + 1]).toBeLessThanOrEqual(box.y + box.height + 1e-9);
    }
  });

  it("stops a block lifted toward its hook just under the hook", () => {
    const hung: Scene = {
      version: 2, g: 9.8, surfaces: [],
      bodies: [{ id: "b1", label: "A", mass: 1, surfaceId: null, s: 0, x: 400, y: 300 }],
      pulleys: [], ropes: [], appliedForces: [], springs: [],
      tethers: [{ id: "t1", bodyId: "b1", end: "hook", hookY: 300 - BODY_SIZE / 2 - 60 }],
    };
    const rise = displacement(hung, hung.bodies[0], 90, 100, 2);
    expect(rise.y).toBeCloseTo(-(60 - TETHER_MIN));
  });
});
