import { BODY_SIZE, CAR_WHEELS, blocksTouching, bodyName, bodyPose, forceEdgePoint, isCar, isRound, isWall, ropeDrawingPath, ropePath, springGeometry, surfaceNormal, tetherGeometry } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";

export type Point = { x: number; y: number };
type Pose = { x: number; y: number; rotationDeg: number };

/**
 * Where a force can act on a body, in the body's own frame (`at`, see `toLocal`): its centre, the middle of a line
 * along which it touches a surface, a wall or another body (a car touches only at its wheels), and where a rope, a
 * spring or the scene's push holds it. `name` finishes "acting …" in a sentence. A force with no point of its own acts
 * at the centre, and its arrow leaves the body's edge as it always has.
 */
export type ApplicationPoint = { at: Point; kind: "centre" | "contact" | "rope" | "spring" | "push"; name: string };

const HALF = BODY_SIZE / 2;
/** How near, in screen px, a dragged point must come to an application point to snap onto it. */
export const POINT_SNAP_PX = 8;

/**
 * A world point in a body's own frame: from its centre, x along its base and y down it (as the canvas draws), turned
 * with the body, so a point on a block on a slope stays on the same spot of the block. `toWorld` goes back.
 */
export function toLocal(pose: Pose, world: Point): Point {
  const r = pose.rotationDeg * Math.PI / 180, dx = world.x - pose.x, dy = world.y - pose.y;
  return { x: dx * Math.cos(r) + dy * Math.sin(r), y: -dx * Math.sin(r) + dy * Math.cos(r) };
}
export function toWorld(pose: Pose, local: Point): Point {
  const r = pose.rotationDeg * Math.PI / 180;
  return { x: pose.x + local.x * Math.cos(r) - local.y * Math.sin(r), y: pose.y + local.x * Math.sin(r) + local.y * Math.cos(r) };
}

/** A local point kept on or inside the body: its square, or its circle when it is round. */
export function clampToBody(body: Body, local: Point): Point {
  if (isRound(body)) {
    const reach = Math.hypot(local.x, local.y);
    return reach <= HALF ? local : { x: local.x * HALF / reach, y: local.y * HALF / reach };
  }
  return { x: Math.max(-HALF, Math.min(HALF, local.x)), y: Math.max(-HALF, Math.min(HALF, local.y)) };
}

const tidy = (value: number) => Math.abs(value) < 1e-9 ? 0 : Math.round(value * 1000) / 1000;

/** The points a force on `body` can act at, centre first, then its contacts, then what holds it; none twice. */
export function applicationPoints(scene: Scene, body: Body): ApplicationPoint[] {
  const pose = bodyPose(scene, body), points: ApplicationPoint[] = [{ at: { x: 0, y: 0 }, kind: "centre", name: "at the centre" }];
  const add = (world: Point, kind: ApplicationPoint["kind"], name: string) => {
    const local = clampToBody(body, toLocal(pose, world)), at = { x: tidy(local.x), y: tidy(local.y) };
    if (!points.some((point) => Math.hypot(point.at.x - at.x, point.at.y - at.y) < 2)) points.push({ at, kind, name });
  };
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (surface) {
    const where = isWall(surface) ? "where it touches the wall" : "where it touches the surface";
    // The face toward the surface (its middle), or for a car the bottom of each wheel.
    if (isCar(body)) for (const side of [-1, 1]) add(toWorld(pose, { x: side * CAR_WHEELS.x, y: CAR_WHEELS.y + CAR_WHEELS.radius }), "contact", where);
    else { const normal = surfaceNormal(surface); add({ x: pose.x - normal.x * HALF, y: pose.y - normal.y * HALF }, "contact", where); }
  }
  // Another body it touches: two bodies as wide meet halfway between their centres (stacked, or side by side).
  for (const other of blocksTouching(scene, body)) {
    const there = bodyPose(scene, other);
    add({ x: (pose.x + there.x) / 2, y: (pose.y + there.y) / 2 }, "contact", `where it touches ${bodyName(other).toLowerCase()} ${other.label}`);
  }
  for (const rope of scene.ropes) {
    if (rope.fromBodyId !== body.id && rope.toBodyId !== body.id) continue;
    // Where the rope is drawn meeting the body: the end of its path nearest the body's centre.
    const drawn = ropeDrawingPath(scene, rope), ends = drawn ? [drawn.start, drawn.end] : (() => { const path = ropePath(scene, rope); return path.length >= 4 ? Array.from({ length: path.length / 2 }, (_, index) => ({ x: path[index * 2], y: path[index * 2 + 1] })) : []; })();
    const end = ends.reduce<Point | null>((best, point) => !best || Math.hypot(point.x - pose.x, point.y - pose.y) < Math.hypot(best.x - pose.x, best.y - pose.y) ? point : best, null);
    if (end) add(end, "rope", "where the rope is tied");
  }
  for (const tether of scene.tethers) {
    const layout = tether.bodyId === body.id ? tetherGeometry(scene, tether) : null;
    if (layout) add(layout.face, "rope", "where the rope is tied");
  }
  for (const spring of scene.springs) {
    const layout = spring.bodyId === body.id ? springGeometry(scene, spring) : null;
    if (layout) add(layout.face, "spring", "where the spring is fixed");
  }
  for (const push of scene.appliedForces) {
    // The hand pushes on the face behind the push.
    if (push.bodyId === body.id) add(forceEdgePoint(pose, push.angleDeg + 180, pose.rotationDeg, BODY_SIZE, isRound(body)), "push", "where the hand pushes");
  }
  return points;
}

/** Whether a force's point is its body's centre, which it also is when it has none. */
export const atCentre = (at: Point | undefined) => !at || Math.hypot(at.x, at.y) < 0.5;

/**
 * The application point a dragged local point snaps to, within `reach` world units; otherwise the point itself, kept
 * on the body. `at` is undefined at the centre, the point a force has when it has none of its own.
 */
export function snapPoint(body: Body, local: Point, points: ApplicationPoint[], reach: number): { at: Point | undefined; snapped: ApplicationPoint | null } {
  let best: ApplicationPoint | null = null, gap = reach;
  for (const point of points) { const off = Math.hypot(point.at.x - local.x, point.at.y - local.y); if (off <= gap) { best = point; gap = off; } }
  const kept = clampToBody(body, local), at = best ? best.at : { x: tidy(kept.x), y: tidy(kept.y) };
  return { at: atCentre(at) ? undefined : at, snapped: best };
}

/** The application point `at` lies on, if any (the centre when it has none). */
export function pointAt(points: ApplicationPoint[], at: Point | undefined) {
  const spot = at ?? { x: 0, y: 0 };
  return points.find((point) => Math.hypot(point.at.x - spot.x, point.at.y - spot.y) < 0.5) ?? null;
}

/** How a force's point reads in a sentence: "where it touches the surface", or where it is on the body; "" at the centre. */
export function pointName(points: ApplicationPoint[], at: Point | undefined) {
  if (atCentre(at)) return "";
  const named = pointAt(points, at);
  if (named) return named.name;
  return Math.abs(Math.abs(at!.x) - HALF) < 0.5 || Math.abs(Math.abs(at!.y) - HALF) < 0.5 || Math.abs(Math.hypot(at!.x, at!.y) - HALF) < 0.5 ? "on its edge" : "inside it";
}

/**
 * The next application point after `at` (or before it, `back`): the key P steps a force's point from the centre (no
 * point of its own) through the others and back to the centre. A point between them steps to the first after the centre.
 */
export function nextPoint(points: ApplicationPoint[], at: Point | undefined, back = false): Point | undefined {
  const ring: (Point | undefined)[] = [undefined, ...points.filter((point) => !atCentre(point.at)).map((point) => point.at)];
  const index = atCentre(at) ? 0 : ring.findIndex((point) => !!point && Math.hypot(point.x - at!.x, point.y - at!.y) < 0.5);
  if (index < 0) return ring[back ? ring.length - 1 : Math.min(1, ring.length - 1)];
  return ring[(index + (back ? ring.length - 1 : 1)) % ring.length];
}

/**
 * Where an arrow from `from` (a world point on or in the body) along `angleDeg` (counter-clockwise from +x, y up)
 * starts to show: where its line leaves the body, the edge of its square or (`round`) its circle, when it runs through
 * the body first; else `from` itself (a point on the edge, pointing out of the body or along its face). From the centre
 * this is `forceEdgePoint`.
 */
export function exitPoint(pose: Pose, from: Point, angleDeg: number, round: boolean): Point {
  const r = angleDeg * Math.PI / 180, d = { x: Math.cos(r), y: -Math.sin(r) };
  const p = toLocal(pose, from), q = toLocal({ ...pose, x: 0, y: 0 }, d), probe = { x: p.x + q.x * .5, y: p.y + q.y * .5 };
  const inside = round ? Math.hypot(probe.x, probe.y) < HALF - 1e-6 : Math.abs(probe.x) < HALF - 1e-6 && Math.abs(probe.y) < HALF - 1e-6;
  if (!inside) return { ...from };
  let t: number;
  if (round) {
    const b = p.x * q.x + p.y * q.y, c = p.x * p.x + p.y * p.y - HALF * HALF;
    t = -b + Math.sqrt(Math.max(0, b * b - c));
  } else {
    const along = (start: number, step: number) => Math.abs(step) < 1e-9 ? Infinity : ((step > 0 ? HALF : -HALF) - start) / step;
    t = Math.min(along(p.x, q.x), along(p.y, q.y));
  }
  t = Math.max(0, Number.isFinite(t) ? t : 0);
  return { x: from.x + d.x * t, y: from.y + d.y * t };
}
