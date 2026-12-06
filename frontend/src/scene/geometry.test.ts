import { describe, expect, it } from "vitest";
import { presets } from "./presets";
import { constrainBodyDrag, snapTarget, ropeDrawingPath, bodyPose, elementBounds, forceAnchor, isWall, nearestSurface, pointOnSurface, pulleyRadius, ropePath, sceneBounds, surfaceNormal, BODY_SIZE } from "./geometry";
import type { Scene, Surface } from "./types";

describe("scene geometry", () => {
  it("projects positions at both ends and the midpoint of a flat surface", () => {
    const surface: Surface = { id:"s", x:10, y:20, length:100, angleDeg:0, muS:.5, muK:.4 };
    expect(pointOnSurface(surface,0)).toEqual({x:10,y:20}); expect(pointOnSurface(surface,.5).x).toBeCloseTo(60); expect(pointOnSurface(surface,1).x).toBeCloseTo(110);
  });
  it("projects positions on a thirty degree incline", () => {
    const surface: Surface = { id:"s", x:0, y:100, length:100, angleDeg:30, muS:.5, muK:.4 };
    expect(pointOnSurface(surface,.5).x).toBeCloseTo(43.301); expect(pointOnSurface(surface,.5).y).toBeCloseTo(75); expect(pointOnSurface(surface,1).x).toBeCloseTo(86.603);
  });
  it("computes the upward normal for thirty degrees", () => { const normal=surfaceNormal({id:"s",x:0,y:0,length:10,angleDeg:30,muS:.5,muK:.4}); expect(normal.x).toBeCloseTo(-.5); expect(normal.y).toBeCloseTo(-Math.sqrt(3)/2); });
  it("chooses the closer of two surfaces", () => { const scene={...presets[0],surfaces:[{...presets[0].surfaces[0],id:"near",y:100},{...presets[0].surfaces[0],id:"far",y:200}]}; expect(nearestSurface(scene,{x:500,y:108})?.surfaceId).toBe("near"); });
  it("traces the incline to hanging rope in preset 03", () => { const scene=presets[2], path=ropePath(scene,scene.ropes[0]); expect(path.length).toBeGreaterThanOrEqual(10); expect(path[0]).toBeCloseTo(300+500*.6*Math.cos(Math.PI/6)-14+28*Math.cos(Math.PI/6)); expect(path.at(-1)).toBeCloseTo(scene.bodies[1].y-28); });
  it("traces both hanging bodies around the Atwood pulley in preset 04", () => { const scene=presets[3], path=ropePath(scene,scene.ropes[0]); expect(path[0]).toBe(bodyPose(scene, scene.bodies[0]).x); expect(path[1]).toBe(scene.bodies[0].y-BODY_SIZE/2); expect(path[2]).toBe(path[0]); expect(path.at(-3)).toBe(scene.pulleys[0].y); expect(path.at(-1)).toBe(scene.bodies[1].y-28); });
  it("hangs each Atwood body below its own rim", () => {
    const scene = presets[3], pulley = scene.pulleys[0], radius = pulleyRadius(scene, pulley);
    expect(bodyPose(scene, scene.bodies[0])).toMatchObject({ x: pulley.x-radius, y: scene.bodies[0].y });
    expect(bodyPose(scene, scene.bodies[1])).toMatchObject({ x: pulley.x+radius, y: scene.bodies[1].y });
  });
  it("places a surface body half a block above flat and thirty degree surfaces", () => {
    for (const angleDeg of [0, 30]) {
      const surface = { id: "s", x: 20, y: 200, length: 100, angleDeg, muS: .5, muK: .4 };
      const scene = { ...presets[0], surfaces: [surface], bodies: [], ropes: [] };
      const body = { id: "b", label: "A" as const, mass: 2, surfaceId: "s", s: .5, x: 0, y: 0 };
      const pose = bodyPose(scene, body), point = pointOnSurface(surface, .5), normal = surfaceNormal(surface);
      expect(pose.x).toBeCloseTo(point.x + normal.x * BODY_SIZE / 2);
      expect(pose.y).toBeCloseTo(point.y + normal.y * BODY_SIZE / 2);
    }
  });
  it("uses the attached pulley rope to choose its radius", () => {
    const scene = { ...presets[0], pulleys: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 1, y: 0 }], ropes: [{ ...presets[2].ropes[0], pulleyId: "p2" }] };
    expect(pulleyRadius(scene, scene.pulleys[0])).toBe(20);
    expect(pulleyRadius(scene, scene.pulleys[1])).toBe(20);
    const atwood = presets[3]; expect(pulleyRadius(atwood, atwood.pulleys[0])).toBe(32);
  });
  it("computes independent x and y bounds from full scene extents", () => {
    const bounds = sceneBounds(presets[3]);
    expect(bounds.minX).toBeLessThan(presets[3].pulleys[0].x);
    expect(bounds.maxX).toBeGreaterThan(presets[3].pulleys[0].x);
    expect(bounds.minY).toBeLessThan(presets[3].bodies[0].y);
    expect(bounds.maxY).toBeGreaterThan(presets[3].bodies[1].y);
    expect(bounds.maxX - bounds.minX).toBeGreaterThan(0);
    expect(bounds.maxY - bounds.minY).toBeGreaterThan(0);
  });
});

describe("build drag geometry", () => {
  it("constrains a body to its own surface and clamps at both ends", () => {
    for (const angleDeg of [0, 30, 75]) {
      const scene = structuredClone(presets[0]);
      scene.surfaces[0].angleDeg = angleDeg;
      const body = scene.bodies[0], surface = scene.surfaces[0];
      for (const s of [-.5, .4, 1.5]) {
        const point = pointOnSurface(surface, s), normal = surfaceNormal(surface);
        const constrained = constrainBodyDrag(scene, body, { x: point.x + normal.x * 100, y: point.y + normal.y * 100 });
        const expected = bodyPose(scene, { ...body, s: Math.max(0, Math.min(1, s)) });
        expect(constrained.x).toBeCloseTo(expected.x);
        expect(constrained.y).toBeCloseTo(expected.y);
        expect(constrained.rotationDeg).toBe(-angleDeg);
      }
    }
  });

  it("previews the nearest surface within the inclusive 60 unit snap radius", () => {
    const surface = { ...presets[0].surfaces[0], x: 0, y: 100, length: 200 };
    const scene = { ...presets[0], surfaces: [surface, { ...surface, id: "other", y: 300 }] };
    expect(snapTarget(scene, { x: 100, y: 40 })).toMatchObject({ surfaceId: surface.id, s: .5 });
    expect(snapTarget(scene, { x: 100, y: 39 })).toBeNull();
    expect(snapTarget(scene, { x: 100, y: 250 })?.surfaceId).toBe("other");
  });

  it("draws the rope from the face of the block that looks at the pulley, on either side", () => {
    const table = { id: "s1", x: 250, y: 480, length: 600, angleDeg: 0, muS: .5, muK: .4 };
    for (const [pulleyX, hangingX, side] of [[150, 130, -1], [900, 920, 1]]) {
      const scene = {
        ...presets[2], surfaces: [table],
        bodies: [{ ...presets[2].bodies[0], s: .5 }, { ...presets[2].bodies[1], x: hangingX, y: 400 }],
        pulleys: [{ id: "p1", x: pulleyX, y: 380 }],
      };
      const block = bodyPose(scene, scene.bodies[0]), path = ropeDrawingPath(scene, scene.ropes[0])!;
      expect(Math.sign(path.start.x - block.x)).toBe(side);
      expect(Math.abs(path.start.x - block.x)).toBeCloseTo(BODY_SIZE / 2, 0);
      expect(Math.sign(path.entry.x - path.start.x)).toBe(side);
    }
  });

  it("uses tangent segments at the pulley and keeps the shared ropePath unchanged", () => {
    for (const preset of [2, 3]) {
      const scene = presets[preset], rope = scene.ropes[0], shared = ropePath(scene, rope);
      const path = ropeDrawingPath(scene, rope)!;
      for (const [point, tangent] of [[path.start, path.entry], [path.end, path.exit]]) {
        const radius = { x: tangent.x - path.center.x, y: tangent.y - path.center.y };
        const segment = { x: point.x - tangent.x, y: point.y - tangent.y };
        expect(Math.hypot(radius.x, radius.y)).toBeCloseTo(path.radius);
        expect(radius.x * segment.x + radius.y * segment.y).toBeCloseTo(0);
      }
      expect(ropePath(scene, rope)).toEqual(shared);
    }
  });
});

describe("walls", () => {
  const wall = (angleDeg: number, pushDeg: number): Scene => ({
    version: 2, g: 9.8, pulleys: [], ropes: [], springs: [], tethers: [],
    surfaces: [{ id: "s1", x: 400, y: angleDeg > 0 ? 480 : 160, length: 320, angleDeg, muS: .5, muK: .4 }],
    bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: .5, x: 0, y: 0 }],
    appliedForces: [{ id: "f1", bodyId: "b1", magnitude: 45, angleDeg: pushDeg }],
  });
  it("stands a block upright against the side of the wall its angle gives", () => {
    for (const [angle, side] of [[90, -1], [-90, 1]] as const) {
      const scene = wall(angle, angle > 0 ? 0 : 180), pose = bodyPose(scene, scene.bodies[0]);
      expect(isWall(scene.surfaces[0])).toBe(true);
      expect(pose.rotationDeg).toBe(0);
      expect(pose.x - 400).toBeCloseTo(side * BODY_SIZE / 2);
      expect(pose.y).toBeCloseTo(320);
    }
  });
  it("draws a push into the wall as a push onto the block, clear of the wall", () => {
    for (const angle of [90, -90]) {
      const scene = wall(angle, angle > 0 ? 0 : 180), { start, end, pushed } = forceAnchor(scene, scene.bodies[0], scene.appliedForces[0].angleDeg, 60);
      expect(pushed).toBe(true);
      const side = angle > 0 ? -1 : 1;  // every point of the arrow stays on the block's side of the wall
      expect(Math.sign(start.x - 400)).toBe(side); expect(Math.sign(end.x - 400)).toBe(side);
    }
    const away = wall(90, 180);
    expect(forceAnchor(away, away.bodies[0], 180, 60).pushed).toBe(false);
  });
  it("gives a pulley on top of a wall the big wheel and bounds the wall whichever way it runs", () => {
    const scene = { ...wall(90, 0), pulleys: [{ id: "p1", x: 400, y: 160 }] };
    expect(pulleyRadius(scene, scene.pulleys[0])).toBe(32);
    const bounds = elementBounds(wall(-90, 180), "s1")!;
    expect(bounds.minY).toBeLessThan(bounds.maxY);
    expect([bounds.minY, bounds.maxY - 12]).toEqual([160, 480]);
  });
});
