import { expect, it } from "vitest";
import { presets } from "../scene/presets";
import { bodyPose, snapTarget, surfaceEnd } from "../scene/geometry";
import { createPlacement, toolIssue } from "./placement";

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
  expect(toolIssue(inclineHanging, "block")).toMatchObject({ message: "This scene already has two blocks, so delete one to add another.", elementId: inclineHanging.bodies[1].id });
  expect(createPlacement(inclineHanging, "block", { x: 0, y: 0 })).toBeNull();
  expect(toolIssue(inclineHanging, "pulley")).toMatchObject({ message: "This scene already has its pulley, so delete it to place a new one.", elementId: inclineHanging.pulleys[0].id });
  expect(createPlacement(inclineHanging, "pulley", { x: 0, y: 0 })).toBeNull();
  expect(toolIssue(inclineHanging, "rope")).toMatchObject({ message: "This scene already has its rope, so delete it to draw a new one.", elementId: inclineHanging.ropes[0].id });
  expect(toolIssue(inclineHanging, "applied")).toBeNull();
  expect(toolIssue(inclineHanging, "surface")).toBeNull();
  expect(toolIssue(flatPush, "applied")).toMatchObject({ message: "This scene already has its push, so delete it to add a new one.", elementId: flatPush.appliedForces[0].id });
  expect(toolIssue(atwood, "applied")?.message).toBe("Place the block on a surface.");
  expect(toolIssue({ ...flatPush, bodies: [], appliedForces: [] }, "applied")?.message).toBe("Attach the force to a block.");
  // One block and no pulley: the block is a valid first pick, then nothing else is.
  const block = flatPush.bodies[0];
  expect(toolIssue(flatPush, "rope")).toBeNull();
  expect(toolIssue(flatPush, "rope", [{ kind: "body", id: block.id }])).toEqual({ code: "rope_unknown_ref", message: "Connect the rope to two blocks and a pulley." });
});
