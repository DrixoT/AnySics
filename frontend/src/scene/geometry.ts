import type { Body, Pulley, Rope, Scene, Spring, Surface } from "./types";

const radians = (degrees: number) => degrees * Math.PI / 180;
export const BODY_SIZE = 56;
/** World units per metre: spring stretch is read in it, and Analyze moves bodies by it. */
export const PX_PER_METRE = 40;
/** The shortest a spring is drawn or squeezed to, in world units (its two leads and a tight coil). */
export const SPRING_MIN = 24;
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
export function snapTarget(scene: Scene, point: { x: number; y: number }) {
  const snap = nearestSurface(scene, point);
  return snap && snap.distance <= 60 ? snap : null;
}
export function constrainBodyDrag(scene: Scene, body: Body, point: { x: number; y: number }) {
  const surface = scene.surfaces.find((surface) => surface.id === body.surfaceId);
  if (surface) {
    const snap = nearestSurface({ ...scene, surfaces: [surface] }, point)!;
    return bodyPose(scene, { ...body, s: springClamp(scene, body, snap.s) });
  }
  const tied = scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id);
  return tied ? bodyPose(scene, { ...body, y: point.y }) : { ...point, rotationDeg: 0 };
}
/**
 * A spring's layout on its block's surface: the post on the surface line at `end`, `along` pointing from the post
 * toward the block, the spring axis at the block's centre height, its length to the block's near face (world units),
 * the natural-length tick on the surface line, and the signed stretch `x` in metres (positive stretched).
 */
export function springGeometry(scene: Scene, spring: Spring) {
  const body = scene.bodies.find(({ id }) => id === spring.bodyId), surface = body && scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!body || !surface) return null;
  const slope = slopeUnit(surface), sign = spring.end === 0 ? 1 : -1, along = { x: slope.x * sign, y: slope.y * sign };
  const normal = surfaceNormal(surface), base = pointOnSurface(surface, spring.end), lift = BODY_SIZE / 2;
  const length = Math.abs(body.s - spring.end) * surface.length - BODY_SIZE / 2, rest = spring.rest * PX_PER_METRE;
  const post = { x: base.x + normal.x * lift, y: base.y + normal.y * lift };
  return {
    body, surface, along, normal, base, post, length, sign,
    face: { x: post.x + along.x * length, y: post.y + along.y * length },
    tick: { x: base.x + along.x * rest, y: base.y + along.y * rest },
    x: length / PX_PER_METRE - spring.rest,
  };
}

/** Half-coils in a drawn spring and their half-width (world units): the zigzag stretches, it never adds coils. */
export const SPRING_COILS = 8, SPRING_WIDTH = 9, SPRING_LEAD = 6;

/** The spring as a flat point list, post to block face: a short lead, the zigzag, a short lead. */
export function springPoints(layout: NonNullable<ReturnType<typeof springGeometry>>) {
  const { post, along, normal } = layout, length = Math.max(SPRING_MIN, layout.length), coil = (length - 2 * SPRING_LEAD) / SPRING_COILS;
  const at = (distance: number, side = 0) => [post.x + along.x * distance + normal.x * side, post.y + along.y * distance + normal.y * side];
  const zig = Array.from({ length: SPRING_COILS }, (_, index) => at(SPRING_LEAD + coil * (index + .5), index % 2 ? -SPRING_WIDTH : SPRING_WIDTH)).flat();
  return [...at(0), ...at(SPRING_LEAD), ...zig, ...at(length - SPRING_LEAD), ...at(length)];
}

/** Height of the `x` dimension line above the surface line: clear of the block (56) and the spring's post. */
export const DIMENSION_LIFT = BODY_SIZE + 28;

/**
 * The textbook dimension for `x`: a line at DIMENSION_LIFT from the natural length to the block's attachment face (on
 * the compressed side when x < 0), its two end ticks, a dashed extension down to the natural-length tick, a short one
 * up from the block's top corner, and where its value sits, centred on the span. At x = 0 there is no span.
 */
export function springDimension(layout: NonNullable<ReturnType<typeof springGeometry>>) {
  const { base, along, normal, tick } = layout, at = (distance: number, height: number) => ({ x: base.x + along.x * distance + normal.x * height, y: base.y + along.y * distance + normal.y * height });
  const rest = (tick.x - base.x) * along.x + (tick.y - base.y) * along.y, face = layout.length, lift = DIMENSION_LIFT;
  const end = (distance: number) => [at(distance, lift - 5), at(distance, lift + 5)] as const;
  return {
    from: at(rest, lift), to: at(face, lift), span: Math.abs(face - rest) > 1, ends: [end(rest), end(face)],
    restExtension: [at(rest, 10), at(rest, lift + 5)] as const, faceExtension: [at(face, BODY_SIZE + 4), at(face, lift + 5)] as const,
    value: at((rest + face) / 2, lift + 15),
  };
}

/** `s` kept where the block's spring (if any) is at least SPRING_MIN long. */
export function springClamp(scene: Scene, body: Body, s: number) {
  const spring = scene.springs.find(({ bodyId }) => bodyId === body.id), surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!spring || !surface) return s;
  const reach = (BODY_SIZE / 2 + SPRING_MIN) / surface.length;
  return spring.end === 0 ? Math.max(s, Math.min(1, reach)) : Math.min(s, Math.max(0, 1 - reach));
}

/** Textbook reading of a signed value: two decimals, and never `-0.00`. */
export function signed(value: number, digits = 2) {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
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
  if (!hanging(from) && !hanging(to)) {
    return [from, to].flatMap((body) => { const pose = bodyPose(scene, body), face = forceEdgePoint(pose, Math.atan2(pose.y - pulley.y, pulley.x - pose.x) * 180 / Math.PI, pose.rotationDeg); return [face.x, face.y, pulley.x, pulley.y]; });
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

/** Drawing geometry only; ropePath remains the shared layout/physics contract. */
export function ropeDrawingPath(scene: Scene, rope: Rope) {
  const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId);
  const bodies = [rope.fromBodyId, rope.toBodyId].map((id) => scene.bodies.find((body) => body.id === id));
  if (!pulley || !bodies[0] || !bodies[1] || bodies.every((body) => body?.surfaceId !== null)) return null;
  const radius = pulleyRadius(scene, pulley);
  const ends = bodies.map((body) => {
    const pose = bodyPose(scene, body!);
    if (body!.surfaceId === null) {
      const angle = pose.x < pulley.x ? Math.PI : 0;
      return { point: { x: pose.x, y: pose.y - BODY_SIZE / 2 }, angle };
    }
    const dx = pose.x - pulley.x, dy = pose.y - pulley.y, distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx), offset = Math.acos(Math.min(1, radius / distance));
    const candidates = [angle - offset, angle + offset];
    const tangentAngle = candidates.sort((a, b) => Math.sin(a) - Math.sin(b))[0];
    const tangent = { x: pulley.x + Math.cos(tangentAngle) * radius, y: pulley.y + Math.sin(tangentAngle) * radius };
    return { point: forceEdgePoint(pose, Math.atan2(pose.y - tangent.y, tangent.x - pose.x) * 180 / Math.PI, pose.rotationDeg), angle: tangentAngle };
  });
  const [from, to] = ends;
  const entry = { x: pulley.x + Math.cos(from.angle) * radius, y: pulley.y + Math.sin(from.angle) * radius };
  const exit = { x: pulley.x + Math.cos(to.angle) * radius, y: pulley.y + Math.sin(to.angle) * radius };
  return { start: from.point, end: to.point, entry, exit, center: pulley, radius, startAngle: from.angle, endAngle: to.angle, anticlockwise: entry.x > exit.x };
}

export function forceEdgePoint(center: { x: number; y: number }, angleDeg: number, rotationDeg = 0, size = BODY_SIZE) {
  const angle = -radians(angleDeg), dx = Math.cos(angle), dy = Math.sin(angle);
  const rotation = radians(rotationDeg), localX = dx * Math.cos(rotation) + dy * Math.sin(rotation), localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
  const scale = (size / 2) / Math.max(Math.abs(localX), Math.abs(localY));
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

export function sceneBounds(scene: Scene) {
  const points: { x: number; y: number }[] = [];
  const add = (x: number, y: number) => points.push({ x, y });
  for (const surface of scene.surfaces) {
    const end = surfaceEnd(surface);
    add(surface.x, surface.y); add(end.x, end.y);
    if (surface.angleDeg > 0) add(end.x, surface.y);
  }
  for (const body of scene.bodies) {
    const pose = bodyPose(scene, body), angle = radians(pose.rotationDeg);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) add(pose.x + (sx * BODY_SIZE / 2) * Math.cos(angle) - (sy * BODY_SIZE / 2) * Math.sin(angle), pose.y + (sx * BODY_SIZE / 2) * Math.sin(angle) + (sy * BODY_SIZE / 2) * Math.cos(angle));
  }
  for (const pulley of scene.pulleys) { const radius = pulleyRadius(scene, pulley); add(pulley.x - radius, pulley.y - radius); add(pulley.x + radius, pulley.y + radius); }
  for (const rope of scene.ropes) { const path = ropePath(scene, rope); for (let i = 0; i + 1 < path.length; i += 2) add(path[i], path[i + 1]); }
  for (const spring of scene.springs) {
    const layout = springGeometry(scene, spring); if (!layout) continue;
    add(layout.base.x, layout.base.y); add(layout.base.x + layout.normal.x * BODY_SIZE, layout.base.y + layout.normal.y * BODY_SIZE); add(layout.tick.x, layout.tick.y);
  }
  for (const force of scene.appliedForces) {
    const body = scene.bodies.find((item) => item.id === force.bodyId); if (!body) continue;
    const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), length = Math.max(30, Math.min(180, force.magnitude * 6)), angle = -radians(force.angleDeg);
    add(start.x, start.y); add(start.x + Math.cos(angle) * length, start.y + Math.sin(angle) * length);
  }
  if (!points.length) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX: Math.min(...points.map(({ x }) => x)), minY: Math.min(...points.map(({ y }) => y)), maxX: Math.max(...points.map(({ x }) => x)), maxY: Math.max(...points.map(({ y }) => y)) };
}

export function elementBounds(scene: Scene, id: string) {
  const body = scene.bodies.find((body) => body.id === id);
  if (body) {
    const pose = bodyPose(scene, body), angle = radians(pose.rotationDeg), extent = BODY_SIZE / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    return { minX: pose.x - extent, maxX: pose.x + extent, minY: pose.y - extent, maxY: pose.y + extent };
  }
  const surface = scene.surfaces.find((surface) => surface.id === id);
  if (surface) { const end = surfaceEnd(surface); return { minX: surface.x, maxX: end.x, minY: end.y, maxY: surface.y + 12 }; }
  const pulley = scene.pulleys.find((pulley) => pulley.id === id);
  if (pulley) { const radius = pulleyRadius(scene, pulley); return { minX: pulley.x - radius, maxX: pulley.x + radius, minY: pulley.y - radius - 16, maxY: pulley.y + radius }; }
  const rope = scene.ropes.find((rope) => rope.id === id);
  let points = rope ? ropePath(scene, rope) : [];
  const spring = scene.springs.find((spring) => spring.id === id), springLayout = spring && springGeometry(scene, spring);
  // A spring reaches up to its x dimension and value, so what is placed beside it (its k chip) clears them.
  if (springLayout) { const value = springDimension(springLayout).value, top = { x: value.x + springLayout.normal.x * 12, y: value.y + springLayout.normal.y * 12 }; points = [springLayout.base.x, springLayout.base.y, springLayout.base.x + springLayout.normal.x * BODY_SIZE, springLayout.base.y + springLayout.normal.y * BODY_SIZE, springLayout.face.x, springLayout.face.y, springLayout.tick.x, springLayout.tick.y, top.x, top.y]; }
  const force = scene.appliedForces.find((force) => force.id === id), forceBody = force && scene.bodies.find((body) => body.id === force.bodyId);
  if (force && forceBody) {
    const pose = bodyPose(scene, forceBody), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), length = Math.max(30, Math.min(180, force.magnitude * 6));
    points = [pose.x, pose.y, start.x, start.y, start.x + Math.cos(radians(force.angleDeg)) * length, start.y - Math.sin(radians(force.angleDeg)) * length];
  }
  if (!points.length) return null;
  const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
