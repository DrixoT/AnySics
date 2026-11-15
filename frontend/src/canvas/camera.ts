import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSceneStore } from "../scene/store";
import { useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { BODY_SIZE, sceneBounds } from "../scene/geometry";
import { easeOutExpo } from "../analyze/animate";

const WORLD_W = 1100, WORLD_H = 640;
/** World room Analyze leaves under a hanging block, so it has somewhere to fall above the action band. */
const FALL_ROOM = 160;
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
 * The frame grows within a scene epoch, holds during gestures, and eases between fits. In Analyze it leaves
 * `reserveBottom` screen px free under the scene for the action row, and room under each hanging block to fall into.
 */
export function useStageCamera(scene: Scene, size: { width: number; height: number }, reserveBottom = 0): StageTransform {
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch), frameRef = useRef<{ epoch: number; box: Box } | null>(null);
  const gesture = useHistory((state) => state.gesture);
  const frame = useMemo(() => {
    if (gesture && frameRef.current) return frameRef.current.box;
    const empty = !scene.surfaces.length && !scene.bodies.length && !scene.pulleys.length;
    const bounds = sceneBounds(scene);
    const padded = empty ? { minX: 0, minY: 0, maxX: WORLD_W, maxY: WORLD_H } : { minX: bounds.minX - 120, minY: bounds.minY - 140, maxX: bounds.maxX + 120, maxY: bounds.maxY + 140 };
    const previous = frameRef.current;
    const box = !previous || previous.epoch !== sceneEpoch ? padded : { minX: Math.min(previous.box.minX, padded.minX), minY: Math.min(previous.box.minY, padded.minY), maxX: Math.max(previous.box.maxX, padded.maxX), maxY: Math.max(previous.box.maxY, padded.maxY) };
    frameRef.current = { epoch: sceneEpoch, box };
    return box;
  }, [scene, sceneEpoch, gesture]);
  // Hanging blocks only (not the epoch's frame), so Build keeps its own framing after a visit to Analyze.
  const fallBottom = reserveBottom ? Math.max(-Infinity, ...scene.bodies.filter((body) => !body.surfaceId && scene.ropes.some(({ fromBodyId, toBodyId }) => fromBodyId === body.id || toBodyId === body.id)).map((body) => body.y + BODY_SIZE / 2 + FALL_ROOM)) : -Infinity;
  const target = useMemo(() => {
    const maxY = Math.max(frame.maxY, fallBottom), width = frame.maxX - frame.minX, height = maxY - frame.minY, room = size.height - reserveBottom;
    const scale = Math.min(1.6, size.width / width || 1, room / height || 1);
    const offsetX = (size.width - width * scale) / 2 - frame.minX * scale, offsetY = (room - height * scale) / 2 - frame.minY * scale;
    return { scale, offsetX, offsetY };
  }, [size.width, size.height, frame.minX, frame.minY, frame.maxX, frame.maxY, fallBottom, reserveBottom]);
  const [transform, setTransform] = useState(() => easeCamera(target, target, 1));
  const displayed = useRef(transform), initialized = useRef(false);
  useLayoutEffect(() => { displayed.current = transform; window.dispatchEvent(new Event("anysics-stage-transform")); }, [transform]);
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancel: (() => void) | undefined;
    const update = () => {
      cancel?.();
      if (!size.width || !size.height) return;
      const from = displayed.current;
      if (from.scale === target.scale && from.offsetX === target.offsetX && from.offsetY === target.offsetY) return;
      if (gesture || media.matches || !initialized.current) setTransform(easeCamera(from, target, 1, gesture));
      else {
        // Start now so continuous resize targets still advance on their first frame.
        const started = performance.now();
        let animation = 0;
        const tick = (time: number) => {
          const progress = Math.min(1, (time - started) / 320);
          setTransform(easeCamera(from, target, progress));
          if (progress < 1) animation = requestAnimationFrame(tick);
        };
        animation = requestAnimationFrame(tick);
        cancel = () => cancelAnimationFrame(animation);
      }
      initialized.current = true;
    };
    update();
    media.addEventListener("change", update);
    return () => { cancel?.(); media.removeEventListener("change", update); };
  }, [target, gesture, size.width, size.height]);
  // The frame the ease is heading for: layout that need not move with every eased frame is placed against it once.
  const settled = useMemo(() => easeCamera(target, target, 1), [target]);
  return useMemo(() => ({ ...transform, target: settled }), [transform, settled]);
}
