import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { bodyPose, pulleyRadius } from "../scene/geometry";
import { displacement, ropeDisplacements } from "./displacement";

describe("analyze displacement", () => {
  it("uses s = 1/2 a t squared and the 220 px travel cap", () => {
    const scene = structuredClone(presets[3]), body = scene.bodies[0];
    expect(displacement(scene, body, 90, 2, 1).y).toBeCloseTo(-40);
    expect(Math.hypot(...Object.values(displacement(scene, body, 0, 100, 2)) as [number, number])).toBeLessThanOrEqual(220);
  });

  it("reserves the body edge and pulley clearance on a surface", () => {
    const scene = structuredClone(presets[2]), body = scene.bodies[0], surface = scene.surfaces[0];
    body.s = 0.8;
    const move = displacement(scene, body, 0, 100, 2), expected = (1 - body.s) * surface.length - 28 - pulleyRadius(scene, scene.pulleys[0]) - 4;
    expect(move.x).toBeCloseTo(expected);
    expect(bodyPose(scene, body).x + move.x).toBeLessThan(surface.x + surface.length - 28);
  });

  it("keeps a hanging body inside the action band", () => {
    const scene = structuredClone(presets[3]), body = scene.bodies[0];
    body.y = 300;
    const move = displacement(scene, body, 270, 100, 2);
    expect(bodyPose(scene, body).y + move.y + 28).toBeLessThanOrEqual(640 - 104);
  });

  it("couples the Atwood bodies to the shorter allowed rope travel", () => {
    const scene = structuredClone(presets[3]);
    scene.bodies[0].y = 488; scene.bodies[1].y = 340;
    const shifts = ropeDisplacements(scene, [{ body: scene.bodies[0], directionDeg: 270 }, { body: scene.bodies[1], directionDeg: 90 }], 100, 2);
    expect(Math.hypot(shifts[0].x, shifts[0].y)).toBeCloseTo(20);
    expect(Math.hypot(shifts[1].x, shifts[1].y)).toBeCloseTo(20);
  });

  it("couples preset 3 incline and hanging bodies to the same clamped travel", () => {
    const scene = structuredClone(presets[2]);
    scene.bodies[0].s = 0.8;
    scene.bodies[1].y = 340;
    const shifts = ropeDisplacements(scene, [{ body: scene.bodies[0], directionDeg: 0 }, { body: scene.bodies[1], directionDeg: 270 }], 100, 2);
    expect(Math.hypot(shifts[0].x, shifts[0].y)).toBeCloseTo(48);
    expect(Math.hypot(shifts[1].x, shifts[1].y)).toBeCloseTo(48);
  });
});
