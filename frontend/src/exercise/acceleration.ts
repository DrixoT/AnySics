import type { Analysis, StudentForce } from "../analyze/api";
import { MARKER_LENGTH } from "../analyze/labels";
import { BODY_SIZE, bodyPose, forceEdgePoint, isRound, isWall, pulleyRadius, ropePath, springGeometry, springPoints, supportSurface, surfaceEnd, surfaceNormal, tetherGeometry, tetherPoints } from "../scene/geometry";
import type { Scene } from "../scene/types";
import { atCentre, exitPoint, toWorld, type Point } from "./points";

/**
 * The student's arrow for a body's acceleration (symbol a). It is no force: no object exerts it, it never joins a sum of
 * forces, a moment or a play, and it is drawn beside its body, not from it. One per body; none means a = 0.
 */
export const ACCELERATION = "acceleration" as const;
export const isAcceleration = (force: Pick<StudentForce, "type">) => force.type === ACCELERATION;
/** The arrows that are forces: everything the student draws but the `a` arrows. */
export const forcesOnly = <T extends Pick<StudentForce, "type">>(forces: T[]) => forces.filter((force) => !isAcceleration(force));

/** Screen px: the `a` arrow's length, Analyze's dashed acceleration marker's. */
export const ACCELERATION_PX = MARKER_LENGTH;
/** Screen px from the `a` arrow's middle that it, its head and its symbol sweep as it turns. */
const SWEEP_PX = ACCELERATION_PX / 2 + 8;
/** Screen px kept between that sweep and the body, the other arrows and the scene's lines. */
const ROOM_PX = 8;
/** Screen px: a student's force arrow, and the room its symbol takes past its tip. */
const FORCE_PX = 80, SYMBOL_PX = 22;
/** The ways a spot may lie from its body, in degrees from straight out of its surface toward along it, in order. */
// Just above level comes before level: beside a body on the ground, a spot level with its middle is too near the ground,
// and under a body stacked on top of it, the one just above it is still nearer its own.
const SPOT_ANGLES = [45, -45, 67.5, -67.5, 22.5, -22.5, 78.75, -78.75, 90, -90, 0, 112.5, -112.5, 135, -135, 157.5, -157.5, 180];

/** A body's real acceleration at the start, or null when it is zero: the backend's `body_acceleration` (compare.py). */
export function bodyAcceleration(reference: Analysis, bodyId: string): { angleDeg: number; size: number } | null {
  if (reference.regime !== "moving") return null;
  const motion = reference.motion.find((item) => item.bodyId === bodyId);
  if (!motion) return null;
  const size = Math.abs(motion.acceleration ?? reference.acceleration);
  return size > 1e-6 ? { angleDeg: motion.directionDeg, size } : null;
}

/** Where a student's force arrow leaves its body (world units): from the point it acts at, else from the edge. */
export function forceStart(scene: Scene, force: StudentForce, dragged?: Point) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  // While its tail is dragged, the arrow is drawn from the dragged point, the centre included.
  const at = dragged ?? (atCentre(force.at) ? undefined : force.at);
  const pose = bodyPose(scene, body), round = isRound(body), point = at ? toWorld(pose, at) : null;
  const start = point ? exitPoint(pose, point, force.angleDeg, round) : forceEdgePoint(pose, force.angleDeg, pose.rotationDeg, BODY_SIZE, round);
  return { body, pose, point, start };
}

type Segment = { from: Point; to: Point };
const distanceToSegment = (point: Point, { from, to }: Segment) => {
  const dx = to.x - from.x, dy = to.y - from.y;
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
};
const pathSegments = (points: number[]) => points.slice(0, -2).flatMap((_, index) => index % 2 ? [] : [{ from: { x: points[index], y: points[index + 1] }, to: { x: points[index + 2], y: points[index + 3] } }]);
const unit = (x: number, y: number) => { const length = Math.hypot(x, y) || 1; return { x: x / length, y: y / length }; };

/**
 * Where each body's `a` arrow is drawn: the middle it turns about, in world units, beside the body. Like Analyze's
 * marker it sits on the side away from the surface the body rests on (above it on the ground), off a corner first, so
 * it keeps clear of the forces drawn from the body's faces: the corner on the right, then the left, then round to the
 * sides and the top (never into the ground under it), each a little further out if need be, plainly nearer its own
 * body than any other where it can be. It moves only when something is in its way: a body, a surface, a rope or spring, a pulley, a
 * push's hand, an arrow the student drew (with its symbol), or another body's `a`. The place never depends on the
 * answer, so it gives nothing away.
 */
export function accelerationSpots(scene: Scene, forces: StudentForce[], scale: number): Record<string, Point> {
  const sweep = SWEEP_PX / scale, room = ROOM_PX / scale;
  const segments: Segment[] = [];
  for (const surface of scene.surfaces) {
    const end = surfaceEnd(surface);
    segments.push({ from: surface, to: end });
    // A slope's wedge: its upright side and its base.
    if (surface.angleDeg && !isWall(surface) && surface.pivot == null) {
      const corner = surface.angleDeg > 0 ? { x: end.x, y: surface.y } : { x: surface.x, y: end.y };
      segments.push({ from: end, to: corner }, { from: surface, to: corner });
    }
  }
  for (const rope of scene.ropes) segments.push(...pathSegments(ropePath(scene, rope)));
  for (const tether of scene.tethers) { const layout = tetherGeometry(scene, tether); if (layout) segments.push(...pathSegments(tetherPoints(layout, tether.length))); }
  for (const spring of scene.springs) { const layout = springGeometry(scene, spring); if (layout) segments.push(...pathSegments(springPoints(layout))); }
  // The student's force arrows, each from where it leaves its body to past its symbol.
  for (const force of forcesOnly(forces)) {
    const placed = forceStart(scene, force);
    if (!placed) continue;
    const way = force.angleDeg * Math.PI / 180, reach = (FORCE_PX + SYMBOL_PX) / scale;
    segments.push({ from: placed.start, to: { x: placed.start.x + Math.cos(way) * reach, y: placed.start.y - Math.sin(way) * reach } });
  }
  const discs: (Point & { r: number })[] = [
    ...scene.pulleys.map((pulley) => ({ x: pulley.x, y: pulley.y, r: pulleyRadius(scene, pulley) })),
    // The hand drawn behind each push.
    ...scene.appliedForces.flatMap((push) => {
      const body = scene.bodies.find(({ id }) => id === push.bodyId);
      if (!body) return [];
      const pose = bodyPose(scene, body), back = forceEdgePoint(pose, push.angleDeg + 180, pose.rotationDeg, BODY_SIZE, isRound(body)), way = push.angleDeg * Math.PI / 180;
      return [{ x: back.x - Math.cos(way) * 18 / scale, y: back.y + Math.sin(way) * 18 / scale, r: 16 / scale }];
    }),
  ];
  const spots: Record<string, Point> = {};
  const poses = scene.bodies.map((body) => ({ body, pose: bodyPose(scene, body) }));
  // A body's extent from its centre along a unit direction: its square's (turned with it), or its circle's.
  const extent = (body: typeof scene.bodies[number], rotationDeg: number, d: Point) => {
    if (isRound(body)) return BODY_SIZE / 2;
    const r = rotationDeg * Math.PI / 180;
    return BODY_SIZE / 2 * (Math.abs(d.x * Math.cos(r) + d.y * Math.sin(r)) + Math.abs(-d.x * Math.sin(r) + d.y * Math.cos(r)));
  };
  for (const { body, pose } of poses) {
    const surface = supportSurface(scene, body), resting = !!surface && !isWall(surface);
    // Out of the surface it rests on (straight up without one), and along it to the right.
    const out = resting ? surfaceNormal(surface) : { x: 0, y: -1 };
    const along = out.y <= 0 ? { x: -out.y, y: out.x } : { x: out.y, y: -out.x };
    // Turned from `out` toward `along` by each of these angles, in this order: the corners above first, then round to
    // the sides and the top. A body on a surface never takes a spot below it, in the ground.
    const ways = SPOT_ANGLES.filter((deg) => !resting || Math.abs(deg) <= 90).map((deg) => {
      const r = deg * Math.PI / 180;
      return { x: out.x * Math.cos(r) + along.x * Math.sin(r), y: out.y * Math.cos(r) + along.y * Math.sin(r) };
    });
    // Every way at the nearest distance first, then each further out, before the least crowded is taken.
    const candidates = [0, 20, 40, 64].flatMap((further) => ways.map((d) => {
      const reach = extent(body, pose.rotationDeg, d) + sweep + room + further / scale;
      return { x: pose.x + d.x * reach, y: pose.y + d.y * reach };
    }));
    // How much nearer a spot is to its own body than to any other: a spot nearer another body reads as that one's.
    const lead = (spot: Point) => Math.min(Infinity, ...poses.filter((other) => other.body.id !== body.id).map((other) => Math.hypot(spot.x - other.pose.x, spot.y - other.pose.y))) - Math.hypot(spot.x - pose.x, spot.y - pose.y);
    const clearance = (spot: Point) => Math.min(
      Infinity,
      ...segments.map((segment) => distanceToSegment(spot, segment)),
      ...discs.map((disc) => Math.hypot(spot.x - disc.x, spot.y - disc.y) - disc.r),
      ...poses.filter((other) => other.body.id !== body.id).map((other) => Math.hypot(spot.x - other.pose.x, spot.y - other.pose.y) - BODY_SIZE / Math.SQRT2),
      ...Object.values(spots).map((other) => Math.hypot(spot.x - other.x, spot.y - other.y) - sweep),
    ) - sweep;
    const scored = candidates.map((spot) => ({ spot, room: clearance(spot), lead: lead(spot) })), clear = scored.filter((item) => item.room >= room);
    // The first clear spot plainly its own body's; else, among the clear ones (a body stacked on another takes the room
    // above it), the one that reads most as its own; else, in a crowded scene, the least crowded.
    spots[body.id] = (clear.find((item) => item.lead >= BODY_SIZE / 4)
      ?? (clear.length ? clear.reduce((best, item) => item.lead > best.lead ? item : best) : scored.reduce((best, item) => item.room > best.room ? item : best))).spot;
  }
  return spots;
}

/** The `a` arrow drawn about its middle (world units): from its tail to its tip along `angleDeg`, 44 screen px long. */
export function accelerationArrow(centre: Point, angleDeg: number, scale: number) {
  const way = angleDeg * Math.PI / 180, half = ACCELERATION_PX / 2 / scale, ux = Math.cos(way), uy = -Math.sin(way);
  return { tail: { x: centre.x - ux * half, y: centre.y - uy * half }, tip: { x: centre.x + ux * half, y: centre.y + uy * half }, ux, uy };
}

/**
 * Where the `a` arrow's symbol sits (world units, the middle of its letter, which is drawn 13 units tall like a force's
 * symbol): 12 units beside the middle of the arrow, on the side away from its body, so it never covers the body or the
 * head, whichever way the arrow turns.
 */
export function accelerationSymbol(centre: Point, angleDeg: number, scale: number, body: Point) {
  const { ux, uy } = accelerationArrow(centre, angleDeg, scale), side = { x: -uy, y: ux };
  const away = side.x * (centre.x - body.x) + side.y * (centre.y - body.y) < 0 ? -1 : 1;
  return { x: centre.x + side.x * away * 12, y: centre.y + side.y * away * 12 };
}

/**
 * The magnitude chip for the `a` arrow (screen px), beyond the arrow on the side away from its body, clamped inside the
 * canvas: past the tip it could land on the body when the arrow points back at it.
 */
export function accelerationChipPlacement(centre: Point, body: Point, size: { width: number; height: number }, width: number) {
  const height = 44, d = unit(centre.x - body.x, centre.y - body.y), reach = SWEEP_PX + 8 + Math.abs(d.x) * width / 2 + Math.abs(d.y) * height / 2;
  return {
    left: Math.max(8, Math.min(size.width - width - 8, centre.x + d.x * reach - width / 2)),
    top: Math.max(8, Math.min(size.height - height - 8, centre.y + d.y * reach - height / 2)),
  };
}
