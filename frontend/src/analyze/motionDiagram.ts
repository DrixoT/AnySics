import { BODY_SIZE, bodyPose } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { sceneAt } from "./labels";
import { RUN_SECONDS } from "./displacement";

export type MotionDot = { bodyId: string; x: number; y: number; progress: number; opacity: number };

/** Eight equal-time samples over the `travel` seconds each moving body moves, from the same clamped scene the animation draws. */
export function motionDiagram(scene: Scene, answer: Analysis, scale = 1, travel = RUN_SECONDS): MotionDot[] {
  if (answer.regime === "static") return [];
  return Array.from({ length: 8 }, (_, sample) => {
    const progress = (sample + 1) / 8, at = sceneAt(scene, answer, progress * travel / RUN_SECONDS, scale);
    return answer.motion.flatMap(({ bodyId }) => {
      const body = at.bodies.find(({ id }) => id === bodyId);
      if (!body) return [];
      const pose = bodyPose(at, body), hanging = !body.surfaceId && at.ropes.some(({ fromBodyId, toBodyId }) => fromBodyId === bodyId || toBodyId === bodyId);
      return [{ bodyId, x: pose.x + (hanging ? -10 : 0), y: pose.y, progress, opacity: 0.35 + sample / 7 * 0.45 }];
    });
  }).flat();
}

/** Drops dots whose centre lies inside any body's current footprint grown by `pad`. */
export function visibleDots(dots: MotionDot[], scene: Scene, pad = 6) {
  const poses = scene.bodies.map((body) => bodyPose(scene, body)), half = BODY_SIZE / 2 + pad;
  return dots.filter((dot) => !poses.some((pose) => {
    const angle = pose.rotationDeg * Math.PI / 180, dx = dot.x - pose.x, dy = dot.y - pose.y;
    return Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <= half && Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle)) <= half;
  }));
}
