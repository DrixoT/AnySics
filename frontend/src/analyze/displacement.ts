import { BODY_SIZE, bodyPose, slopeUnit } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";

export function displacement(scene: Scene, body: Body, directionDeg: number, acceleration: number, seconds: number) {
  const angle = directionDeg * Math.PI / 180;
  const dx = Math.cos(angle), dy = -Math.sin(angle);
  let distance = Math.min(220, Math.max(0, 0.5 * acceleration * seconds * seconds * 40));
  if (body.surfaceId) {
    const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
    if (surface) {
      const unit = slopeUnit(surface), sign = dx * unit.x + dy * unit.y < 0 ? -1 : 1;
      const available = sign > 0 ? surface.length - body.s * surface.length : body.s * surface.length;
      distance = Math.min(distance, Math.max(0, available));
    }
  } else {
    const pose = bodyPose(scene, body);
    if (dy < 0) distance = Math.min(distance, Math.max(0, pose.y - BODY_SIZE / 2));
    if (dy > 0) distance = Math.min(distance, Math.max(0, 640 - BODY_SIZE / 2 - pose.y));
  }
  return { x: dx * distance, y: dy * distance };
}

export function displacementAt(scene: Scene, body: Body, directionDeg: number, acceleration: number, progress: number) {
  return displacement(scene, body, directionDeg, acceleration, Math.max(0, Math.min(1, progress)) * 2);
}
