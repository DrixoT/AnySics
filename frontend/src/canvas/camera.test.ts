import { describe, expect, it } from "vitest";
import { easeCamera } from "./camera";

const from = { scale: 1, offsetX: 20, offsetY: -10 };
const to = { scale: 1.5, offsetX: -60, offsetY: 70 };

describe("camera easing", () => {
  it("clamps progress, eases toward the target, and preserves pointer conversion", () => {
    expect(easeCamera(from, to, -1)).toMatchObject(from);
    expect(easeCamera(from, to, 2)).toMatchObject(to);
    const frame = easeCamera(from, to, 0.5);
    expect(frame.scale).toBe(1.484375);
    expect(frame.offsetX).toBe(-57.5);
    expect(frame.offsetY).toBe(67.5);
    const point = frame.worldToScreen(132, -48);
    expect(frame.screenToWorld(point.x, point.y)).toEqual({ x: 132, y: -48 });
  });

  it("holds a partially displayed frame during a gesture, then resumes from it", () => {
    const displayed = easeCamera(from, to, 0.1);
    const held = easeCamera(displayed, to, 1, true);
    expect(held).toMatchObject({ scale: displayed.scale, offsetX: displayed.offsetX, offsetY: displayed.offsetY });
    expect(held.worldToScreen(10, 20)).toEqual(displayed.worldToScreen(10, 20));
    const reversed = easeCamera(held, from, 0);
    expect(reversed).toMatchObject({ scale: held.scale, offsetX: held.offsetX, offsetY: held.offsetY });
    expect(easeCamera(held, to, 1)).toMatchObject(to);
  });
});
