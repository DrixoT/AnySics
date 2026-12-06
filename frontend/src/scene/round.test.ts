import { describe, expect, it } from "vitest";
import { BODY_SIZE, bodyName, bodyPose, forceAnchor, forceEdgePoint, ropePath, stackTarget, surfaceNormal } from "./geometry";
import { validScene, validate } from "./validate";
import type { Scene } from "./types";

/** A 2 kg ball on a rough floor. */
const floor: Scene = {
  version: 2, g: 9.8,
  surfaces: [{ id: "s1", x: 100, y: 400, length: 600, angleDeg: 0, muS: .5, muK: .4 }],
  bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: .3, x: 0, y: 0, shape: "ball" }],
  pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [],
};

describe("round bodies", () => {
  it("are named by their shape, a block when it has none", () => {
    expect(bodyName(floor.bodies[0])).toBe("Ball");
    expect(bodyName({ ...floor.bodies[0], shape: undefined })).toBe("Block");
  });

  it("sit with their centre a radius above the surface, as a block's centre does", () => {
    expect(bodyPose(floor, floor.bodies[0]).y).toBeCloseTo(400 - BODY_SIZE / 2);
  });

  it("start a force at their circle, not at a square's corner", () => {
    const corner = forceEdgePoint({ x: 0, y: 0 }, 45), round = forceEdgePoint({ x: 0, y: 0 }, 45, 0, BODY_SIZE, true);
    expect([corner.x, corner.y]).toEqual([expect.closeTo(28), expect.closeTo(-28)]);
    expect([round.x, round.y]).toEqual([expect.closeTo(28 * Math.SQRT1_2), expect.closeTo(-28 * Math.SQRT1_2)]);
    const pose = bodyPose(floor, floor.bodies[0]), { start } = forceAnchor(floor, floor.bodies[0], 45, 40);
    expect(Math.hypot(start.x - pose.x, start.y - pose.y)).toBeCloseTo(28);
  });

  it("take a rope at their circle", () => {
    const tied: Scene = { ...floor, bodies: [floor.bodies[0], { id: "b2", label: "B", mass: 3, surfaceId: null, s: 0, x: 740, y: 520 }], pulleys: [{ id: "p1", x: 700, y: 400 }], ropes: [{ id: "r1", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" }] };
    expect(validate(tied)).toEqual([]);
    const path = ropePath(tied, tied.ropes[0]), pose = bodyPose(tied, tied.bodies[0]);
    expect(Math.hypot(path[0] - pose.x, path[1] - pose.y)).toBeCloseTo(28);
  });

  it("neither sit on a block nor carry one", () => {
    const scene: Scene = { ...floor, bodies: [...floor.bodies, { id: "b2", label: "B", mass: 1, surfaceId: "s1", s: .7, x: 0, y: 0 }] };
    const top = (id: string) => { const pose = bodyPose(scene, scene.bodies.find((item) => item.id === id)!), normal = surfaceNormal(scene.surfaces[0]); return { x: pose.x + normal.x * BODY_SIZE, y: pose.y + normal.y * BODY_SIZE }; };
    expect(stackTarget(scene, top("b1"))).toBeNull();
    expect(stackTarget(scene, top("b2"))?.baseId).toBe("b2");
    expect(stackTarget(scene, top("b2"), "b1")).toBeNull();
    const [ball, block] = scene.bodies;
    expect(validate({ ...scene, bodies: [ball, { ...block, surfaceId: null, onBodyId: "b1", muS: .3, muK: .2 }] })).toContainEqual(expect.objectContaining({ code: "stack_round", elementId: "b2" }));
    expect(validate({ ...scene, bodies: [block, { ...ball, surfaceId: null, onBodyId: "b2", muS: .3, muK: .2 }] })).toContainEqual(expect.objectContaining({ code: "stack_round", elementId: "b1" }));
  });

  it("hold no spring", () => {
    expect(validate({ ...floor, springs: [{ id: "k1", bodyId: "b1", end: 0, k: 20, rest: 3 }] })).toContainEqual(expect.objectContaining({ code: "spring_round", elementId: "k1" }));
    expect(validate({ ...floor, bodies: [{ ...floor.bodies[0], shape: undefined }], springs: [{ id: "k1", bodyId: "b1", end: 0, k: 20, rest: 3 }] })).toEqual([]);
  });

  it("load from a saved scene only with a shape the app knows", () => {
    for (const shape of ["block", "ball", "cylinder", "ring"] as const) expect(validScene({ ...floor, bodies: [{ ...floor.bodies[0], shape }] })).toBe(true);
    expect(validScene({ ...floor, bodies: [{ ...floor.bodies[0], shape: "cube" }] })).toBe(false);
  });
});
