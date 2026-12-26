import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { useSceneStore } from "../scene/store";
import { useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { BODY_SIZE, inAir, isPendulum, sceneBounds } from "../scene/geometry";
import { easeOutExpo } from "../analyze/animate";
import { FALL_ROOM, groundBelow } from "../analyze/displacement";

const WORLD_W = 1100, WORLD_H = 640;
export type StageTransform = { scale: number; offsetX: number; offsetY: number; worldToScreen: (x: number, y: number) => { x: number; y: number }; screenToWorld: (x: number, y: number) => { x: number; y: number }; target?: StageTransform };
type CameraFrame = Pick<StageTransform, "scale" | "offsetX" | "offsetY">;
type Box = { minX: number; minY: number; maxX: number; maxY: number };

export function easeCamera(from: CameraFrame, to: CameraFrame, progress: number, gesture = false): StageTransform {
  const t = gesture ? 0 : easeOutExpo(progress);
  const scale = from.scale + (to.scale - from.scale) * t;
  const offsetX = from.offsetX + (to.offsetX - from.offsetX) * t, offsetY = from.offsetY + (to.offsetY - from.offsetY) * t;
  return { scale, offsetX, offsetY, worldToScreen: (x, y) => ({ x: offsetX + x * scale, y: offsetY + y * scale }), screenToWorld: (x, y) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale }) };
}

/**
 * How far the student has moved and zoomed the board on top of the fit: a point the fit draws at p is drawn at
 * p * zoom + (x, y). A new scene starts from the fit again.
 */
export type CameraView = { x: number; y: number; zoom: number };
export const useCameraView = create<CameraView>(() => ({ x: 0, y: 0, zoom: 1 }));
let internalView = false;
const setViewInternal = (view: CameraView) => { internalView = true; try { useCameraView.setState(view); } finally { internalView = false; } };
export const resetCameraView = () => setViewInternal({ x: 0, y: 0, zoom: 1 });
const isMoved = (view: CameraView) => view.x !== 0 || view.y !== 0 || view.zoom !== 1;
const sameFrame = (a: CameraFrame, b: CameraFrame) => Math.abs(a.scale - b.scale) < 1e-9 && Math.abs(a.offsetX - b.offsetX) < 1e-6 && Math.abs(a.offsetY - b.offsetY) < 1e-6;
/** Zooms the view by `factor` about the screen point (cx, cy), between a quarter and four times the fit. */
export function zoomCameraView(factor: number, cx: number, cy: number) {
  const { x, y, zoom } = useCameraView.getState(), next = Math.min(4, Math.max(0.25, zoom * factor)), f = next / zoom;
  useCameraView.setState({ zoom: next, x: cx + (x - cx) * f, y: cy + (y - cy) * f });
}
const viewed = (frame: CameraFrame, view: CameraView) => {
  const moved = { scale: frame.scale * view.zoom, offsetX: frame.offsetX * view.zoom + view.x, offsetY: frame.offsetY * view.zoom + view.y };
  return easeCamera(moved, moved, 1);
};
/**
 * The user view on top of `to` that puts the board at the same screen place and scale that `from` + `view` did, shifted
 * by `shift` (half the change in stage size, so the world point at the stage centre stays centred when it resizes).
 */
export function compensateView(from: CameraFrame, to: CameraFrame, view: CameraView, shift = { x: 0, y: 0 }): CameraView {
  const zoom = view.zoom * from.scale / to.scale;
  return { zoom, x: from.offsetX * view.zoom + view.x + shift.x - to.offsetX * zoom, y: from.offsetY * view.zoom + view.y + shift.y - to.offsetY * zoom };
}
/** The world rectangle visible inside a stage of `width` × `height` under `frame`. */
export function visibleBox(frame: CameraFrame, width: number, height: number): Box {
  return { minX: -frame.offsetX / frame.scale, minY: -frame.offsetY / frame.scale, maxX: (width - frame.offsetX) / frame.scale, maxY: (height - frame.offsetY) / frame.scale };
}

const union = (a: Box, b: Box): Box => ({ minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) });
/** The room a scene built where it was drawn keeps from the edge of the view, in world units. */
const KEPT_ROOM = 40;

/**
 * The world box the camera frames: a new scene epoch frames its own scene (`padded`), and within an epoch the box only
 * grows. A scene built where it was drawn on the board (`kept`) starts from the view it was drawn in instead, growing
 * only as far as the scene needs (`kept.fit`), so that it lands right under the ink.
 */
export function frameBox(previous: { epoch: number; box: Box } | null, padded: Box, epoch: number, kept?: { view: Box; fit: Box }): Box {
  if (previous?.epoch === epoch) return union(previous.box, kept?.fit ?? padded);
  return kept ? union(kept.view, kept.fit) : padded;
}

/**
 * The frame grows within a scene epoch, holds during gestures, and eases between fits. In Analyze it leaves
 * `reserveBottom` screen px free under the scene for the action row, and room under each hanging block to fall into.
 */
export function useStageCamera(scene: Scene, size: { width: number; height: number }, reserveBottom = 0): StageTransform {
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch), keptEpoch = useSceneStore((state) => state.keptEpoch), frameRef = useRef<{ epoch: number; box: Box } | null>(null);
  const gesture = useHistory((state) => state.gesture);
  const displayed = useRef<CameraFrame | null>(null);
  const epochRef = useRef(sceneEpoch), ownedEpoch = useRef(-1), sizeRef = useRef<{ width: number; height: number } | null>(null);
  // Once the student has moved or zoomed the board it stays where they put it: refitting under their view would slide
  // the board further than their hand moved it. A new scene fits again (the view resets with its epoch), unless it was
  // built from a drawing kept under the ink.
  const view = useCameraView(), owned = ownedEpoch.current === sceneEpoch || (epochRef.current === sceneEpoch && isMoved(view));
  const frame = useMemo(() => {
    if ((gesture || owned && frameRef.current?.epoch === sceneEpoch) && frameRef.current) return frameRef.current.box;
    const empty = !scene.surfaces.length && !scene.bodies.length && !scene.pulleys.length;
    const bounds = sceneBounds(scene);
    const padded = empty ? { minX: 0, minY: 0, maxX: WORLD_W, maxY: WORLD_H } : { minX: bounds.minX - 120, minY: bounds.minY - 140, maxX: bounds.maxX + 120, maxY: bounds.maxY + 140 };
    // A scene built where it was drawn keeps the view on screen (including any pan or zoom) when it lands.
    const shown = displayed.current ? viewed(displayed.current, useCameraView.getState()) : null, room = size.height - reserveBottom;
    const kept = keptEpoch === sceneEpoch && !empty && shown && size.width > 0 && room > 0 ? {
      view: visibleBox(shown, size.width, room),
      fit: { minX: bounds.minX - KEPT_ROOM, minY: bounds.minY - KEPT_ROOM, maxX: bounds.maxX + KEPT_ROOM, maxY: bounds.maxY + KEPT_ROOM },
    } : undefined;
    const box = frameBox(frameRef.current, padded, sceneEpoch, kept);
    frameRef.current = { epoch: sceneEpoch, box };
    return box;
  }, [scene, sceneEpoch, keptEpoch, gesture, owned]);
  // Blocks in the air only (hanging, falling or on a hook spring; not the epoch's frame), so Build keeps its own framing after a visit to Analyze.
  // A pendulum swings on its rope and a body over the ground lands on it, so neither needs room below.
  const falls = (body: Scene["bodies"][number]) => inAir(body) && !scene.tethers.some((tether) => tether.bodyId === body.id && isPendulum(tether)) && groundBelow(scene, body) === null;
  const fallBottom = reserveBottom ? Math.max(-Infinity, ...scene.bodies.filter(falls).map((body) => body.y + BODY_SIZE / 2 + FALL_ROOM)) : -Infinity;
  const target = useMemo(() => {
    const maxY = Math.max(frame.maxY, fallBottom), width = frame.maxX - frame.minX, height = maxY - frame.minY, room = Math.max(0, size.height - reserveBottom);
    const scale = Math.min(1.6, size.width / width || 1, room / height || 1);
    const offsetX = (size.width - width * scale) / 2 - frame.minX * scale, offsetY = (room - height * scale) / 2 - frame.minY * scale;
    return { scale, offsetX, offsetY };
  }, [size.width, size.height, frame.minX, frame.minY, frame.maxX, frame.maxY, fallBottom, reserveBottom]);
  const [transform, setTransform] = useState(() => easeCamera(target, target, 1));
  const initialized = useRef(false);
  useLayoutEffect(() => { resetCameraView(); }, []);
  useLayoutEffect(() => { displayed.current = transform; window.dispatchEvent(new Event("anysics-stage-transform")); }, [transform]);
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancel: (() => void) | undefined;
    const snapTo = (nextView: CameraView) => {
      const next = easeCamera(target, target, 1);
      displayed.current = next;
      setViewInternal(nextView);
      setTransform(next);
    };
    const update = () => {
      cancel?.();
      if (!size.width || !size.height) return;
      const epochChanged = epochRef.current !== sceneEpoch;
      const currentView = useCameraView.getState();
      const wasOwned = ownedEpoch.current === epochRef.current || isMoved(currentView);
      const prevSize = sizeRef.current;
      const shift = prevSize ? { x: (size.width - prevSize.width) / 2, y: (size.height - prevSize.height) / 2 } : { x: 0, y: 0 };
      epochRef.current = sceneEpoch;
      sizeRef.current = { width: size.width, height: size.height };
      if (!epochChanged && isMoved(currentView)) ownedEpoch.current = sceneEpoch;
      let from = displayed.current;
      if (epochChanged) {
        if (keptEpoch === sceneEpoch && wasOwned && from && initialized.current) {
          ownedEpoch.current = sceneEpoch;
          snapTo(compensateView(from, target, currentView, shift));
          return;
        }
        ownedEpoch.current = -1;
        if (isMoved(currentView)) {
          if (from && initialized.current) { const start = viewed(from, currentView); from = start; displayed.current = start; setTransform(start); }
          resetCameraView();
        }
      } else if (wasOwned && from && initialized.current) {
        // Keep the scene still on screen across fit changes; on a resize keep the stage centre and scale.
        if (sameFrame(from, target) && !shift.x && !shift.y) return;
        snapTo(compensateView(from, target, currentView, shift));
        return;
      }
      // Equal up to rounding (a view kept as it was comes back through the fit with a little of it).
      if (!from || sameFrame(from, target)) { initialized.current = true; return; }
      if (gesture || media.matches || !initialized.current) {
        const next = easeCamera(from, target, 1, gesture);
        displayed.current = next;
        setTransform(next);
      } else {
        // Start now so continuous resize targets still advance on their first frame.
        const started = performance.now();
        let animation = 0, active = true;
        const stop = () => { if (!active) return; active = false; cancelAnimationFrame(animation); unsubscribe(); };
        // If the student moves or zooms during the ease, settle it into their view at once so the board follows the finger.
        const unsubscribe = useCameraView.subscribe((nextView, prevView) => {
          if (!active || internalView || nextView.x === prevView.x && nextView.y === prevView.y && nextView.zoom === prevView.zoom) return;
          stop();
          ownedEpoch.current = sceneEpoch;
          snapTo(compensateView(displayed.current ?? from!, target, nextView));
        });
        const tick = (time: number) => {
          if (!active) return;
          const progress = Math.min(1, (time - started) / 320);
          setTransform(easeCamera(from!, target, progress));
          if (progress < 1) animation = requestAnimationFrame(tick); else stop();
        };
        animation = requestAnimationFrame(tick);
        cancel = stop;
      }
      initialized.current = true;
    };
    update();
    media.addEventListener("change", update);
    return () => { cancel?.(); media.removeEventListener("change", update); };
  }, [target, gesture, size.width, size.height, sceneEpoch]);
  // The frame the ease is heading for: layout that need not move with every eased frame is placed against it once.
  const settled = useMemo(() => easeCamera(target, target, 1), [target]);
  return useMemo(() => ({ ...viewed(transform, view), target: viewed(settled, view) }), [transform, settled, view]);
}
