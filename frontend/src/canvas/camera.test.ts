import { describe, expect, it } from "vitest";
import { easeCamera, frameBox, resetCameraView, useCameraView, zoomCameraView } from "./camera";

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

  it("frames a new scene on its own, but a scene built from a drawing keeps the view it was drawn in", () => {
    const before = { minX: -100, minY: -50, maxX: 1000, maxY: 600 }, view = { minX: 0, minY: 0, maxX: 1100, maxY: 640 };
    const scene = { minX: 80, minY: -40, maxX: 980, maxY: 640 }, fit = { minX: 160, minY: 60, maxX: 860, maxY: 540 };
    expect(frameBox({ epoch: 1, box: before }, scene, 2)).toEqual(scene);
    expect(frameBox(null, scene, 2)).toEqual(scene);
    // The view on screen, whatever box the scene before it had, so the scene lands under the ink.
    expect(frameBox({ epoch: 1, box: before }, scene, 2, { view, fit })).toEqual(view);
    // Growing only as far as the scene needs.
    expect(frameBox({ epoch: 1, box: before }, scene, 2, { view, fit: { ...fit, maxX: 1300 } })).toEqual({ ...view, maxX: 1300 });
    // Within an epoch the box only grows: to the room a kept scene needs, then, once the ink has gone, to the usual room.
    expect(frameBox({ epoch: 2, box: view }, scene, 2, { view: before, fit })).toEqual(view);
    expect(frameBox({ epoch: 2, box: view }, scene, 2)).toEqual({ ...view, minY: -40 });
  });
});

describe("moving the board", () => {
  it("zooms about the pinch, keeping the point under the fingers still, within a quarter and four times the fit", () => {
    resetCameraView();
    useCameraView.setState({ x: 30, y: -10, zoom: 1 });
    const before = { x: 200 * 1 + 30, y: 100 * 1 - 10 }; // where the fit's point (200, 100) is drawn
    zoomCameraView(2, before.x, before.y);
    const { x, y, zoom } = useCameraView.getState();
    expect(zoom).toBe(2);
    expect(200 * zoom + x).toBeCloseTo(before.x);
    expect(100 * zoom + y).toBeCloseTo(before.y);
    zoomCameraView(100, 0, 0);
    expect(useCameraView.getState().zoom).toBe(4);
    zoomCameraView(0.001, 0, 0);
    expect(useCameraView.getState().zoom).toBe(0.25);
    resetCameraView();
    expect(useCameraView.getState()).toMatchObject({ x: 0, y: 0, zoom: 1 });
  });
});
