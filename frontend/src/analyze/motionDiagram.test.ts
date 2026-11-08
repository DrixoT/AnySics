import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { motionDiagram, visibleDots } from "./motionDiagram";
import { ropeDisplacements } from "./displacement";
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

  it("samples linked bodies from the same clamped rope travel the animation uses", () => {
    const scene = structuredClone(presets[2]);
    scene.bodies[0].s = 0.8; scene.bodies[1].y = 340;
    const answer: Analysis = { ...moving, acceleration: 30, motion: [{ bodyId: "b1", directionDeg: 30 }, { bodyId: "b2", directionDeg: 270 }] };
    const members = answer.motion.map(({ bodyId, directionDeg }) => ({ body: scene.bodies.find(({ id }) => id === bodyId)!, directionDeg }));
    const dots = motionDiagram(scene, answer);
    expect(dots).toHaveLength(16);
    let clamped = 0;
    for (const dot of dots) {
      const index = members.findIndex(({ body }) => body.id === dot.bodyId), shift = ropeDisplacements(scene, members, answer.acceleration, dot.progress * 2)[index];
      const unclamped = 0.5 * answer.acceleration * (dot.progress * 2) ** 2 * 40;
      if (Math.hypot(shift.x, shift.y) < unclamped - 1e-6) clamped++;
      const start = bodyPose(scene, members[index].body), hanging = index === 1 ? -10 : 0;
      expect(dot.x).toBeCloseTo(start.x + shift.x + hanging);
      expect(dot.y).toBeCloseTo(start.y + shift.y);
    }
    expect(clamped).toBeGreaterThan(0);
  });

  it("never paints a dot over a body", () => {
    const scene = structuredClone(presets[2]), pose = bodyPose(scene, scene.bodies[1]);
    const dot = (x: number, y: number) => ({ bodyId: "b2", x, y, progress: 1, opacity: 1 });
    expect(visibleDots([dot(pose.x, pose.y), dot(pose.x + 33, pose.y), dot(pose.x + 35, pose.y)], scene).map(({ x }) => x - pose.x)).toEqual([35]);
  });
});
