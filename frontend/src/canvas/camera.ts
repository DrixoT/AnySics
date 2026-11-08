import { useEffect, useMemo, useRef } from "react";
import { useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";
import { sceneBounds } from "../scene/geometry";

const WORLD_W = 1100, WORLD_H = 640;
export type StageTransform = { scale: number; offsetX: number; offsetY: number; worldToScreen: (x: number, y: number) => { x: number; y: number }; screenToWorld: (x: number, y: number) => { x: number; y: number } };
type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Fits the scene into the stage; the frame only grows within a scene epoch so the camera never jumps while editing. */
export function useStageCamera(scene: Scene, size: { width: number; height: number }): StageTransform {
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch), frameRef = useRef<{ epoch: number; box: Box } | null>(null);
  const frame = useMemo(() => {
    const empty = !scene.surfaces.length && !scene.bodies.length && !scene.pulleys.length;
    const bounds = sceneBounds(scene);
    const padded = empty ? { minX: 0, minY: 0, maxX: WORLD_W, maxY: WORLD_H } : { minX: bounds.minX - 120, minY: bounds.minY - 140, maxX: bounds.maxX + 120, maxY: bounds.maxY + 140 };
    const previous = frameRef.current;
    const box = !previous || previous.epoch !== sceneEpoch ? padded : { minX: Math.min(previous.box.minX, padded.minX), minY: Math.min(previous.box.minY, padded.minY), maxX: Math.max(previous.box.maxX, padded.maxX), maxY: Math.max(previous.box.maxY, padded.maxY) };
    frameRef.current = { epoch: sceneEpoch, box };
    return box;
  }, [scene, sceneEpoch]);
  const transform = useMemo<StageTransform>(() => {
    const width = frame.maxX - frame.minX, height = frame.maxY - frame.minY;
    const scale = Math.min(1.6, size.width / width || 1, size.height / height || 1);
    const offsetX = (size.width - width * scale) / 2 - frame.minX * scale, offsetY = (size.height - height * scale) / 2 - frame.minY * scale;
    return { scale, offsetX, offsetY, worldToScreen: (x, y) => ({ x: offsetX + x * scale, y: offsetY + y * scale }), screenToWorld: (x, y) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale }) };
  }, [size, frame]);
  useEffect(() => { window.dispatchEvent(new Event("anysics-stage-transform")); }, [transform]);
  return transform;
}
