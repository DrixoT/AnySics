import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { motionDiagram } from "./motionDiagram";
import type { Analysis } from "./api";
import { bodyPose } from "../scene/geometry";

const moving: Analysis = { supported: true, forces: [], drive: 10, maxStaticFriction: 0, regime: "moving", acceleration: 2, motion: [{ bodyId: "b1", directionDeg: 0 }], hint: "" };

describe("motion diagram", () => {
  it("samples equal times with quadratic displacement", () => {
    const scene = structuredClone(presets[3]); scene.ropes = []; scene.pulleys = []; scene.bodies[0].surfaceId = null; scene.bodies[0].x = 300; scene.bodies[0].y = 300;
    const answer = { ...moving, motion: [{ bodyId: scene.bodies[0].id, directionDeg: 0 }] };
    const dots = motionDiagram(scene, answer), start = bodyPose(scene, scene.bodies[0]);
    expect(dots).toHaveLength(8);
    const distances = dots.map(({ x }) => x - start.x);
    expect(distances[1] / distances[0]).toBeCloseTo(4);
    expect((dots[2].x - dots[1].x) / (dots[0].x - start.x)).toBeCloseTo(5);
  });

  it("omits static motion and obeys the displacement clamp", () => {
    expect(motionDiagram(presets[0], { ...moving, regime: "static" })).toEqual([]);
    const scene = structuredClone(presets[3]); scene.ropes = []; scene.pulleys = []; scene.bodies[0].surfaceId = null; scene.bodies[0].x = 300; scene.bodies[0].y = 300;
    scene.bodies[0].x = 620;
    const dots = motionDiagram(scene, { ...moving, motion: [{ bodyId: scene.bodies[0].id, directionDeg: 0 }], acceleration: 100 });
    expect(dots[7].x).toBeLessThanOrEqual(620 + 220);
    expect(dots[7].x - dots[0].x).toBeLessThan(220);
  });
});
