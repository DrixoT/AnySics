import { describe, expect, it } from "vitest";
import type { Analysis, StudentForce } from "../analyze/api";
import { bodyPose, isWall, supportSurface, surfaceNormal } from "../scene/geometry";
import { presets } from "../scene/presets";
import { ACCELERATION_PX, accelerationArrow, accelerationSpots, accelerationSymbol, bodyAcceleration, forceStart, forcesOnly } from "./acceleration";

const reference = (values: Partial<Analysis> = {}): Analysis => ({ supported: true, forces: [], drive: 0, maxStaticFriction: 0, regime: "moving", acceleration: 3.2, motion: [{ bodyId: "b1", directionDeg: 210 }], hint: "", ...values });
const a = (bodyId: string, angleDeg: number, values: Partial<StudentForce> = {}): StudentForce => ({ id: `a-${bodyId}`, bodyId, type: "acceleration", exertedBy: "", angleDeg, ...values });
const distanceToSegment = (point: { x: number; y: number }, from: { x: number; y: number }, to: { x: number; y: number }) => {
  const dx = to.x - from.x, dy = to.y - from.y, t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
};

describe("a body's real acceleration", () => {
  it("is the motion's direction and size, the scene's size when the motion gives none, and null when the body keeps still", () => {
    expect(bodyAcceleration(reference(), "b1")).toEqual({ angleDeg: 210, size: 3.2 });
    expect(bodyAcceleration(reference({ motion: [{ bodyId: "b1", directionDeg: 90, acceleration: -1.5 }] }), "b1")).toEqual({ angleDeg: 90, size: 1.5 });
    expect(bodyAcceleration(reference(), "b2")).toBeNull();
    expect(bodyAcceleration(reference({ regime: "static", acceleration: 0, motion: [] }), "b1")).toBeNull();
    expect(bodyAcceleration(reference({ acceleration: 0 }), "b1")).toBeNull();
  });

  it("leaves the `a` arrows out of the forces", () => {
    const weight: StudentForce = { id: "w", bodyId: "b1", type: "gravity", exertedBy: "earth", angleDeg: 270 };
    expect(forcesOnly([weight, a("b1", 210)])).toEqual([weight]);
  });
});

describe("the `a` arrow", () => {
  it("turns about its middle and is 44 screen px long at any zoom", () => {
    expect(accelerationArrow({ x: 100, y: 100 }, 0, 2)).toMatchObject({ tail: { x: 89, y: 100 }, tip: { x: 111, y: 100 } });
    const up = accelerationArrow({ x: 100, y: 100 }, 90, 1);
    expect(up.tip.x).toBeCloseTo(100);
    expect(up.tip.y).toBeCloseTo(100 - ACCELERATION_PX / 2);
  });

  it("writes its symbol beside its middle, on the side away from the body", () => {
    expect(accelerationSymbol({ x: 100, y: 100 }, 0, 1, { x: 100, y: 150 })).toEqual({ x: 100, y: 88 });
    expect(accelerationSymbol({ x: 100, y: 100 }, 180, 1, { x: 100, y: 150 }).y).toBeCloseTo(88);
    expect(accelerationSymbol({ x: 100, y: 100 }, 90, 1, { x: 40, y: 100 }).x).toBeCloseTo(112);
  });
});

describe("where the `a` arrow is drawn", () => {
  it("is beside its body, never in the ground under it, and nearer its own body than any other", () => {
    for (const scene of presets) {
      const spots = accelerationSpots(scene, [], 1);
      for (const body of scene.bodies) {
        const pose = bodyPose(scene, body), spot = spots[body.id], surface = supportSurface(scene, body);
        expect(spot, `${scene.bodies.length} bodies, ${body.id}`).toBeDefined();
        if (surface && !isWall(surface)) {
          const out = surfaceNormal(surface);
          expect((spot.x - pose.x) * out.x + (spot.y - pose.y) * out.y).toBeGreaterThan(-1e-9);
        }
        for (const other of scene.bodies.filter(({ id }) => id !== body.id)) {
          const there = bodyPose(scene, other);
          expect(Math.hypot(spot.x - pose.x, spot.y - pose.y)).toBeLessThanOrEqual(Math.hypot(spot.x - there.x, spot.y - there.y) + 1e-9);
        }
      }
    }
  });

  it("never depends on the answer: the `a` arrows drawn, whichever way, leave it where it is", () => {
    const scene = presets[1], body = scene.bodies[0].id, still = accelerationSpots(scene, [], 1.5);
    expect(accelerationSpots(scene, [a(body, 210)], 1.5)).toEqual(still);
    expect(accelerationSpots(scene, [a(body, 30, { magnitude: 3 })], 1.5)).toEqual(still);
  });

  it("moves off a force arrow drawn through it, with its symbol", () => {
    const scene = presets[0], body = scene.bodies[0], pose = bodyPose(scene, body), first = accelerationSpots(scene, [], 1)[body.id];
    const toward = Math.atan2(-(first.y - pose.y), first.x - pose.x) * 180 / Math.PI;
    const push: StudentForce = { id: "p", bodyId: body.id, type: "applied", exertedBy: "", angleDeg: toward };
    const moved = accelerationSpots(scene, [push], 1)[body.id], start = forceStart(scene, push)!.start, way = toward * Math.PI / 180;
    const end = { x: start.x + Math.cos(way) * 102, y: start.y - Math.sin(way) * 102 };
    expect(moved).not.toEqual(first);
    expect(distanceToSegment(first, start, end)).toBeLessThan(ACCELERATION_PX / 2);
    expect(distanceToSegment(moved, start, end)).toBeGreaterThanOrEqual(ACCELERATION_PX / 2 + 16 - 1e-9);
  });
});
