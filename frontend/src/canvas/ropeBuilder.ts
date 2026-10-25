import { validate } from "../scene/validate";
import type { Rope, Scene, ValidationIssue } from "../scene/types";

export function buildRope(scene: Scene, picks: string[]): { rope?: Rope; issue?: ValidationIssue } {
  if (picks.length !== 3) return { issue: { code: "rope_unknown_ref", message: "Connect the rope to two blocks and a pulley." } };
  const [fromBodyId, pulleyId, toBodyId] = picks;
  if (fromBodyId === toBodyId) return { issue: { code: "rope_same_body", message: "Tie the rope between two different blocks.", elementId: fromBodyId } };
  const rope: Rope = { id: `r-${crypto.randomUUID().slice(0, 8)}`, fromBodyId, pulleyId, toBodyId };
  const issue = validate({ ...scene, ropes: [...scene.ropes, rope] })[0];
  return issue ? { issue } : { rope };
}
