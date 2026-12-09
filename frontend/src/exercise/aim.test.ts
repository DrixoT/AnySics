import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import { CHECK_ANGLE_DEG, SNAP_DEG, aimTargets, angleGap, snapAim, snappedTarget, stepAim } from "./aim";
import { keyboardAngle } from "./useExerciseState";

const preset = (file: number) => structuredClone(presets[file - 1]);
const has = (targets: number[], deg: number, within = 1e-6) => targets.some((target) => angleGap(target, deg) < within);

describe("aim targets", () => {
  it("are the four straight directions for a block on level ground, plus its push", () => {
    const scene = preset(1);
    expect(aimTargets(scene, scene.bodies[0])).toEqual([0, 90, 180, 270]);
    scene.appliedForces[0].angleDeg = 20;
    expect(aimTargets(scene, scene.bodies[0])).toEqual([0, 20, 90, 180, 200, 270]);
  });

  it("add along and across the slope a block rests on", () => {
    const scene = preset(3), targets = aimTargets(scene, scene.bodies[0]);
    for (const deg of [0, 30, 90, 120, 180, 210, 270, 300]) expect(has(targets, deg), `${deg}°`).toBe(true);
    // The hanging block's rope runs straight up: nothing but the four straight directions.
    expect(aimTargets(scene, scene.bodies[1])).toEqual([0, 90, 180, 270]);
  });

  it("add a pendulum's rope, toward its hook and away", () => {
    // The preset's rope hangs 30° from straight down (to within a thousandth of a degree).
    const scene = preset(22), targets = aimTargets(scene, scene.bodies[0]);
    expect(has(targets, 120, .01)).toBe(true);
    expect(has(targets, 300, .01)).toBe(true);
  });

  it("add the line a body already moves along", () => {
    const scene: Scene = preset(1);
    scene.bodies[0] = { ...scene.bodies[0], vx: 3, vy: 3 };
    expect(has(aimTargets(scene, scene.bodies[0]), 45)).toBe(true);
    expect(has(aimTargets(scene, scene.bodies[0]), 225)).toBe(true);
  });
});

describe("snapping an aimed arrow", () => {
  const slope = [0, 30, 90, 120, 180, 210, 270, 300];
  it("snaps within 10° to the nearest direction and leaves the rest free", () => {
    expect(snapAim(87, slope)).toBe(90);
    expect(snapAim(-3, slope)).toBe(0);
    expect(snapAim(357.5, slope)).toBe(0);
    expect(snapAim(26, slope)).toBe(30);
    expect(snapAim(16, slope)).toBe(16);
    expect(snapAim(-100, slope)).toBe(270);
    expect(snapAim(-105, slope)).toBe(255);
    // Between two directions it takes the nearer one.
    expect(snapAim(4, [0, 5])).toBe(5);
  });

  it("tells which direction an arrow lies along", () => {
    expect(snappedTarget(120, slope)).toBe(120);
    expect(snappedTarget(121, slope)).toBeNull();
  });

  it("stops a key step on the first direction it would pass, either way round", () => {
    expect(stepAim(45, -5, slope)).toBe(40);
    expect(stepAim(33, -5, slope)).toBe(30);
    expect(stepAim(2, -5, slope)).toBe(0);
    expect(stepAim(358, 5, slope)).toBe(0);
    expect(stepAim(25, 5, slope)).toBe(30);
    expect(stepAim(30, 5, slope)).toBe(35);
  });

  it("lets the arrow keys reach a slope's direction that 5° steps skip", () => {
    const steep = [0, 37, 90, 127, 180, 217, 270, 307];
    let angle = 45;
    angle = keyboardAngle(angle, "ArrowRight", false, steep)!;
    angle = keyboardAngle(angle, "ArrowRight", false, steep)!;
    expect(angle).toBe(37);
    expect(keyboardAngle(angle, "ArrowRight", false, steep)).toBe(32);
  });
});

describe("Check's angle tolerance", () => {
  it("is 10°, as ANGLE_TOLERANCE_DEG in the backend's compare.py, and the aim snaps within it", () => {
    expect(CHECK_ANGLE_DEG, "change ANGLE_TOLERANCE_DEG in backend/app/solver/compare.py with it").toBe(10);
    expect(SNAP_DEG).toBe(CHECK_ANGLE_DEG);
  });
});
