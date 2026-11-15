import { BODY_SIZE, PX_PER_METRE, SPRING_MIN, snapTarget, surfaceEnd } from "../scene/geometry";
import type { Body, Scene, Spring, Surface, ValidationIssue } from "../scene/types";
import type { Tool } from "../scene/store";
import { issue } from "../scene/validate";
import { buildRope, nextRopePicks, type RopePick } from "./ropeBuilder";
import { newId } from "../scene/id";

/** A block can take the push only while it sits on a surface and the scene has no push yet. */
export const canPush = (scene: Scene, body: Body) => body.surfaceId !== null && scene.appliedForces.length === 0;
export const canSpring = (scene: Scene, body: Body) => body.surfaceId !== null && scene.springs.length === 0;

export function createSpring(scene: Scene, body: Body): Spring | null {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface || !canSpring(scene, body)) return null;
  const nearer: (0 | 1) = body.s <= .5 ? 0 : 1, ends: (0 | 1)[] = [nearer, nearer === 0 ? 1 : 0];
  const end = ends.find((value) => Math.abs(body.s - value) * surface.length - BODY_SIZE / 2 >= SPRING_MIN);
  if (end === undefined) return null;
  const length = Math.abs(body.s - end) * surface.length - BODY_SIZE / 2;
  return { id: newId("k"), bodyId: body.id, end, k: 20, rest: length / PX_PER_METRE };
}

/** A full scene's line: what is already there and how to make room, anchored to that element. */
const full = (code: string, message: string, elementId: string): ValidationIssue => ({ code, message, elementId });

/** Why the active tool can do nothing here (a full scene, or no element it may pick), or null when it can act. */
export function toolIssue(scene: Scene, tool: Tool, ropePicks: RopePick[] = []): ValidationIssue | null {
  if (tool === "block") return scene.bodies.length >= 2 ? full("too_many_bodies", "This scene already has two blocks, so delete one to add another.", scene.bodies[scene.bodies.length - 1].id) : null;
  if (tool === "pulley") return scene.pulleys.length ? full("too_many_pulleys", "This scene already has its pulley, so delete it to place a new one.", scene.pulleys[0].id) : null;
  if (tool === "applied") {
    if (scene.appliedForces.length) return full("too_many_forces", "This scene already has its push, so delete it to add a new one.", scene.appliedForces[0].id);
    if (!scene.bodies.length) return issue("force_unknown_body");
    return scene.bodies.some((body) => canPush(scene, body)) ? null : issue("unknown_surface");
  }
  if (tool === "spring") {
    if (scene.springs.length) return full("too_many_springs", "This scene already has its spring, so delete it to add a new one.", scene.springs[0].id);
    return scene.bodies.some((body) => canSpring(scene, body)) ? null : issue("spring_unknown_ref");
  }
  if (tool !== "rope") return null;
  if (scene.ropes.length) return full("too_many_ropes", "This scene already has its rope, so delete it to draw a new one.", scene.ropes[0].id);
  const picked = new Set(ropePicks.map(({ id }) => id));
  const candidates: RopePick[] = [...scene.bodies.map(({ id }) => ({ kind: "body" as const, id })), ...scene.pulleys.map(({ id }) => ({ kind: "pulley" as const, id }))].filter(({ id }) => !picked.has(id));
  let first: ValidationIssue | undefined;
  for (const candidate of candidates) {
    const next = nextRopePicks(ropePicks, candidate), reason = next.issue ?? (next.rope && buildRope(scene, next.rope).issue);
    if (!reason) return null;
    first ??= { code: reason.code, message: reason.message };
  }
  return first ?? issue("rope_unknown_ref");
}

export function createPlacement(scene: Scene, tool: Tool, point: { x: number; y: number }) {
  const makeId = newId;
  if (toolIssue(scene, tool)) return null;
  if (tool === "block") {
    const surface = snapTarget(scene, point);
    const body: Body = { id: makeId("b"), label: scene.bodies.some((item) => item.label === "A") ? "B" : "A", mass: 2, surfaceId: surface?.surfaceId ?? null, s: surface?.s ?? 0, x: point.x, y: point.y };
    return { kind: "body" as const, element: body };
  }
  if (tool === "surface") return { kind: "surface" as const, element: { id: makeId("s"), x: point.x, y: point.y, length: 420, angleDeg: 0, muS: .5, muK: .4 } satisfies Surface };
  if (tool === "pulley") {
    const snapped = scene.surfaces.map((surface) => ({ end: surfaceEnd(surface), distance: Math.hypot(surfaceEnd(surface).x - point.x, surfaceEnd(surface).y - point.y) })).sort((a,b) => a.distance-b.distance)[0];
    const target = snapped && snapped.distance <= 48 ? snapped.end : point;
    return { kind: "pulley" as const, element: { id: makeId("p"), ...target } };
  }
  return null;
}
