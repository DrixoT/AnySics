import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { displacement } from "./displacement";

describe("analyze displacement", () => {
  it("uses s = 1/2 a t squared and clamps travel to 220 pixels", () => {
    const scene = structuredClone(presets[3]), body = scene.bodies[1];
    expect(displacement(scene, body, 270, 2, 1).y).toBeCloseTo(40);
    expect(displacement(scene, body, 270, 100, 2).y).toBeLessThanOrEqual(220);
  });
  it("keeps a surface body within the ends of its surface", () => {
    const scene = structuredClone(presets[0]), body = scene.bodies[0];
    body.s = 0.95;
    const move = displacement(scene, body, 0, 100, 2);
    expect(move.x).toBeCloseTo(scene.surfaces[0].length * 0.05);
  });
});
