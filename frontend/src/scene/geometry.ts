import type { Body, Pieces, Pulley, Rope, Scene, Shape, Spring, Surface, Tether } from "./types";
import { CONTACT_TOLERANCE, DOMINO_STEP, FULCRUM, PLANK, STAND_CLEAR, STAND_ROOM, WIDEST_SWING, isCar, isHeavy, isPendulum, isRound, isSeesaw, pieceSize, seesawTilt, swingOf } from "./validate";
export { isCar, isHeavy, isPendulum, isRound, isSeesaw };

const radians = (degrees: number) => degrees * Math.PI / 180;
export const BODY_SIZE = 56;
/** k in I = k·m·r² about the centre of a round body: a solid ball, a solid cylinder and a thin ring. */
export const ROLL_FACTOR = { ball: 2 / 5, cylinder: 1 / 2, ring: 1 } as const;
/** A car's wheels: their centres (world units from the body's centre) and radius; they stand on the bottom of its box. */
export const CAR_WHEELS = { x: 17, y: 19, radius: 9 } as const;
/** A car's chassis (its top and bottom, from the body's centre) and its cabin's outline as x, y pairs, facing right. */
export const CAR_CHASSIS = { top: -6, bottom: 14 } as const;
export const CAR_CABIN = [-16, -6, -10, -22, 12, -22, 20, -6] as const;
/** k as a fraction, as a student writes it. */
export const ROLL_TEXT = { ball: "2/5", cylinder: "1/2", ring: "1" } as const;
/** What a body is called in a sentence: a block, a ball, a cylinder, a ring or a car. */
export const bodyNoun = (body: Body): Shape => body.shape ?? "block";
/** The same, starting a label: `${bodyName(body)} A`. */
export const bodyName = (body: Body) => { const noun = bodyNoun(body); return noun[0].toUpperCase() + noun.slice(1); };
/** World units per metre: spring stretch is read in it, and Analyze moves bodies by it. */
export const PX_PER_METRE = 40;
/** The shortest a spring is drawn or squeezed to, in world units (its two leads and a tight coil). */
export const SPRING_MIN = 24;
/** The shortest a rope to a post is drawn, in world units: its block comes no closer to the post. */
export const TETHER_MIN = 16;
/** A pendulum's length, from its hook to its ball's centre, in world units: 1.2 m to 6 m, as Describe draws them. */
export const PENDULUM_REACH = { min: 48, max: 240 } as const;
export const surfaceEnd = (surface: Surface) => ({
  x: surface.x + surface.length * Math.cos(radians(surface.angleDeg)),
  y: surface.y - surface.length * Math.sin(radians(surface.angleDeg)),
});
export function pointOnSurface(surface: Surface, s: number) {
  return { x: surface.x + surface.length * s * Math.cos(radians(surface.angleDeg)), y: surface.y - surface.length * s * Math.sin(radians(surface.angleDeg)) };
}
/** A surface stood upright: at 90° its blocks rest against its left side, at -90° against its right side. */
export const isWall = (surface: Surface) => Math.abs(surface.angleDeg) === 90;
export function slopeUnit(surface: Surface) { return { x: Math.cos(radians(surface.angleDeg)), y: -Math.sin(radians(surface.angleDeg)) }; }
export function surfaceNormal(surface: Surface) { const slope = slopeUnit(surface); return { x: slope.y, y: -slope.x }; }
/** In the air: on no surface and on no block (hanging from a rope or a hook spring, or falling free). */
export const inAir = (body: Body) => body.surfaceId === null && !body.onBodyId;
/** The block a stacked block sits on, when it really is on one. */
export function baseOf(scene: Scene, body: Body) {
  const base = body.onBodyId ? scene.bodies.find(({ id }) => id === body.onBodyId) : undefined;
  return base && base.id !== body.id && !base.onBodyId && scene.surfaces.some(({ id }) => id === base.surfaceId) ? base : undefined;
}
/** The blocks this one presses on: the block under it, a block on it, and blocks touching it on its surface. */
export function blocksTouching(scene: Scene, body: Body) {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  return scene.bodies.filter((other) => other.id !== body.id && (baseOf(scene, body)?.id === other.id || baseOf(scene, other)?.id === body.id
    || (!!surface && other.surfaceId === surface.id && Math.abs(other.s - body.s) * surface.length - BODY_SIZE <= CONTACT_TOLERANCE)));
}
/** The surface a block moves along: its own, or the one under the block it sits on. */
export function supportSurface(scene: Scene, body: Body) {
  const holder = baseOf(scene, body) ?? body;
  return scene.surfaces.find(({ id }) => id === holder.surfaceId);
}
export function bodyPose(scene: Scene, body: Body): { x: number; y: number; rotationDeg: number } {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface) {
    const base = baseOf(scene, body);
    if (base) {
      // Centred on its base's top face, plus `s` world units along it (Analyze slides a block that slips).
      const support = scene.surfaces.find(({ id }) => id === base.surfaceId)!, pose = bodyPose(scene, base), normal = surfaceNormal(support), unit = slopeUnit(support);
      return { x: pose.x + normal.x * BODY_SIZE + unit.x * body.s, y: pose.y + normal.y * BODY_SIZE + unit.y * body.s, rotationDeg: pose.rotationDeg };
    }
    // Moved by Analyze's physics engine: where it is and how it has turned.
    if (body.tiltDeg !== undefined) return { x: body.x, y: body.y, rotationDeg: body.tiltDeg };
    const rope = scene.ropes.find((item) => item.pulleyId !== null && (item.fromBodyId === body.id || item.toBodyId === body.id));
    const pulley = rope && scene.pulleys.find((item) => item.id === rope.pulleyId);
    if (!pulley) {
      // A pendulum's bob hangs along its rope: turned so its top faces the hook.
      const swing = scene.tethers.find((tether) => tether.bodyId === body.id && isPendulum(tether));
      const angle = swing && swingOf(scene, swing);
      return { x: body.x, y: body.y, rotationDeg: angle ? -angle : 0 };
    }
    const radius = pulleyRadius(scene, pulley);
    const otherId = rope.fromBodyId === body.id ? rope.toBodyId : rope.fromBodyId;
    const other = scene.bodies.find((item) => item.id === otherId);
    const direction = other && inAir(other)
      ? (body.x <= other.x ? -1 : 1)
      : body.x < pulley.x ? -1 : 1;
    return { x: pulley.x + direction * radius, y: body.y, rotationDeg: 0 };
  }
  const point = pointOnSurface(surface, body.s), normal = surfaceNormal(surface);
  // A block against a wall is drawn upright, so its mass reads level (a square turned a quarter turn is the same square).
  return { x: point.x + normal.x * BODY_SIZE / 2, y: point.y + normal.y * BODY_SIZE / 2, rotationDeg: isWall(surface) ? 0 : -surface.angleDeg };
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
/** The lowest y a hanging block may rise to: clear of its pulley, or with its hook spring or hook rope at its shortest. */
export function hangingTop(scene: Scene, body: Body) {
  const rope = scene.ropes.find((item) => item.pulleyId !== null && (item.fromBodyId === body.id || item.toBodyId === body.id));
  const pulley = rope && scene.pulleys.find((item) => item.id === rope.pulleyId);
  const hook = scene.springs.find((spring) => spring.bodyId === body.id && spring.end === "hook");
  const tied = scene.tethers.find((tether) => tether.bodyId === body.id && tether.end === "hook");
  return Math.max(-Infinity, ...(pulley ? [pulley.y + pulleyRadius(scene, pulley) + 8 + BODY_SIZE / 2] : []), ...(hook?.hookY != null ? [hook.hookY + SPRING_MIN + BODY_SIZE / 2] : []),
    ...(tied?.hookY != null ? [tied.hookY + TETHER_MIN + BODY_SIZE / 2] : []));
}
export function constrainBodyDrag(scene: Scene, body: Body, point: { x: number; y: number }) {
  // A pendulum's ball keeps to its swing: at most WIDEST_SWING out from straight down, its rope within PENDULUM_REACH.
  const swing = scene.tethers.find((tether) => tether.bodyId === body.id && isPendulum(tether));
  if (swing) {
    const dx = point.x - swing.hookX!, dy = point.y - swing.hookY!, reach = Math.min(PENDULUM_REACH.max, Math.max(PENDULUM_REACH.min, Math.hypot(dx, dy)));
    const angle = radians(Math.max(-WIDEST_SWING, Math.min(WIDEST_SWING, Math.atan2(dx, dy) * 180 / Math.PI)));
    return { x: swing.hookX! + reach * Math.sin(angle), y: swing.hookY! + reach * Math.cos(angle), rotationDeg: 0 };
  }
  const surface = scene.surfaces.find((surface) => surface.id === body.surfaceId);
  if (surface) {
    const snap = nearestSurface({ ...scene, surfaces: [surface] }, point)!;
    return bodyPose(scene, { ...body, s: postClamp(scene, body, snap.s) });
  }
  if (body.onBodyId) return { ...point, rotationDeg: 0 };
  const tied = scene.ropes.some((rope) => rope.pulleyId !== null && (rope.fromBodyId === body.id || rope.toBodyId === body.id));
  const y = Math.max(hangingTop(scene, body), point.y);
  return tied ? bodyPose(scene, { ...body, y }) : { x: point.x, y, rotationDeg: 0 };
}
/**
 * Where a surface dragged to start at `point` settles: brought within `reach` of another surface's end, its start joins
 * it; else its end joins another surface's start the same way, so a ramp runs into a floor (Analyze rounds the valley
 * between them). A seesaw and a wall join nothing.
 */
export function joinSurface(scene: Scene, surface: Surface, point: { x: number; y: number }, reach: number) {
  if (isSeesaw(surface) || isWall(surface)) return point;
  const others = scene.surfaces.filter((other) => other.id !== surface.id && !isSeesaw(other) && !isWall(other));
  const offset = { x: surfaceEnd(surface).x - surface.x, y: surfaceEnd(surface).y - surface.y };
  const joins = [
    ...others.map((other) => { const end = surfaceEnd(other); return { at: end, distance: Math.hypot(point.x - end.x, point.y - end.y) }; }),
    ...others.map((other) => ({ at: { x: other.x - offset.x, y: other.y - offset.y }, distance: Math.hypot(point.x + offset.x - other.x, point.y + offset.y - other.y) })),
  ].filter(({ distance }) => distance <= reach).sort((a, b) => a.distance - b.distance);
  return joins[0]?.at ?? point;
}
/** Where a dropped block lands on another block: the nearest free top face within reach of `point`, or null. */
export function stackTarget(scene: Scene, point: { x: number; y: number }, movingId?: string) {
  let best: { baseId: string; distance: number } | null = null;
  // Only blocks stack: a ball, cylinder or ring neither sits on a block nor carries one.
  const moving = scene.bodies.find(({ id }) => id === movingId);
  if (moving && isRound(moving)) return null;
  for (const base of scene.bodies) {
    if (base.id === movingId || !base.surfaceId || isRound(base) || scene.bodies.some((other) => other.onBodyId === base.id && other.id !== movingId)) continue;
    const surface = scene.surfaces.find(({ id }) => id === base.surfaceId);
    if (!surface) continue;
    const pose = bodyPose(scene, base), normal = surfaceNormal(surface), top = { x: pose.x + normal.x * BODY_SIZE, y: pose.y + normal.y * BODY_SIZE };
    const distance = Math.hypot(point.x - top.x, point.y - top.y);
    if (distance <= 36 && (!best || distance < best.distance)) best = { baseId: base.id, distance };
  }
  return best;
}
/**
 * Where a block at `s` on a surface settles beside the other blocks there: within a hand's breadth (16 units) of
 * touching one, it is moved to touch it exactly, on the side it came from; otherwise it stays.
 */
export function touchSnap(scene: Scene, surfaceId: string, s: number, movingId?: string) {
  const surface = scene.surfaces.find(({ id }) => id === surfaceId);
  if (!surface) return s;
  for (const other of scene.bodies) {
    if (other.id === movingId || other.surfaceId !== surfaceId) continue;
    const gap = (s - other.s) * surface.length;
    if (Math.abs(gap) < BODY_SIZE + 16) {
      const side = gap === 0 ? 1 : Math.sign(gap), snapped = other.s + side * BODY_SIZE / surface.length;
      if (snapped >= 0 && snapped <= 1) return snapped;
      return other.s - side * BODY_SIZE / surface.length;
    }
  }
  return s;
}
/**
 * A spring's layout on its block's surface: the post on the surface line at `end`, `along` pointing from the post
 * toward the block, the spring axis at the block's centre height, its length to the block's near face (world units),
 * the natural-length tick on the surface line, and the signed stretch `x` in metres (positive stretched).
 */
export function springGeometry(scene: Scene, spring: Spring) {
  const body = scene.bodies.find(({ id }) => id === spring.bodyId);
  if (spring.end === "hook") {
    // A ceiling hook straight above the block: the coil hangs down from it to the block's top face.
    if (!body || spring.hookY == null) return null;
    const pose = bodyPose(scene, body), base = { x: pose.x, y: spring.hookY }, along = { x: 0, y: 1 }, normal = { x: -1, y: 0 };
    const length = pose.y - BODY_SIZE / 2 - spring.hookY, rest = spring.rest * PX_PER_METRE;
    return {
      body, surface: undefined, along, normal, base, post: base, length, sign: -1 as const, hook: true,
      face: { x: base.x, y: base.y + length }, tick: { x: base.x, y: base.y + rest }, x: length / PX_PER_METRE - spring.rest,
    };
  }
  const surface = body && scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!body || !surface) return null;
  const slope = slopeUnit(surface), sign = spring.end === 0 ? 1 : -1, along = { x: slope.x * sign, y: slope.y * sign };
  const normal = surfaceNormal(surface), base = pointOnSurface(surface, spring.end), lift = BODY_SIZE / 2;
  const length = Math.abs(body.s - spring.end) * surface.length - BODY_SIZE / 2, rest = spring.rest * PX_PER_METRE;
  const post = { x: base.x + normal.x * lift, y: base.y + normal.y * lift };
  return {
    body, surface, along, normal, base, post, length, sign, hook: false,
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

/** `s` kept where the block's spring (if any) is at least SPRING_MIN long, and its rope to a post TETHER_MIN. */
export function postClamp(scene: Scene, body: Body, s: number) {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface) return s;
  for (const [held, shortest] of [[scene.springs.find(({ bodyId }) => bodyId === body.id), SPRING_MIN], [scene.tethers.find(({ bodyId }) => bodyId === body.id), TETHER_MIN]] as const) {
    if (!held || held.end === "hook") continue;
    const reach = (BODY_SIZE / 2 + shortest) / surface.length;
    s = held.end === 0 ? Math.max(s, Math.min(1, reach)) : Math.min(s, Math.max(0, 1 - reach));
  }
  return s;
}

/**
 * A rope to a post's layout, as a spring's: the post on the surface line at `end`, `along` pointing from the post toward
 * the block, the rope at the block's centre height from the post to the block's near face, and `length` its span in
 * world units; or (`end` "hook") a ceiling hook at `hookY` straight above a hanging block, the rope running down to its
 * top face.
 */
export function tetherGeometry(scene: Scene, tether: Tether) {
  const body = scene.bodies.find(({ id }) => id === tether.bodyId);
  if (!body) return null;
  if (isPendulum(tether)) {
    // A pendulum: from the hook beside the block to the middle of its face toward the hook.
    const pose = bodyPose(scene, body), base = { x: tether.hookX!, y: tether.hookY! }, reach = Math.hypot(pose.x - base.x, pose.y - base.y) || 1;
    const along = { x: (pose.x - base.x) / reach, y: (pose.y - base.y) / reach }, length = Math.max(0, reach - BODY_SIZE / 2);
    return { body, surface: undefined, along, normal: { x: -along.y, y: along.x }, base, post: base, length, hook: true, face: { x: base.x + along.x * length, y: base.y + along.y * length } };
  }
  if (tether.end === "hook") {
    if (tether.hookY == null) return null;
    const pose = bodyPose(scene, body), base = { x: pose.x, y: tether.hookY }, length = pose.y - BODY_SIZE / 2 - tether.hookY;
    return { body, surface: undefined, along: { x: 0, y: 1 }, normal: { x: -1, y: 0 }, base, post: base, length, hook: true, face: { x: base.x, y: base.y + length } };
  }
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface) return null;
  const slope = slopeUnit(surface), sign = tether.end === 0 ? 1 : -1, along = { x: slope.x * sign, y: slope.y * sign };
  const normal = surfaceNormal(surface), base = pointOnSurface(surface, tether.end), lift = BODY_SIZE / 2;
  const length = Math.abs(body.s - tether.end) * surface.length - BODY_SIZE / 2, post = { x: base.x + normal.x * lift, y: base.y + normal.y * lift };
  return { body, surface, along, normal, base, post, length, hook: false, face: { x: post.x + along.x * length, y: post.y + along.y * length } };
}

/**
 * The rope to a post as drawn, from the post to the block's face: straight while taut. In Analyze, once its block has
 * come closer than the rope's length `ropeLength` when let go, it sags by a parabola's h = sqrt(3·d·(L − d)/8): toward
 * the surface (as far as the surface), or under a hook out to the side.
 */
export function tetherPoints(layout: NonNullable<ReturnType<typeof tetherGeometry>>, ropeLength?: number) {
  const { post, face, length } = layout, extra = ropeLength === undefined ? 0 : ropeLength - length;
  if (extra <= .5 || length <= 0) return [post.x, post.y, face.x, face.y];
  const sag = Math.min(layout.hook ? 40 : BODY_SIZE / 2 - 2, Math.sqrt(3 * length * extra / 8));
  const down = layout.hook ? layout.normal : { x: -layout.normal.x, y: -layout.normal.y };
  return Array.from({ length: 13 }, (_, index) => {
    const u = index / 12, bend = 4 * u * (1 - u) * sag;
    return [post.x + (face.x - post.x) * u + down.x * bend, post.y + (face.y - post.y) * u + down.y * bend];
  }).flat();
}

/**
 * The fixed post a spring or a rope is tied to, as drawn: a line standing on the surface at its end, one block high,
 * hatched on the side away from the block; or a hook's ceiling, a bar one block wide centred over the block, hatched
 * above. `hatch` is a flat list of short strokes.
 */
export function postMark(layout: { base: { x: number; y: number }; normal: { x: number; y: number }; along: { x: number; y: number }; hook: boolean }) {
  const start = layout.hook ? { x: layout.base.x - BODY_SIZE / 2, y: layout.base.y } : layout.base;
  const end = layout.hook ? { x: layout.base.x + BODY_SIZE / 2, y: layout.base.y } : { x: layout.base.x + layout.normal.x * BODY_SIZE, y: layout.base.y + layout.normal.y * BODY_SIZE };
  // A hook's ceiling is hatched straight up, whichever way its rope leans.
  const wall = { x: (end.x - start.x) / BODY_SIZE, y: (end.y - start.y) / BODY_SIZE }, away = layout.hook ? { x: 0, y: 1 } : layout.along, hatch: number[] = [];
  for (let distance = 5; distance < BODY_SIZE; distance += 10) {
    const x = start.x + wall.x * distance, y = start.y + wall.y * distance;
    hatch.push(x, y, x - away.x * 5 + wall.x * 5, y - away.y * 5 + wall.y * 5);
  }
  return { start, end, hatch };
}

/**
 * The stand a pendulum's hook hangs from (`Tether.stand`): a post standing to the left of the hook, clear of the widest
 * the block swings, on a foot below the block's lowest point, and an arm from the top of the post out to the hook. Null
 * for a rope that does not hang from a stand.
 */
export function standOf(scene: Scene, tether: Tether) {
  const body = scene.bodies.find(({ id }) => id === tether.bodyId);
  if (!tether.stand || tether.end !== "hook" || tether.hookY == null || !body) return null;
  // Placed from where the bob is let go; Analyze's moving copy keeps it there while the bob swings.
  const hookX = tether.hookX ?? body.x, dx = body.x - hookX, dy = body.y - tether.hookY, reach = Math.hypot(dx, dy);
  const postX = tether.standAt?.postX ?? hookX - (Math.abs(dx) + BODY_SIZE / 2 + STAND_ROOM), footY = tether.standAt?.footY ?? tether.hookY + reach + BODY_SIZE / 2 + STAND_CLEAR;
  return { postX, footY, armY: tether.hookY, hookX, foot: { from: postX - 28, to: postX + 28 } };
}

/**
 * A seesaw's fixed parts: the pivot on its plank's top line `pivot`, the fulcrum's apex under the plank there and the
 * ground it stands on, FULCRUM below the plank, as wide as the plank can swing. Null for a fixed surface.
 */
export function fulcrumOf(surface: Surface) {
  if (!isSeesaw(surface)) return null;
  const pivot = pointOnSurface(surface, surface.pivot!), groundY = pivot.y + FULCRUM, half = 20;
  return { pivot, apex: { x: pivot.x, y: pivot.y + PLANK }, groundY, half, ground: { from: pivot.x - surface.pivot! * surface.length - 12, to: pivot.x + (1 - surface.pivot!) * surface.length + 12 } };
}

/**
 * A seesaw turned to `angleDeg` about its pivot, which stays where it stands (and its fulcrum with it): its plank's new
 * start and angle, the angle kept within what its ground allows (see `seesawTilt`).
 */
export function tiltSeesaw(surface: Surface, angleDeg: number): Pick<Surface, "x" | "y" | "angleDeg"> {
  const range = seesawTilt(surface), angle = Math.min(range.max, Math.max(range.min, angleDeg)) + 0;
  const pivot = pointOnSurface(surface, surface.pivot!), arm = surface.pivot! * surface.length;
  return { x: pivot.x - arm * Math.cos(radians(angle)), y: pivot.y + arm * Math.sin(radians(angle)), angleDeg: angle };
}

/**
 * How deep the block of ground under a landing across a gap (`Surface.gapFrom`) reaches below its start: down to the
 * lowest fixed surface, the ground the gap opens onto. 0 for any other surface.
 */
export function cliffDepth(scene: Scene, surface: Surface) {
  if (!surface.gapFrom) return 0;
  const ground = Math.max(-Infinity, ...scene.surfaces.filter((item) => !item.gapFrom && !isSeesaw(item) && !isWall(item)).flatMap((item) => [item.y, surfaceEnd(item).y]));
  return Number.isFinite(ground) ? Math.max(0, ground - surface.y) : 0;
}

/**
 * Each domino or brick as drawn: its centre and its turn (degrees clockwise on screen), standing on its surface (dominoes
 * DOMINO_STEP apart along it, bricks in courses), or where Analyze's physics engine has moved it.
 */
export function piecePoses(scene: Scene, pieces: Pieces) {
  if (pieces.poses) return pieces.poses;
  const surface = scene.surfaces.find(({ id }) => id === pieces.surfaceId);
  if (!surface) return [];
  const { width, height } = pieceSize(pieces), normal = surfaceNormal(surface), centre = pieces.s * surface.length;
  const rows = pieces.kind === "dominoes" ? 1 : pieces.rows ?? 1, step = pieces.kind === "dominoes" ? DOMINO_STEP : width;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: pieces.count }, (_, index) => {
    const along = centre + (index - (pieces.count - 1) / 2) * step, up = (row + .5) * height, point = pointOnSurface(surface, along / surface.length);
    return { x: point.x + normal.x * up, y: point.y + normal.y * up, rotationDeg: -surface.angleDeg };
  })).flat();
}

/** The corners of one domino or brick (`size` its width and height) at `pose`. */
export function pieceCorners(pose: { x: number; y: number; rotationDeg: number }, size: { width: number; height: number }) {
  const angle = radians(pose.rotationDeg), cos = Math.cos(angle), sin = Math.sin(angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: pose.x + sx * size.width / 2 * cos - sy * size.height / 2 * sin, y: pose.y + sx * size.width / 2 * sin + sy * size.height / 2 * cos }));
}

/** Textbook reading of a signed value: two decimals, and never `-0.00`. */
export function signed(value: number, digits = 2) {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}

export function pulleyRadius(scene: Scene, pulley: Pulley) {
  const rope = scene.ropes.find((item) => item.pulleyId === pulley.id);
  const bothHang = !!rope && [rope.fromBodyId, rope.toBodyId].every((id) => { const body = scene.bodies.find((item) => item.id === id); return !!body && inAir(body); });
  // A wheel at the end of a wall is as big, so that the block hanging from it clears the wall.
  const onWall = scene.surfaces.some((surface) => isWall(surface) && [{ x: surface.x, y: surface.y }, surfaceEnd(surface)].some((end) => Math.hypot(end.x - pulley.x, end.y - pulley.y) <= 2));
  return bothHang || onWall ? 32 : 20;
}
export function ropePath(scene: Scene, rope: Rope): number[] {
  const pulley = scene.pulleys.find(({ id }) => id === rope.pulleyId);
  const from = scene.bodies.find(({ id }) => id === rope.fromBodyId), to = scene.bodies.find(({ id }) => id === rope.toBodyId);
  if (!from || !to) return [];
  if (!pulley) {
    // Tied straight between two blocks on one surface: from the face of one to the facing face of the other.
    const surface = scene.surfaces.find(({ id }) => id === from.surfaceId);
    if (!surface) return [];
    const unit = slopeUnit(surface), side = to.s >= from.s ? 1 : -1, a = bodyPose(scene, from), b = bodyPose(scene, to), half = BODY_SIZE / 2;
    return [a.x + unit.x * half * side, a.y + unit.y * half * side, b.x - unit.x * half * side, b.y - unit.y * half * side];
  }
  const radius = pulleyRadius(scene, pulley);
  const hanging = (body: Body) => inAir(body);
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
    return [from, to].flatMap((body) => { const pose = bodyPose(scene, body), face = forceEdgePoint(pose, Math.atan2(pose.y - pulley.y, pulley.x - pose.x) * 180 / Math.PI, pose.rotationDeg, BODY_SIZE, isRound(body)); return [face.x, face.y, pulley.x, pulley.y]; });
  }
  const onSurface = hanging(from) ? to : from, drop = hanging(from) ? from : to;
  const pose = bodyPose(scene, onSurface), surface = scene.surfaces.find(({ id }) => id === onSurface.surfaceId);
  const unit = surface ? slopeUnit(surface) : { x: 1, y: 0 };
  const dropPose = bodyPose(scene, drop);
  // The pulley on the block's right (side 1) or left (-1): the rope leaves that face and runs over the top.
  const side = pulley.x >= pose.x ? 1 : -1, toward = unit.x * side >= 0 ? 1 : -1;
  const arc = Array.from({ length: 9 }, (_, index) => {
    const angle = side > 0 ? Math.PI + Math.PI * index / 8 : 2 * Math.PI - Math.PI * index / 8;
    return [pulley.x + Math.cos(angle) * radius, pulley.y + Math.sin(angle) * radius];
  }).flat();
  return [pose.x + unit.x * toward * BODY_SIZE / 2, pose.y + unit.y * toward * BODY_SIZE / 2, pulley.x - side * radius, pulley.y, ...arc, pulley.x + side * radius, pulley.y, dropPose.x, pulley.y, dropPose.x, dropPose.y - BODY_SIZE / 2];
}

/** Drawing geometry only; ropePath remains the shared layout/physics contract. */
export function ropeDrawingPath(scene: Scene, rope: Rope) {
  const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId);
  const bodies = [rope.fromBodyId, rope.toBodyId].map((id) => scene.bodies.find((body) => body.id === id));
  if (!pulley || !bodies[0] || !bodies[1] || bodies.some((body) => body!.onBodyId)) return null;
  const radius = pulleyRadius(scene, pulley);
  const ends = bodies.map((body) => {
    const pose = bodyPose(scene, body!);
    if (inAir(body!)) {
      const angle = pose.x < pulley.x ? Math.PI : 0;
      return { point: { x: pose.x, y: pose.y - BODY_SIZE / 2 }, angle };
    }
    const dx = pose.x - pulley.x, dy = pose.y - pulley.y, distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx), offset = Math.acos(Math.min(1, radius / distance));
    const candidates = [angle - offset, angle + offset];
    const tangentAngle = candidates.sort((a, b) => Math.sin(a) - Math.sin(b))[0];
    const tangent = { x: pulley.x + Math.cos(tangentAngle) * radius, y: pulley.y + Math.sin(tangentAngle) * radius };
    return { point: forceEdgePoint(pose, Math.atan2(pose.y - tangent.y, tangent.x - pose.x) * 180 / Math.PI, pose.rotationDeg, BODY_SIZE, isRound(body!)), angle: tangentAngle };
  });
  const [from, to] = ends;
  const entry = { x: pulley.x + Math.cos(from.angle) * radius, y: pulley.y + Math.sin(from.angle) * radius };
  const exit = { x: pulley.x + Math.cos(to.angle) * radius, y: pulley.y + Math.sin(to.angle) * radius };
  return { start: from.point, end: to.point, entry, exit, center: pulley, radius, startAngle: from.angle, endAngle: to.angle, anticlockwise: entry.x > exit.x };
}

/** Where a line from a body's centre at `angleDeg` leaves it: the edge of its square, or of its circle when `round`. */
export function forceEdgePoint(center: { x: number; y: number }, angleDeg: number, rotationDeg = 0, size = BODY_SIZE, round = false) {
  const angle = -radians(angleDeg), dx = Math.cos(angle), dy = Math.sin(angle);
  if (round) return { x: center.x + dx * size / 2, y: center.y + dy * size / 2 };
  const rotation = radians(rotationDeg), localX = dx * Math.cos(rotation) + dy * Math.sin(rotation), localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
  const scale = (size / 2) / Math.max(Math.abs(localX), Math.abs(localY));
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

/** Whether `point` lies on or inside a block other than `body` (within `tolerance` world units of its box). */
function underAnotherBlock(scene: Scene, body: Body, point: { x: number; y: number }, tolerance = 1) {
  return scene.bodies.some((other) => {
    if (other.id === body.id) return false;
    const pose = bodyPose(scene, other), angle = radians(pose.rotationDeg), dx = point.x - pose.x, dy = point.y - pose.y;
    if (isRound(other)) return Math.hypot(dx, dy) <= BODY_SIZE / 2 + tolerance;
    const localX = dx * Math.cos(angle) + dy * Math.sin(angle), localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    return Math.abs(localX) <= BODY_SIZE / 2 + tolerance && Math.abs(localY) <= BODY_SIZE / 2 + tolerance;
  });
}

/** Whether a force on a block against a wall points into the wall, so its arrow would cross it. */
function intoWall(scene: Scene, body: Body, direction: { x: number; y: number }) {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface || !isWall(surface)) return false;
  const normal = surfaceNormal(surface);
  return direction.x * normal.x + direction.y * normal.y < -1e-9;
}

/**
 * Where a force arrow `length` long sits on a block: its tail on the face it points out of, or, when a touching or
 * stacked block covers that face or it points into the wall the block rests against, its head on the opposite face,
 * so the force is drawn as a push and keeps off the other block or the wall. `pushed` says which.
 */
export function forceAnchor(scene: Scene, body: Body, angleDeg: number, length: number) {
  const pose = bodyPose(scene, body), angle = -radians(angleDeg), direction = { x: Math.cos(angle), y: Math.sin(angle) };
  const round = isRound(body), tail = forceEdgePoint(pose, angleDeg, pose.rotationDeg, BODY_SIZE, round), head = forceEdgePoint(pose, angleDeg + 180, pose.rotationDeg, BODY_SIZE, round);
  if ((underAnotherBlock(scene, body, tail) || intoWall(scene, body, direction)) && !underAnotherBlock(scene, body, head)) {
    return { start: { x: head.x - direction.x * length, y: head.y - direction.y * length }, end: head, direction, pushed: true };
  }
  return { start: tail, end: { x: tail.x + direction.x * length, y: tail.y + direction.y * length }, direction, pushed: false };
}

export function sceneBounds(scene: Scene) {
  const points: { x: number; y: number }[] = [];
  const add = (x: number, y: number) => points.push({ x, y });
  for (const surface of scene.surfaces) {
    const end = surfaceEnd(surface);
    add(surface.x, surface.y); add(end.x, end.y);
    if (surface.angleDeg > 0) add(end.x, surface.y);
    if (surface.angleDeg < 0) add(surface.x, end.y);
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
  for (const tether of scene.tethers) {
    const layout = tetherGeometry(scene, tether); if (!layout) continue;
    const stand = standOf(scene, tether);
    if (stand) { add(stand.foot.from, stand.footY + 10); add(stand.foot.to, stand.armY - 6); add(stand.hookX + 6, stand.armY - 6); continue; }
    const mark = postMark(layout);
    add(mark.start.x, mark.start.y); add(mark.end.x, mark.end.y);
    // The hook's hatching stands above its bar.
    if (layout.hook) add(layout.base.x, layout.base.y - 6);
  }
  for (const surface of scene.surfaces) {
    const fulcrum = fulcrumOf(surface), cliff = cliffDepth(scene, surface);
    if (fulcrum) { add(fulcrum.ground.from, fulcrum.groundY + 10); add(fulcrum.ground.to, fulcrum.groundY + 10); }
    if (cliff) add(surface.x, surface.y + cliff);
  }
  for (const pieces of scene.pieces ?? []) for (const pose of piecePoses(scene, pieces)) for (const corner of pieceCorners(pose, pieceSize(pieces))) add(corner.x, corner.y);
  for (const force of scene.appliedForces) {
    const body = scene.bodies.find((item) => item.id === force.bodyId); if (!body) continue;
    const { start, end } = forceAnchor(scene, body, force.angleDeg, Math.max(30, Math.min(180, force.magnitude * 6)));
    add(start.x, start.y); add(end.x, end.y);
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
  if (surface) { const end = surfaceEnd(surface); return { minX: Math.min(surface.x, end.x), maxX: Math.max(surface.x, end.x), minY: Math.min(surface.y, end.y), maxY: Math.max(surface.y, end.y) + 12 }; }
  const pulley = scene.pulleys.find((pulley) => pulley.id === id);
  if (pulley) { const radius = pulleyRadius(scene, pulley); return { minX: pulley.x - radius, maxX: pulley.x + radius, minY: pulley.y - radius - 16, maxY: pulley.y + radius }; }
  const rope = scene.ropes.find((rope) => rope.id === id);
  let points = rope ? ropePath(scene, rope) : [];
  const spring = scene.springs.find((spring) => spring.id === id), springLayout = spring && springGeometry(scene, spring);
  // A spring reaches up to its x dimension and value, so what is placed beside it (its k chip) clears them.
  if (springLayout) { const value = springDimension(springLayout).value, top = { x: value.x + springLayout.normal.x * 12, y: value.y + springLayout.normal.y * 12 }; points = [springLayout.base.x, springLayout.base.y, springLayout.base.x + springLayout.normal.x * BODY_SIZE, springLayout.base.y + springLayout.normal.y * BODY_SIZE, springLayout.face.x, springLayout.face.y, springLayout.tick.x, springLayout.tick.y, top.x, top.y]; }
  // A rope to a post: its post (or hook bar) and the rope down to the block's face.
  const tether = scene.tethers.find((tether) => tether.id === id), tetherLayout = tether && tetherGeometry(scene, tether);
  if (tetherLayout) { const mark = postMark(tetherLayout); points = [mark.start.x, mark.start.y, mark.end.x, mark.end.y, tetherLayout.face.x, tetherLayout.face.y]; }
  // A pendulum: its stand and its ball too, so what is placed beside it clears them.
  const stand = tether && standOf(scene, tether), bob = tether && isPendulum(tether) ? scene.bodies.find(({ id: bodyId }) => bodyId === tether.bodyId) : undefined;
  if (stand) points.push(stand.foot.from, stand.footY, stand.foot.to, stand.footY, stand.postX, stand.armY);
  if (bob) { const box = elementBounds(scene, bob.id); if (box) points.push(box.minX, box.minY, box.maxX, box.maxY); }
  // A row of dominoes or a wall of bricks: every piece's corners.
  const pieces = scene.pieces?.find((item) => item.id === id);
  if (pieces) points = piecePoses(scene, pieces).flatMap((pose) => pieceCorners(pose, pieceSize(pieces)).flatMap(({ x, y }) => [x, y]));
  const force = scene.appliedForces.find((force) => force.id === id), forceBody = force && scene.bodies.find((body) => body.id === force.bodyId);
  if (force && forceBody) {
    const pose = bodyPose(scene, forceBody), { start, end } = forceAnchor(scene, forceBody, force.angleDeg, Math.max(30, Math.min(180, force.magnitude * 6)));
    points = [pose.x, pose.y, start.x, start.y, end.x, end.y];
  }
  if (!points.length) return null;
  const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
