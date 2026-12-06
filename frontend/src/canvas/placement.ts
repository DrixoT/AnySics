import { BODY_SIZE, PX_PER_METRE, SPRING_MIN, inAir, isRound, snapTarget, stackTarget, surfaceEnd, touchSnap } from "../scene/geometry";
import type { Body, Label, Scene, Spring, Surface, ValidationIssue } from "../scene/types";
import type { Tool } from "../scene/store";
import { MAX_BODIES, MAX_PULLEYS, MAX_ROPES, issue } from "../scene/validate";
import { buildRope, nextRopePicks, type RopePick } from "./ropeBuilder";
import { canTether } from "./tether";
import { newId } from "../scene/id";

/** Every block can take one push; on a block in the air it points straight up or down. */
export const canPush = (scene: Scene, body: Body) => !scene.appliedForces.some((force) => force.bodyId === body.id);
const roped = (scene: Scene, body: Body) => scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id);
/**
 * The scene's one spring: from a post along a block's surface, or from a hook above a block in the air with no rope.
 * Never on a ball, a cylinder or a ring.
 */
export const canSpring = (scene: Scene, body: Body) => scene.springs.length === 0 && !isRound(body) && (body.surfaceId !== null || (inAir(body) && !roped(scene, body)));
/** Whether a body may become a ball, a cylinder or a ring: one never sits on a block, carries one or holds a spring. */
export const shapeable = (scene: Scene, body: Body) => !body.onBodyId && !scene.bodies.some((other) => other.onBodyId === body.id) && !scene.springs.some((spring) => spring.bodyId === body.id);
/** The first letter no block uses yet. */
export const nextLabel = (scene: Scene): Label => (["A", "B", "C", "D"] as const).find((label) => !scene.bodies.some((item) => item.label === label)) ?? "D";
/** A pushed block in the air: straight up unless the drag points down. */
export const airAngle = (angleDeg: number) => Math.sin(angleDeg * Math.PI / 180) < 0 ? 270 : 90;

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
  return { id: newId("k"), bodyId: body.id, end, k: 10, rest: length / PX_PER_METRE };
}

/** A full scene's line: what is already there and how to make room, anchored to that element. */
const full = (code: string, message: string, elementId: string): ValidationIssue => ({ code, message, elementId });

/** Why the active tool can do nothing here (a full scene, or no element it may pick), or null when it can act. */
export function toolIssue(scene: Scene, tool: Tool, ropePicks: RopePick[] = []): ValidationIssue | null {
  if (tool === "block") return scene.bodies.length >= MAX_BODIES ? full("too_many_bodies", "This scene already has four blocks, so delete one to add another.", scene.bodies[scene.bodies.length - 1].id) : null;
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

export function createPlacement(scene: Scene, tool: Tool, point: { x: number; y: number }) {
  const makeId = newId;
  if (toolIssue(scene, tool)) return null;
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
