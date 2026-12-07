import { BODY_SIZE, PX_PER_METRE, SPRING_MIN, inAir, isCar, isRound, isSeesaw, isWall, nearestSurface, slopeUnit, snapTarget, stackTarget, surfaceEnd, touchSnap } from "../scene/geometry";
import type { Body, Label, Pieces, Scene, Spring, Surface, Tether, ValidationIssue } from "../scene/types";
import type { Tool } from "../scene/store";
import { DOMINO, DOMINO_STEP, BRICK, MAX_BODIES, MAX_PIECES, MAX_PULLEYS, MAX_ROPES, PIECE_LIMITS, PIECE_SLOPE, issue, piecesSpan } from "../scene/validate";
import { buildRope, nextRopePicks, type RopePick } from "./ropeBuilder";
import { canTether } from "./tether";
import { newId } from "../scene/id";

/** Every block can take one push; on a block in the air it points straight up or down. */
export const canPush = (scene: Scene, body: Body) => !scene.appliedForces.some((force) => force.bodyId === body.id);
const roped = (scene: Scene, body: Body) => scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id);
/**
 * The scene's one spring: from a post along a block's or a car's surface, or from a hook above a block in the air with
 * no rope. Never on a ball, a cylinder or a ring, and a car never hangs from one.
 */
export const canSpring = (scene: Scene, body: Body) => scene.springs.length === 0 && !isRound(body) && (body.surfaceId !== null || (inAir(body) && !isCar(body) && !roped(scene, body)));
/**
 * Whether a body may become a ball, a cylinder or a ring: one never sits on a block, carries one or holds a spring. A car
 * stays a car (the rail places it).
 */
export const shapeable = (scene: Scene, body: Body) => !isCar(body) && !body.onBodyId && !scene.bodies.some((other) => other.onBodyId === body.id) && !scene.springs.some((spring) => spring.bodyId === body.id);
/**
 * Whether a body may start moving: no rope or rope to a post holds it, it hangs from no spring, and it sits on nothing
 * and carries nothing. A spring to a post along its surface may hold it (a car pulling the spring).
 */
export const canMove = (scene: Scene, body: Body) => !body.onBodyId && !scene.bodies.some((other) => other.onBodyId === body.id)
  && !scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id) && !scene.tethers.some((item) => item.bodyId === body.id)
  && !scene.springs.some((spring) => spring.bodyId === body.id && spring.end === "hook");
/** A starting speed `speed` (m/s) along a surface, toward its end when positive, as a body's velocity (x right, y up). */
export function alongSurface(surface: Surface, speed: number) {
  const unit = slopeUnit(surface);
  return { vx: speed * unit.x, vy: -speed * unit.y };
}
/** How fast a body on a surface starts along it (m/s), toward the surface's end when positive. */
export const speedAlong = (surface: Surface, body: Body) => { const unit = slopeUnit(surface); return (body.vx ?? 0) * unit.x - (body.vy ?? 0) * unit.y; };
/** Whether dominoes or bricks may stand on a surface: not a wall or a seesaw, and no steeper than PIECE_SLOPE. */
export const holdsPieces = (surface: Surface) => !isWall(surface) && !isSeesaw(surface) && Math.abs(surface.angleDeg) <= PIECE_SLOPE;
/** The most dominoes in a row, or bricks along a wall, that a surface `length` long holds. */
export function mostPieces(kind: Pieces["kind"], length: number) {
  const fits = kind === "dominoes" ? Math.floor((length - DOMINO.width) / DOMINO_STEP) + 1 : Math.floor(length / BRICK.width);
  return Math.max(1, Math.min(PIECE_LIMITS[kind].count, fits));
}
/**
 * Where a row of dominoes or a wall of bricks stands nearest `s` along its surface: wholly on it, a hand's breadth clear
 * of the blocks and the other rows there. `s`, kept on the surface, when there is no such place (it is then shown in
 * Signal until it is moved).
 */
export function piecesSpot(scene: Scene, pieces: Pieces, s: number) {
  const surface = scene.surfaces.find(({ id }) => id === pieces.surfaceId);
  if (!surface) return s;
  const half = piecesSpan(pieces).length / 2, low = Math.min(half, surface.length / 2), high = Math.max(surface.length - half, surface.length / 2);
  const wanted = Math.min(high, Math.max(low, s * surface.length)), room = 4;
  const taken = [
    ...scene.bodies.filter((body) => body.surfaceId === surface.id).map((body) => [body.s * surface.length - BODY_SIZE / 2, body.s * surface.length + BODY_SIZE / 2]),
    ...(scene.pieces ?? []).filter((item) => item.surfaceId === surface.id && item.id !== pieces.id).map((item) => { const centre = item.s * surface.length, span = piecesSpan(item).length / 2; return [centre - span, centre + span]; }),
  ].map(([start, end]) => [start - half - room, end + half + room]);
  const free = (centre: number) => taken.every(([start, end]) => centre <= start || centre >= end);
  const best = [wanted, ...taken.flat()].filter((centre) => centre >= low && centre <= high && free(centre)).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
  return (best ?? wanted) / surface.length;
}
/** The first letter no block uses yet. */
export const nextLabel = (scene: Scene): Label => (["A", "B", "C", "D"] as const).find((label) => !scene.bodies.some((item) => item.label === label)) ?? "D";
/** A pushed block in the air: straight up unless the drag points down. */
export const airAngle = (angleDeg: number) => Math.sin(angleDeg * Math.PI / 180) < 0 ? 270 : 90;

/** The stiffness a new spring on a car of `mass` kg gets: 2 N/m for each kilogram, from 10 to 2000 N/m. */
export const carSpring = (mass: number) => Math.min(2000, Math.max(10, Math.round(2 * mass)));

export function createSpring(scene: Scene, body: Body): Spring | null {
  if (!canSpring(scene, body)) return null;
  if (inAir(body)) {
    // Hung from a hook 1.5 m above the block's top, at its natural length: let go, the block bounces.
    const rest = 1.5;
    return { id: newId("k"), bodyId: body.id, end: "hook", k: 20, rest, hookY: body.y - BODY_SIZE / 2 - rest * PX_PER_METRE };
  }
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface) return null;
  const nearer: (0 | 1) = body.s <= .5 ? 0 : 1, ends: (0 | 1)[] = [nearer, nearer === 0 ? 1 : 0];
  const end = ends.find((value) => Math.abs(body.s - value) * surface.length - BODY_SIZE / 2 >= SPRING_MIN);
  if (end === undefined) return null;
  const length = Math.abs(body.s - end) * surface.length - BODY_SIZE / 2;
  // At its natural length. A car gets a spring stiff for its mass (k = 2·m, at most 2000 N/m), so it swings in a few
  // seconds and a few metres instead of running off the end of its surface.
  return { id: newId("k"), bodyId: body.id, end, k: isCar(body) ? carSpring(body.mass) : 10, rest: length / PX_PER_METRE };
}

/** A full scene's line: what is already there and how to make room, anchored to that element. */
const full = (code: string, message: string, elementId: string): ValidationIssue => ({ code, message, elementId });

/** Why the active tool can do nothing here (a full scene, or no element it may pick), or null when it can act. */
export function toolIssue(scene: Scene, tool: Tool, ropePicks: RopePick[] = []): ValidationIssue | null {
  // A car and a pendulum's ball are bodies too.
  if (tool === "block" || tool === "car" || tool === "pendulum") return scene.bodies.length >= MAX_BODIES ? full("too_many_bodies", "This scene already has four blocks, so delete one to add another.", scene.bodies[scene.bodies.length - 1].id) : null;
  if (tool === "dominoes" || tool === "bricks") {
    const all = scene.pieces ?? [];
    if (all.length >= MAX_PIECES) return full("too_many_pieces", "This scene already has three rows of dominoes or walls of bricks, so delete one to add another.", all[all.length - 1].id);
    return scene.surfaces.some(holdsPieces) ? null : issue("pieces_unknown_ref");
  }
  if (tool === "pulley") return scene.pulleys.length >= MAX_PULLEYS ? full("too_many_pulleys", "This scene already has three pulleys, so delete one to place another.", scene.pulleys[scene.pulleys.length - 1].id) : null;
  if (tool === "applied") {
    if (!scene.bodies.length) return issue("force_unknown_body");
    return scene.bodies.some((body) => canPush(scene, body)) ? null : full("too_many_forces", "Every block already has its push, so delete one to add another.", scene.appliedForces[scene.appliedForces.length - 1].id);
  }
  if (tool === "spring") {
    if (scene.springs.length) return full("too_many_springs", "This scene already has its spring, so delete it to add a new one.", scene.springs[0].id);
    return scene.bodies.some((body) => canSpring(scene, body)) ? null : issue("spring_unknown_ref");
  }
  if (tool !== "rope") return null;
  // A block can still be tied to a post (picked twice) when the three ropes between blocks are drawn.
  const tie = scene.bodies.some((body) => (ropePicks.length === 0 || (ropePicks.length === 1 && ropePicks[0].id === body.id)) && canTether(scene, body));
  if (scene.ropes.length >= MAX_ROPES) return tie ? null : full("too_many_ropes", "This scene already has three ropes, so delete one to draw another.", scene.ropes[scene.ropes.length - 1].id);
  const picked = new Set(ropePicks.map(({ id }) => id));
  const candidates: RopePick[] = [...scene.bodies.map(({ id }) => ({ kind: "body" as const, id })), ...scene.pulleys.map(({ id }) => ({ kind: "pulley" as const, id }))].filter(({ id }) => !picked.has(id));
  let first: ValidationIssue | undefined;
  for (const candidate of candidates) {
    const next = nextRopePicks(ropePicks, candidate), reason = next.issue ?? (next.rope && buildRope(scene, next.rope).issue);
    if (!reason) return null;
    first ??= { code: reason.code, message: reason.message };
  }
  return tie ? null : first ?? issue("rope_unknown_ref");
}

/** The car the rail places: a tonne, already driving at CAR_SPEED along its surface (or to the right in the air). */
export const CAR_MASS = 1000, CAR_SPEED = 5;
/** The pendulum the rail places: a 1 kg ball PENDULUM_LENGTH from its hook (to its centre), pulled out PENDULUM_SWING to the right. */
export const PENDULUM_LENGTH = 3, PENDULUM_SWING = 30;
/** The dominoes and the wall of bricks the rail places: how many, how many courses, and each piece's mass (kg). */
export const NEW_PIECES = { dominoes: { count: 6, rows: 1, mass: .1 }, bricks: { count: 3, rows: 4, mass: .5 } } as const;

/**
 * A row of dominoes or a wall of bricks dropped at `point`: on the nearest surface that holds them within reach, as many
 * as it has room for, at the nearest place clear of what stands there. Null away from such a surface.
 */
export function placePieces(scene: Scene, kind: Pieces["kind"], point: { x: number; y: number }): Pieces | null {
  const snap = nearestSurface({ ...scene, surfaces: scene.surfaces.filter(holdsPieces) }, point), surface = snap && snap.distance <= 60 ? scene.surfaces.find(({ id }) => id === snap.surfaceId) : undefined;
  if (!snap || !surface) return null;
  const made = NEW_PIECES[kind], pieces: Pieces = { id: newId(kind === "dominoes" ? "d" : "w"), kind, surfaceId: surface.id, s: snap.s, count: Math.min(made.count, mostPieces(kind, surface.length)), mass: made.mass, ...(kind === "bricks" ? { rows: made.rows } : {}) };
  return { ...pieces, s: piecesSpot(scene, pieces, snap.s) };
}

/**
 * A pendulum dropped at `point`, where its ball hangs: the ball on a rope PENDULUM_LENGTH long from a hook on a stand's
 * arm, pulled out PENDULUM_SWING to the right, ready to swing when let go.
 */
export function placePendulum(scene: Scene, point: { x: number; y: number }): { body: Body; tether: Tether } {
  const reach = PENDULUM_LENGTH * PX_PER_METRE, angle = PENDULUM_SWING * Math.PI / 180;
  const body: Body = { id: newId("b"), label: nextLabel(scene), mass: 1, surfaceId: null, s: 0, x: point.x, y: point.y, shape: "ball" };
  return { body, tether: { id: newId("t"), bodyId: body.id, end: "hook", hookX: point.x - reach * Math.sin(angle), hookY: point.y - reach * Math.cos(angle), stand: true } };
}

export function createPlacement(scene: Scene, tool: Tool, point: { x: number; y: number }) {
  const makeId = newId;
  if (toolIssue(scene, tool)) return null;
  if (tool === "car") {
    // On a surface (beside a body there when dropped close), else in the air; a car never stacks.
    const surface = snapTarget(scene, point), support = surface && scene.surfaces.find(({ id }) => id === surface.surfaceId);
    const body: Body = { id: makeId("b"), label: nextLabel(scene), mass: CAR_MASS, surfaceId: surface?.surfaceId ?? null, s: surface ? touchSnap(scene, surface.surfaceId, surface.s) : 0, x: point.x, y: point.y, shape: "car",
      ...(support ? alongSurface(support, CAR_SPEED) : { vx: CAR_SPEED, vy: 0 }) };
    return { kind: "body" as const, element: body };
  }
  if (tool === "pendulum") return { kind: "pendulum" as const, ...placePendulum(scene, point) };
  if (tool === "seesaw") {
    // A plank 10 m long, its pivot in the middle where it is dropped, level on its fulcrum.
    const length = 400;
    return { kind: "surface" as const, element: { id: makeId("s"), x: point.x - length / 2, y: point.y, length, angleDeg: 0, muS: .5, muK: .4, pivot: .5, mass: 0 } satisfies Surface };
  }
  if (tool === "dominoes" || tool === "bricks") { const pieces = placePieces(scene, tool, point); return pieces && { kind: "pieces" as const, element: pieces }; }
  if (tool === "block") {
    // On a block's free top first, else on a surface (beside a block there when dropped close), else in the air.
    const stack = stackTarget(scene, point), surface = stack ? null : snapTarget(scene, point);
    const body: Body = stack
      ? { id: makeId("b"), label: nextLabel(scene), mass: 1, surfaceId: null, s: 0, x: point.x, y: point.y, onBodyId: stack.baseId, muS: .4, muK: .3 }
      : { id: makeId("b"), label: nextLabel(scene), mass: 2, surfaceId: surface?.surfaceId ?? null, s: surface ? touchSnap(scene, surface.surfaceId, surface.s) : 0, x: point.x, y: point.y };
    return { kind: "body" as const, element: body };
  }
  if (tool === "surface") return { kind: "surface" as const, element: { id: makeId("s"), x: point.x, y: point.y, length: 420, angleDeg: 0, muS: .5, muK: .4 } satisfies Surface };
  if (tool === "pulley") {
    // Either end of a surface: a table can have a pulley at each edge, a falling slope at its top start.
    const snapped = scene.surfaces.flatMap((surface) => [surfaceEnd(surface), { x: surface.x, y: surface.y }]).map((end) => ({ end, distance: Math.hypot(end.x - point.x, end.y - point.y) })).sort((a,b) => a.distance-b.distance)[0];
    const target = snapped && snapped.distance <= 48 ? snapped.end : point;
    return { kind: "pulley" as const, element: { id: makeId("p"), ...target } };
  }
  return null;
}
