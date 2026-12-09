import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { BODY_SIZE, bodyPose, forceEdgePoint } from "../scene/geometry";
import { applicationPoints, clampToBody, exitPoint, nextPoint, pointName, snapPoint, toLocal, toWorld } from "./points";

const preset = (file: number) => structuredClone(presets[file - 1]);
const HALF = BODY_SIZE / 2;
const near = (a: { x: number; y: number }, b: { x: number; y: number }, within = 1e-6) => Math.hypot(a.x - b.x, a.y - b.y) < within;

describe("a body's own frame", () => {
  it("turns with a block on a slope: x runs up the slope and y into it", () => {
    const scene = preset(2), pose = bodyPose(scene, scene.bodies[0]);
    const up = toWorld(pose, { x: 10, y: 0 }), into = toWorld(pose, { x: 0, y: 10 });
    expect(Math.atan2(-(up.y - pose.y), up.x - pose.x) * 180 / Math.PI).toBeCloseTo(30, 6);
    expect(Math.atan2(-(into.y - pose.y), into.x - pose.x) * 180 / Math.PI).toBeCloseTo(-60, 6);
    const there = { x: pose.x + 7, y: pose.y - 3 };
    expect(near(toWorld(pose, toLocal(pose, there)), there)).toBe(true);
  });
});

describe("application points", () => {
  it("are the centre and the middle of the face on the slope for a block on an incline", () => {
    const scene = preset(2), points = applicationPoints(scene, scene.bodies[0]);
    expect(points.map(({ kind }) => kind)).toEqual(["centre", "contact"]);
    expect(points[0].at).toEqual({ x: 0, y: 0 });
    expect(near(points[1].at, { x: 0, y: HALF }, 1e-3)).toBe(true);
    expect(points[1].name).toBe("where it touches the surface");
  });

  it("add where the rope is tied: the face toward the pulley, and a hanging block's top", () => {
    const scene = preset(3), [onSlope, hanging] = scene.bodies;
    const slope = applicationPoints(scene, onSlope), rope = slope.find(({ kind }) => kind === "rope")!;
    // The rope leaves the block's face toward the pulley, up the slope.
    expect(rope.at.x).toBeCloseTo(HALF, 1);
    expect(Math.abs(rope.at.y)).toBeLessThan(HALF);
    expect(applicationPoints(scene, hanging).map(({ kind, at }) => [kind, Math.round(at.x), Math.round(at.y)])).toEqual([["centre", 0, 0], ["rope", 0, -HALF]]);
  });

  it("meet halfway between two stacked blocks, on the base's top and the top block's bottom", () => {
    const scene = preset(13), [base, top] = scene.bodies;
    const under = applicationPoints(scene, base).filter(({ kind }) => kind === "contact"), over = applicationPoints(scene, top).filter(({ kind }) => kind === "contact");
    expect(under.map(({ name }) => name)).toEqual(["where it touches the surface", "where it touches block B"]);
    expect(Math.round(under[1].at.y)).toBe(-HALF);
    expect(over.map(({ name }) => name)).toEqual(["where it touches block A"]);
    expect(Math.round(over[0].at.y)).toBe(HALF);
    // The same point of the drawing, seen from either block.
    expect(near(toWorld(bodyPose(scene, base), under[1].at), toWorld(bodyPose(scene, top), over[0].at), 1e-2)).toBe(true);
    expect(applicationPoints(scene, base).some(({ kind }) => kind === "push")).toBe(true);
  });

  it("touch a wall on the side toward it", () => {
    const scene = preset(17), body = scene.bodies[0], contact = applicationPoints(scene, body).find(({ kind }) => kind === "contact")!;
    expect(contact.name).toBe("where it touches the wall");
    expect(Math.abs(contact.at.x)).toBeCloseTo(HALF, 6);
    expect(contact.at.y).toBeCloseTo(0, 6);
  });

  it("are the bottoms of a car's two wheels, not the middle of its box", () => {
    const scene = preset(25), contacts = applicationPoints(scene, scene.bodies[0]).filter(({ kind }) => kind === "contact");
    expect(contacts).toHaveLength(2);
    expect(contacts.map(({ at }) => Math.round(at.x)).sort((a, b) => a - b)).toEqual([-17, 17]);
    expect(contacts.every(({ at }) => Math.round(at.y) === HALF)).toBe(true);
  });

  it("add the spring's face and the push's back face", () => {
    const spring = preset(7);
    expect(applicationPoints(spring, spring.bodies[0]).some(({ kind }) => kind === "spring")).toBe(true);
    const push = preset(1), back = applicationPoints(push, push.bodies[0]).find(({ kind }) => kind === "push")!;
    // The push points along +x, so the hand pushes on the left face.
    expect(back.at.x).toBeCloseTo(-HALF, 6);
  });
});

describe("snapping a dragged point", () => {
  const scene = preset(2), body = scene.bodies[0], points = applicationPoints(scene, body);

  it("lands on a point within reach, and otherwise stays where it is, on the body", () => {
    expect(snapPoint(body, { x: 3, y: 24 }, points, 8)).toEqual({ at: points[1].at, snapped: points[1] });
    expect(snapPoint(body, { x: 12, y: 12 }, points, 8)).toEqual({ at: { x: 12, y: 12 }, snapped: null });
    expect(snapPoint(body, { x: 90, y: -12 }, points, 8)).toEqual({ at: { x: HALF, y: -12 }, snapped: null });
    // At the centre a force has no point of its own.
    expect(snapPoint(body, { x: -4, y: 3 }, points, 8)).toEqual({ at: undefined, snapped: points[0] });
  });

  it("keeps a round body's points inside its circle", () => {
    const ball = { ...body, shape: "ball" as const }, kept = clampToBody(ball, { x: 40, y: 0 });
    expect(kept).toEqual({ x: HALF, y: 0 });
  });

  it("steps through the points with P, and back to the centre", () => {
    expect(nextPoint(points, undefined)).toEqual(points[1].at);
    expect(nextPoint(points, points[1].at)).toBeUndefined();
    expect(nextPoint(points, undefined, true)).toEqual(points[1].at);
    // A point between them steps to the first after the centre.
    expect(nextPoint(points, { x: 5, y: 5 })).toEqual(points[1].at);
    const three = applicationPoints(preset(3), preset(3).bodies[0]);
    expect(nextPoint(three, three[1].at)).toEqual(three[2].at);
    expect(nextPoint(three, three[2].at, true)).toEqual(three[1].at);
  });

  it("names where the force acts, saying nothing at the centre", () => {
    expect(pointName(points, undefined)).toBe("");
    expect(pointName(points, { x: 0, y: 0 })).toBe("");
    expect(pointName(points, points[1].at)).toBe("where it touches the surface");
    expect(pointName(points, { x: 10, y: HALF })).toBe("on its edge");
    expect(pointName(points, { x: 5, y: 5 })).toBe("inside it");
  });
});

describe("where an arrow leaves the body", () => {
  const scene = preset(2), body = scene.bodies[0], pose = bodyPose(scene, body);

  it("is the edge point from the centre", () => {
    for (const angle of [0, 37, 90, 145, 230, 300]) expect(near(exitPoint(pose, pose, angle, false), forceEdgePoint(pose, angle, pose.rotationDeg, BODY_SIZE, false))).toBe(true);
  });

  it("is the far face from the face on the slope, and the point itself pointing out or along the face", () => {
    const contact = toWorld(pose, { x: 0, y: HALF });
    expect(near(toLocal(pose, exitPoint(pose, contact, 120, false)), { x: 0, y: -HALF })).toBe(true);
    expect(near(exitPoint(pose, contact, 300, false), contact)).toBe(true);
    expect(near(exitPoint(pose, contact, 210, false), contact)).toBe(true);
  });

  it("leaves a round body at its circle", () => {
    const at = exitPoint(pose, toWorld(pose, { x: 0, y: HALF }), 120, true);
    expect(near(toLocal(pose, at), { x: 0, y: -HALF })).toBe(true);
  });
});
