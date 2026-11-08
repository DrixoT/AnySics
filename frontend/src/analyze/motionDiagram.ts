import { bodyPose } from "../scene/geometry";
import type { Scene } from "../scene/types";
import { displacementAt, ropeDisplacements } from "./displacement";
import type { Analysis } from "./api";

export function motionDiagram(scene: Scene, answer: Analysis, arrowBelow: Record<string, number> = {}) {
  if (answer.regime === "static") return [];
  const members = answer.motion.flatMap((motion) => {
    const body = scene.bodies.find(({ id }) => id === motion.bodyId);
    return body ? [{ body, motion }] : [];
  });
  const linked = members.length > 1 && scene.ropes.length
    ? ropeDisplacements(scene, members.map(({ body, motion }) => ({ body, directionDeg: motion.directionDeg })), answer.acceleration, 2, arrowBelow)
    : [];
  return members.flatMap(({ body, motion }, index) => {
    const start = bodyPose(scene, body), hanging = scene.ropes.some(({ fromBodyId, toBodyId }) => fromBodyId === body.id || toBodyId === body.id) && !body.surfaceId;
    return Array.from({ length: 8 }, (_, sample) => {
      const progress = (sample + 1) / 8;
      const shift = linked.length ? { x: linked[index].x * progress ** 2, y: linked[index].y * progress ** 2 } : displacementAt(scene, body, motion.directionDeg, answer.acceleration, progress, arrowBelow[body.id] ?? 0);
      return { bodyId: body.id, x: start.x + shift.x + (hanging ? -10 : 0), y: start.y + shift.y, progress, opacity: 0.35 + sample / 7 * 0.45 };
    });
  });
}
