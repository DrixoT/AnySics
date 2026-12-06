import { BODY_SIZE, PX_PER_METRE, TETHER_MIN, inAir, pointOnSurface, pulleyRadius, surfaceEnd } from "../scene/geometry";
import type { Body, Scene, Surface, Tether, ValidationIssue } from "../scene/types";
import { issue } from "../scene/validate";
import { newId } from "../scene/id";

/** The ropes a block holds: ropes to other blocks and its rope to a post. */
export const ropesOn = (scene: Scene, body: Body) => scene.ropes.filter((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id).length + scene.tethers.filter(({ bodyId }) => bodyId === body.id).length;

/**
 * The ends of a block's surface it can be tied to, the one a new rope takes first: the higher end of a slope or a wall
 * (the rope holds the block up it), the nearer end of a level surface. An end is out when another block sits between
 * them, a pulley stands there, or the block is too close to it for a rope.
 */
export function tetherEnds(scene: Scene, body: Body): (0 | 1)[] {
  const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!surface || body.onBodyId) return [];
  const top = surfaceEnd(surface).y, higher: 0 | 1 = top < surface.y - 1e-6 ? 1 : surface.y < top - 1e-6 ? 0 : body.s <= .5 ? 0 : 1;
  return ([higher, higher === 0 ? 1 : 0] as const).filter((end) => {
    const room = Math.abs(body.s - end) * surface.length - BODY_SIZE / 2 >= TETHER_MIN;
    const between = scene.bodies.some((other) => other.id !== body.id && other.surfaceId === surface.id && (other.s - body.s) * (end - body.s) > 0);
    const at = pointOnSurface(surface, end), pulley = scene.pulleys.some((item) => Math.hypot(item.x - at.x, item.y - at.y) <= pulleyRadius(scene, item) + 8);
    return room && !between && !pulley;
  });
}

/**
 * Whether a block can be tied to a post: once, when it rests on a surface with a clear end to tie it to, or hangs on no
 * rope (from a hook above it); never on a block on another block. The rope takes one of the block's rope places.
 */
export const canTether = (scene: Scene, body: Body) => !body.onBodyId && !scene.tethers.some(({ bodyId }) => bodyId === body.id)
  && ropesOn(scene, body) < (inAir(body) ? 1 : 2) && (inAir(body) || tetherEnds(scene, body).length > 0);

/** Why a block cannot be tied to a post, for the status line. */
export function tetherIssue(scene: Scene, body: Body): ValidationIssue {
  if (body.onBodyId) return issue("stack_rope", body.id);
  if (scene.tethers.some(({ bodyId }) => bodyId === body.id)) return issue("tether_one", body.id);
  if (ropesOn(scene, body) >= (inAir(body) ? 1 : 2)) return issue(inAir(body) ? "hanging_two_ropes" : "body_two_ropes", body.id);
  return issue("tether_end", body.id);
}

/** A hook rope's length when it is tied: 1.5 m from the hook down to the block's top. */
export const HOOK_ROPE = 1.5 * PX_PER_METRE;

/** A new rope from the block to a post: at its surface's first clear end (see `tetherEnds`), or from a hook above a hanging block. */
export function createTether(scene: Scene, body: Body): Tether | null {
  if (!canTether(scene, body)) return null;
  if (inAir(body)) return { id: newId("t"), bodyId: body.id, end: "hook", hookY: body.y - BODY_SIZE / 2 - HOOK_ROPE };
  const end = tetherEnds(scene, body)[0];
  return end === undefined ? null : { id: newId("t"), bodyId: body.id, end };
}

/** What each end of a surface is called where a post stands: left and right on a level one, else top and bottom. */
export function endNames(surface: Surface): [string, string] {
  if (surface.angleDeg === 0) return ["Left", "Right"];
  return surface.angleDeg > 0 ? ["Bottom", "Top"] : ["Top", "Bottom"];
}
