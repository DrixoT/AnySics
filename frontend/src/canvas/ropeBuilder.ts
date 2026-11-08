import { validate } from "../scene/validate";
import type { Rope, Scene, ValidationIssue } from "../scene/types";
import { pulleyRadius } from "../scene/geometry";
import { newId } from "../scene/id";

export type RopePick = { kind: "body" | "pulley"; id: string };

export function nextRopePicks(picks: RopePick[], pickedElement: RopePick): { picks: RopePick[]; rope?: Rope; issue?: ValidationIssue } {
  if (picks.length === 0) return pickedElement.kind === "body"
    ? { picks: [pickedElement] }
    : { picks: [], issue: { code: "rope_unknown_ref", message: "Connect the rope to two blocks and a pulley." } };
  if (picks.length === 1) return pickedElement.kind === "pulley"
    ? { picks: [...picks, pickedElement] }
    : { picks: [...picks], issue: { code: "rope_unknown_ref", message: "Connect the rope to two blocks and a pulley." } };
  if (pickedElement.kind !== "body") return { picks: [...picks], issue: { code: "rope_unknown_ref", message: "Connect the rope to two blocks and a pulley." } };
  if (pickedElement.id === picks[0].id) return { picks: [...picks], issue: { code: "rope_same_body", message: "Tie the rope between two different blocks.", elementId: pickedElement.id } };
  return { picks: [], rope: { id: newId("r"), fromBodyId: picks[0].id, pulleyId: picks[1].id, toBodyId: pickedElement.id } };
}

export function buildRope(scene: Scene, rope: Rope): { rope?: Rope; issue?: ValidationIssue } {
  const issue = validate({ ...scene, ropes: [...scene.ropes, rope] })[0];
  return issue ? { issue } : { rope };
}

export function repositionHangingBodies(scene: Scene, rope: Rope) {
  const candidate = { ...scene, ropes: [...scene.ropes, rope] };
  const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId);
  if (!pulley) return [];
  const bodies = [rope.fromBodyId, rope.toBodyId].map((bodyId) => scene.bodies.find((body) => body.id === bodyId));
  const hanging = bodies.filter((body) => body?.surfaceId === null);
  const radius = pulleyRadius(candidate, pulley);
  return hanging.map((body) => ({ id: body!.id, x: pulley.x + (body!.x <= (bodies.find((item) => item?.id !== body!.id)?.x ?? body!.x) ? -radius : radius) }));
}

export function validRopePick(scene: Scene, picks: RopePick[], pick: RopePick) {
  if (scene.ropes.length) return false;
  const result = nextRopePicks(picks, pick);
  return !result.issue && (!result.rope || !buildRope(scene, result.rope).issue);
}
