import { expect, it } from "vitest";
import { presets } from "../scene/presets";
import { bodyPose, snapTarget, surfaceEnd } from "../scene/geometry";
import { createPlacement } from "./placement";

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
