import { BODY_SIZE, bodyPose, pulleyRadius, slopeUnit } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";

/** World units per metre of travel. */
export const PX_PER_METRE = 40;
/** The run the animation plays: progress 0..1 covers these seconds. */
export const RUN_SECONDS = 2;
/** World room reserved below a hanging body in Analyze, shared with the camera framing. */
export const FALL_ROOM = 240;
/** Force arrows keep a scale-independent world length cap so falling labels fit in FALL_ROOM. */
export const FORCE_ARROW_MAX_WORLD = 120;

/** A moving body stops at least one block length short of its pulley, so the end pose never jams the block into the wheel. */
export const PULLEY_GAP = BODY_SIZE;

function allowedDistance(scene: Scene, body: Body, directionDeg: number, arrowBelow = 0) {
  const angle = directionDeg * Math.PI / 180;
  const dx = Math.cos(angle), dy = -Math.sin(angle), pose = bodyPose(scene, body);
  if (body.surfaceId) {
    const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
    if (!surface) return 220;
    const unit = slopeUnit(surface), sign = dx * unit.x + dy * unit.y < 0 ? -1 : 1;
    let available = sign > 0 ? (1 - body.s) * surface.length : body.s * surface.length;
    const atPulley = scene.ropes.some((rope) => rope.pulleyId && (rope.fromBodyId === body.id || rope.toBodyId === body.id));
    if (atPulley && sign > 0) {
      const pulley = scene.pulleys.find((item) => item.id === scene.ropes.find((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id)?.pulleyId);
      if (pulley) available = Math.max(0, available - pulleyRadius(scene, pulley) - PULLEY_GAP);
    }
    return Math.max(0, available - BODY_SIZE / 2);
  }
  const rope = scene.ropes.find((item) => item.fromBodyId === body.id || item.toBodyId === body.id);
  const pulley = rope && scene.pulleys.find((item) => item.id === rope.pulleyId);
  if (dy < 0 && pulley) return Math.max(0, pose.y - (pulley.y + pulleyRadius(scene, pulley) + PULLEY_GAP + BODY_SIZE / 2));
  if (dy < 0) return Math.max(0, pose.y - BODY_SIZE / 2);
  if (dy > 0) return Math.max(0, FALL_ROOM - arrowBelow - BODY_SIZE / 2);
  return 220;
}

export function displacement(scene: Scene, body: Body, directionDeg: number, acceleration: number, seconds: number, limit = 220, arrowBelow = 0) {
  const angle = directionDeg * Math.PI / 180, dx = Math.cos(angle), dy = -Math.sin(angle);
  const distance = Math.min(Math.max(0, limit), Math.max(0, allowedDistance(scene, body, directionDeg, arrowBelow)), Math.max(0, 0.5 * acceleration * seconds * seconds * PX_PER_METRE));
  return { x: dx * distance, y: dy * distance };
}

export function ropeDisplacements(scene: Scene, members: { body: Body; directionDeg: number }[], acceleration: number, seconds: number, arrowBelowByBody: Record<string, number> = {}) {
  const requested = Math.max(0, 0.5 * acceleration * seconds * seconds * PX_PER_METRE);
  const common = Math.min(220, requested, ...members.map(({ body, directionDeg }) => allowedDistance(scene, body, directionDeg, arrowBelowByBody[body.id] ?? 0)));
  return members.map(({ directionDeg }) => {
    const angle = directionDeg * Math.PI / 180;
    return { x: Math.cos(angle) * common, y: -Math.sin(angle) * common };
  });
}

export function displacementAt(scene: Scene, body: Body, directionDeg: number, acceleration: number, progress: number, arrowBelow = 0) {
  return displacement(scene, body, directionDeg, acceleration, Math.max(0, Math.min(1, progress)) * RUN_SECONDS, 220, arrowBelow);
}
