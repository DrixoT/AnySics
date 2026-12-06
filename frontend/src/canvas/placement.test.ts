import { expect, it } from "vitest";
import { presets } from "../scene/presets";
import { BODY_SIZE, bodyPose, pointOnSurface, snapTarget, springGeometry, surfaceEnd } from "../scene/geometry";
import type { Body } from "../scene/types";
import { airAngle, canSpring, createPlacement, createSpring, nextLabel, shapeable, toolIssue } from "./placement";

it("uses the preview snap for block placement and the endpoint snap for pulleys", () => {
  const scene = presets[1], surface = scene.surfaces[0], point = { x: surface.x + 100, y: surface.y - 60 };
  const snap = snapTarget(scene, point), placement = createPlacement(scene, "block", point)!;
  expect(placement.kind).toBe("body");
  if (placement.kind !== "body") return;
  expect(placement.element.surfaceId).toBe(snap?.surfaceId);
  expect(placement.element.s).toBe(snap?.s);
  expect(bodyPose(scene, placement.element).rotationDeg).toBe(-surface.angleDeg);
  const end = surfaceEnd(surface), pulley = createPlacement(scene, "pulley", { x: end.x + 20, y: end.y + 10 })!;
  expect(pulley.element).toMatchObject(end);
});

it("says why each tool can do nothing in a full or unfit scene", () => {
  const [flatPush, , inclineHanging, atwood] = presets;
  const blocks = Array.from({ length: 4 }, (_, index) => ({ id: `q${index}`, label: (["A", "B", "C", "D"] as const)[index], mass: 1, surfaceId: flatPush.surfaces[0].id, s: .1 + index * .2, x: 0, y: 0 }));
  const crowded = { ...flatPush, bodies: blocks, appliedForces: [] };
  expect(toolIssue(crowded, "block")).toMatchObject({ message: "This scene already has four blocks, so delete one to add another.", elementId: "q3" });
  expect(createPlacement(crowded, "block", { x: 0, y: 0 })).toBeNull();
  const wheels = { ...inclineHanging, pulleys: [...inclineHanging.pulleys, { id: "p8", x: 10, y: 10 }, { id: "p9", x: 20, y: 10 }] };
  expect(toolIssue(wheels, "pulley")).toMatchObject({ message: "This scene already has three pulleys, so delete one to place another.", elementId: "p9" });
  expect(createPlacement(wheels, "pulley", { x: 0, y: 0 })).toBeNull();
  const chained = { ...crowded, ropes: [0, 1, 2].map((index) => ({ id: `r${index}`, fromBodyId: `q${index}`, toBodyId: `q${index + 1}`, pulleyId: null })) };
  // With the three ropes drawn, an end block can still be tied to its post; once both are, the rope tool is done.
  expect(toolIssue(chained, "rope")).toBeNull();
  const tied = { ...chained, tethers: [{ id: "t0", bodyId: "q0", end: 0 as const }, { id: "t3", bodyId: "q3", end: 1 as const }] };
  expect(toolIssue(tied, "rope")).toMatchObject({ message: "This scene already has three ropes, so delete one to draw another.", elementId: "r2" });
  for (const tool of ["block", "pulley", "rope", "applied", "surface"] as const) expect(toolIssue(inclineHanging, tool)).toBeNull();
  expect(toolIssue(flatPush, "applied")).toMatchObject({ message: "Every block already has its push, so delete one to add another.", elementId: flatPush.appliedForces[0].id });
  // A hanging block takes a push too, straight up or down.
  expect(toolIssue(atwood, "applied")).toBeNull();
  expect(toolIssue({ ...flatPush, bodies: [], appliedForces: [] }, "applied")?.message).toBe("Attach the force to a block.");
  // One block and no pulley: the block is a valid first pick, then only itself again (to tie it to a post); once it
  // is tied, nothing else is.
  const block = flatPush.bodies[0];
  expect(toolIssue(flatPush, "rope")).toBeNull();
  expect(toolIssue(flatPush, "rope", [{ kind: "body", id: block.id }])).toBeNull();
  const alone = { ...flatPush, tethers: [{ id: "t1", bodyId: block.id, end: 0 as const }] };
  expect(toolIssue(alone, "rope", [{ kind: "body", id: block.id }])).toEqual({ code: "rope_unknown_ref", message: "Connect the rope to two blocks, over a pulley or straight between them." });
});

it("places a new block on a block's top, touching a block beside it, or in the air", () => {
  const scene = structuredClone(presets[0]), base = scene.bodies[0], pose = bodyPose(scene, base);
  const top = createPlacement(scene, "block", { x: pose.x + 6, y: pose.y - BODY_SIZE })!;
  expect(top.element).toMatchObject({ label: "B", onBodyId: base.id, surfaceId: null, s: 0, muS: .4, muK: .3 });
  const surface = scene.surfaces[0], beside = createPlacement(scene, "block", pointOnSurface(surface, base.s + 70 / surface.length))!;
  expect((beside.element as Body).surfaceId).toBe(surface.id);
  expect(((beside.element as Body).s - base.s) * surface.length).toBeCloseTo(BODY_SIZE);
  const air = createPlacement(scene, "block", { x: pose.x, y: pose.y - 400 })!;
  expect(air.element).toMatchObject({ surfaceId: null, x: pose.x, y: pose.y - 400 });
  expect((air.element as Body).onBodyId).toBeUndefined();
});

it("labels new blocks with the first free letter", () => {
  const scene = structuredClone(presets[2]);
  expect(nextLabel(scene)).toBe("C");
  scene.bodies[0].label = "C";
  expect(nextLabel(scene)).toBe("A");
});

it("snaps a new pulley to either end of a surface", () => {
  const scene = structuredClone(presets[0]), surface = scene.surfaces[0];
  const start = createPlacement(scene, "pulley", { x: surface.x + 4, y: surface.y - 4 })!, end = createPlacement(scene, "pulley", surfaceEnd(surface))!;
  expect(start.element).toMatchObject({ x: surface.x, y: surface.y });
  expect(end.element).toMatchObject(surfaceEnd(surface));
});

it("aims a push on a block in the air straight up or down", () => {
  expect(airAngle(10)).toBe(90);
  expect(airAngle(-120)).toBe(270);
});

it("creates a zero-stretch spring at the nearer surface end", () => {
  const scene = structuredClone(presets[0]), body = scene.bodies[0];
  body.s = .3;
  const spring = createSpring(scene, body)!;
  expect(spring.end).toBe(0);
  expect(spring.k).toBe(10);
  expect(springGeometry({ ...scene, springs: [spring] }, spring)?.x).toBeCloseTo(0);
});

it("uses the farther end when the nearer end cannot fit a spring", () => {
  const scene = structuredClone(presets[0]), body = scene.bodies[0], surface = scene.surfaces.find(({ id }) => id === body.surfaceId)!;
  surface.length = 100;
  body.s = .1;
  expect(createSpring(scene, body)?.end).toBe(1);
});

it("reports when the spring tool is ready, blocked, or has no surface block", () => {
  const scene = structuredClone(presets[0]), body = scene.bodies[0];
  expect(canSpring(scene, body)).toBe(true);
  expect(toolIssue(scene, "spring")).toBeNull();
  const spring = createSpring(scene, body)!;
  expect(canSpring({ ...scene, springs: [spring] }, body)).toBe(false);
  expect(toolIssue({ ...scene, springs: [spring] }, "spring")).toMatchObject({ code: "too_many_springs", message: "This scene already has its spring, so delete it to add a new one.", elementId: spring.id });
  // A hanging block on a rope cannot take a spring; a free one hangs from a hook at its natural length.
  const atwood = presets[3];
  expect(canSpring(atwood, atwood.bodies[0])).toBe(false);
  expect(toolIssue(atwood, "spring")?.code).toBe("spring_unknown_ref");
  const free = { ...scene, bodies: scene.bodies.map((item) => ({ ...item, surfaceId: null, x: 300, y: 300 })) }, hook = createSpring(free, free.bodies[0])!;
  expect(hook).toMatchObject({ end: "hook", k: 20, rest: 1.5 });
  expect(springGeometry({ ...free, springs: [hook] }, hook)?.x).toBeCloseTo(0);
});

it("keeps springs and stacks to blocks: a ball takes no spring, and only a body that stands alone changes shape", () => {
  const scene = structuredClone(presets[0]), block = { ...scene.bodies[0], s: .3 }, ball: Body = { ...block, shape: "ball" };
  const lone = { ...scene, bodies: [block], appliedForces: [], springs: [] };
  expect(canSpring(lone, block)).toBe(true);
  expect(canSpring({ ...lone, bodies: [ball] }, ball)).toBe(false);
  expect(shapeable(lone, block)).toBe(true);
  const top: Body = { id: "top", label: "B", mass: 1, surfaceId: null, s: 0, x: 0, y: 0, onBodyId: block.id, muS: .3, muK: .2 }, stacked = { ...lone, bodies: [block, top] };
  expect(shapeable(stacked, block)).toBe(false);
  expect(shapeable(stacked, top)).toBe(false);
  const spring = createSpring(lone, block)!;
  expect(shapeable({ ...lone, springs: [spring] }, block)).toBe(false);
});
