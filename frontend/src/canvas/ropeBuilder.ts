import { validate } from "../scene/validate";
import type { Rope, Scene, ValidationIssue } from "../scene/types";
import { BODY_SIZE, inAir, pulleyRadius } from "../scene/geometry";
import { newId } from "../scene/id";
import { canTether, ropesOn } from "./tether";

export type RopePick = { kind: "body" | "pulley"; id: string };

const UNKNOWN = { code: "rope_unknown_ref", message: "Connect the rope to two blocks, over a pulley or straight between them." };

/**
 * Block, then pulley, then block: a rope over that pulley. Block, then block: a rope tied straight between them. The same
 * block twice: `tie`, a rope from it to a post.
 */
export function nextRopePicks(picks: RopePick[], pickedElement: RopePick): { picks: RopePick[]; rope?: Rope; tie?: string; issue?: ValidationIssue } {
  if (picks.length === 0) return pickedElement.kind === "body" ? { picks: [pickedElement] } : { picks: [], issue: UNKNOWN };
  if (picks.length === 1) {
    if (pickedElement.kind === "pulley") return { picks: [...picks, pickedElement] };
    if (pickedElement.id === picks[0].id) return { picks: [], tie: pickedElement.id };
    return { picks: [], rope: { id: newId("r"), fromBodyId: picks[0].id, pulleyId: null, toBodyId: pickedElement.id } };
  }
  if (pickedElement.kind !== "body") return { picks: [...picks], issue: UNKNOWN };
  if (pickedElement.id === picks[0].id) return { picks: [...picks], issue: { code: "rope_same_body", message: "Tie the rope between two different blocks.", elementId: pickedElement.id } };
  return { picks: [], rope: { id: newId("r"), fromBodyId: picks[0].id, pulleyId: picks[1].id, toBodyId: pickedElement.id } };
}

export function buildRope(scene: Scene, rope: Rope): { rope?: Rope; issue?: ValidationIssue } {
  const issue = validate({ ...scene, ropes: [...scene.ropes, rope] })[0];
  return issue ? { issue } : { rope };
}

/** Hanging ends of a new rope over a pulley: beside the pulley on their own side, and below it. */
export function repositionHangingBodies(scene: Scene, rope: Rope) {
  const candidate = { ...scene, ropes: [...scene.ropes, rope] };
  const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId);
  if (!pulley) return [];
  const bodies = [rope.fromBodyId, rope.toBodyId].map((bodyId) => scene.bodies.find((body) => body.id === bodyId));
  const hanging = bodies.filter((body) => body && inAir(body));
  const radius = pulleyRadius(candidate, pulley), lowest = pulley.y + radius + 8 + BODY_SIZE / 2 + 96;
  return hanging.map((body) => {
    const other = bodies.find((item) => item?.id !== body!.id), side = other && inAir(other) ? (body!.x <= other.x ? -1 : 1) : (body!.x < pulley.x ? -1 : 1);
    return { id: body!.id, x: pulley.x + side * radius, y: Math.max(body!.y, lowest) };
  });
}

/**
 * Whether a block or pulley can take one more rope: two per block on a surface, one per hanging block and per pulley,
 * none on a stacked block. A rope to a post takes one of a block's places.
 */
function hasRoom(scene: Scene, pick: RopePick) {
  if (pick.kind === "pulley") return !scene.ropes.some((rope) => rope.pulleyId === pick.id);
  const body = scene.bodies.find(({ id }) => id === pick.id);
  if (!body || body.onBodyId) return false;
  return ropesOn(scene, body) < (inAir(body) ? 1 : 2);
}

export function validRopePick(scene: Scene, picks: RopePick[], pick: RopePick) {
  const result = nextRopePicks(picks, pick);
  if (result.tie) { const body = scene.bodies.find(({ id }) => id === result.tie); return !!body && canTether(scene, body); }
  if (!hasRoom(scene, pick)) return false;
  return !result.issue && (!result.rope || !buildRope(scene, result.rope).issue);
}
