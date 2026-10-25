import { describe, expect, it } from "vitest";
import { presets } from "./presets";
import { bodyPose, nearestSurface, pointOnSurface, pulleyRadius, ropePath, sceneBounds, surfaceNormal, BODY_SIZE } from "./geometry";
import type { Surface } from "./types";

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
