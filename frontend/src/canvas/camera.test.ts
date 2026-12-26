import { describe, expect, it } from "vitest";
import { compensateView, easeCamera, frameBox, resetCameraView, useCameraView, visibleBox, zoomCameraView } from "./camera";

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

  it("compensates the view across a fit change so screen positions and scale stay put", () => {
    const view = { x: 140, y: -90, zoom: 1.8 };
    const next = compensateView(from, to, view);
    const screen = (frame: typeof from, v: typeof view, wx: number, wy: number) => ({
      x: (frame.offsetX + wx * frame.scale) * v.zoom + v.x,
      y: (frame.offsetY + wy * frame.scale) * v.zoom + v.y,
    });
    expect(to.scale * next.zoom).toBeCloseTo(from.scale * view.zoom);
    for (const [wx, wy] of [[0, 0], [320, -140], [-50, 410]]) {
      const before = screen(from, view, wx, wy), after = screen(to, next, wx, wy);
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
    }
    // Settling a mid-ease frame into the target preserves the pan already made on top of the eased frame.
    const mid = easeCamera(from, to, 0.25);
    const settled = compensateView(mid, to, { x: 45, y: -12, zoom: 1 });
    expect(to.scale * settled.zoom).toBeCloseTo(mid.scale);
    expect(screen(to, settled, 250, 180).x).toBeCloseTo(screen(mid, { x: 45, y: -12, zoom: 1 }, 250, 180).x);
    expect(screen(to, settled, 250, 180).y).toBeCloseTo(screen(mid, { x: 45, y: -12, zoom: 1 }, 250, 180).y);
  });

  it("keeps the world point at the stage centre centred and scale unchanged across a resize", () => {
    const view = { x: 180, y: -100, zoom: 2.1 };
    const land = { width: 1122, height: 778 }, port = { width: 762, height: 1138 };
    const portFit = { scale: 0.92, offsetX: -40, offsetY: 160 };
    const next = compensateView(from, portFit, view, { x: (port.width - land.width) / 2, y: (port.height - land.height) / 2 });
    const scaleBefore = from.scale * view.zoom, oxBefore = from.offsetX * view.zoom + view.x, oyBefore = from.offsetY * view.zoom + view.y;
    const scaleAfter = portFit.scale * next.zoom, oxAfter = portFit.offsetX * next.zoom + next.x, oyAfter = portFit.offsetY * next.zoom + next.y;
    expect(scaleAfter).toBeCloseTo(scaleBefore);
    const worldCenter = { x: (land.width / 2 - oxBefore) / scaleBefore, y: (land.height / 2 - oyBefore) / scaleBefore };
    expect(oxAfter + worldCenter.x * scaleAfter).toBeCloseTo(port.width / 2);
    expect(oyAfter + worldCenter.y * scaleAfter).toBeCloseTo(port.height / 2);
    // Rotating back restores the original view.
    const back = compensateView(portFit, from, next, { x: (land.width - port.width) / 2, y: (land.height - port.height) / 2 });
    expect(back.zoom).toBeCloseTo(view.zoom);
    expect(back.x).toBeCloseTo(view.x);
    expect(back.y).toBeCloseTo(view.y);
  });

  it("reads the visible world box from the viewed frame (including pan and zoom)", () => {
    const shown = { scale: 2.5, offsetX: -400, offsetY: -250 };
    const box = visibleBox(shown, 1100, 750);
    expect(box).toEqual({ minX: 160, minY: 100, maxX: 600, maxY: 400 });
    expect(shown.offsetX + box.minX * shown.scale).toBeCloseTo(0);
    expect(shown.offsetY + box.minY * shown.scale).toBeCloseTo(0);
    expect(shown.offsetX + box.maxX * shown.scale).toBeCloseTo(1100);
    expect(shown.offsetY + box.maxY * shown.scale).toBeCloseTo(750);
  });
});
