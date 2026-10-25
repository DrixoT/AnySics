import type { Body, Pulley, Rope, Scene, Surface } from "./types";

const radians = (degrees: number) => degrees * Math.PI / 180;
export const BODY_SIZE = 56;
export const surfaceEnd = (surface: Surface) => ({
  x: surface.x + surface.length * Math.cos(radians(surface.angleDeg)),
  y: surface.y - surface.length * Math.sin(radians(surface.angleDeg)),
});
export function pointOnSurface(surface: Surface, s: number) {
  return { x: surface.x + surface.length * s * Math.cos(radians(surface.angleDeg)), y: surface.y - surface.length * s * Math.sin(radians(surface.angleDeg)) };
}
export function slopeUnit(surface: Surface) { return { x: Math.cos(radians(surface.angleDeg)), y: -Math.sin(radians(surface.angleDeg)) }; }
export function surfaceNormal(surface: Surface) { const slope = slopeUnit(surface); return { x: slope.y, y: -slope.x }; }
export function bodyPose(scene: Scene, body: Body) {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface) {
    const rope = scene.ropes.find((item) => item.fromBodyId === body.id || item.toBodyId === body.id);
    const pulley = rope && scene.pulleys.find((item) => item.id === rope.pulleyId);
    if (!pulley) return { x: body.x, y: body.y, rotationDeg: 0 };
    const radius = pulleyRadius(scene, pulley);
    const otherId = rope.fromBodyId === body.id ? rope.toBodyId : rope.fromBodyId;
    const other = scene.bodies.find((item) => item.id === otherId);
    const direction = other?.surfaceId === null && scene.bodies.length === 2
      ? (body.x <= (other?.x ?? body.x) ? -1 : 1)
      : body.x < pulley.x ? -1 : 1;
    return { x: pulley.x + direction * radius, y: body.y, rotationDeg: 0 };
  }
  const point = pointOnSurface(surface, body.s), normal = surfaceNormal(surface);
  return { x: point.x + normal.x * BODY_SIZE / 2, y: point.y + normal.y * BODY_SIZE / 2, rotationDeg: -surface.angleDeg };
}
export function nearestSurface(scene: Scene, point: { x: number; y: number }) {
  let nearest: { surfaceId: string; s: number; distance: number } | null = null;
  for (const surface of scene.surfaces) {
    const start = { x: surface.x, y: surface.y }, unit = slopeUnit(surface);
    const s = Math.max(0, Math.min(1, ((point.x - start.x) * unit.x + (point.y - start.y) * unit.y) / surface.length));
    const projected = pointOnSurface(surface, s), distance = Math.hypot(point.x - projected.x, point.y - projected.y);
    if (!nearest || distance < nearest.distance) nearest = { surfaceId: surface.id, s, distance };
  }
  return nearest;
}
export function pulleyRadius(scene: Scene, pulley: Pulley) {
  const rope = scene.ropes.find((item) => item.pulleyId === pulley.id);
  return rope && [rope.fromBodyId, rope.toBodyId].every((id) => scene.bodies.find((body) => body.id === id)?.surfaceId === null) ? 32 : 20;
}
export function ropePath(scene: Scene, rope: Rope): number[] {
  const pulley = scene.pulleys.find(({ id }) => id === rope.pulleyId);
  const from = scene.bodies.find(({ id }) => id === rope.fromBodyId), to = scene.bodies.find(({ id }) => id === rope.toBodyId);
  if (!pulley || !from || !to) return [];
  const radius = pulleyRadius(scene, pulley);
  const hanging = (body: Body) => body.surfaceId === null;
  if (hanging(from) && hanging(to)) {
    const left = from.x <= to.x ? from : to, right = left === from ? to : from;
    const leftPose = bodyPose(scene, left), rightPose = bodyPose(scene, right);
    const arc = Array.from({ length: 9 }, (_, index) => {
      const angle = Math.PI + Math.PI * index / 8;
      return [pulley.x + Math.cos(angle) * radius, pulley.y + Math.sin(angle) * radius];
    }).flat();
    return [leftPose.x, leftPose.y - BODY_SIZE / 2, leftPose.x, pulley.y, ...arc, rightPose.x, pulley.y, rightPose.x, rightPose.y - BODY_SIZE / 2];
  }
  const onSurface = hanging(from) ? to : from, drop = hanging(from) ? from : to;
  const pose = bodyPose(scene, onSurface), surface = scene.surfaces.find(({ id }) => id === onSurface.surfaceId);
  const unit = surface ? slopeUnit(surface) : { x: 1, y: 0 };
  const dropPose = bodyPose(scene, drop);
  const arc = Array.from({ length: 9 }, (_, index) => {
    const angle = Math.PI + Math.PI * index / 8;
    return [pulley.x + Math.cos(angle) * radius, pulley.y + Math.sin(angle) * radius];
  }).flat();
  return [pose.x + unit.x * BODY_SIZE / 2, pose.y + unit.y * BODY_SIZE / 2, pulley.x - radius, pulley.y, ...arc, pulley.x + radius, pulley.y, dropPose.x, pulley.y, dropPose.x, dropPose.y - BODY_SIZE / 2];
}

export function forceEdgePoint(center: { x: number; y: number }, angleDeg: number, rotationDeg = 0, size = BODY_SIZE) {
  const angle = -radians(angleDeg), dx = Math.cos(angle), dy = Math.sin(angle);
  const rotation = radians(rotationDeg), localX = dx * Math.cos(rotation) + dy * Math.sin(rotation), localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
  const scale = (size / 2) / Math.max(Math.abs(localX), Math.abs(localY));
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}
