import type { Scene, ValidationIssue } from "./types";

const messages = {
  too_many_bodies: "Use at most two blocks.",
  too_many_ropes: "Use one rope at most.",
  too_many_pulleys: "Use one pulley at most.",
  too_many_forces: "Use one applied force at most.",
  hanging_without_rope: "A hanging block needs a rope over a pulley.",
  rope_same_body: "Tie the rope between two different blocks.",
  rope_unknown_ref: "Connect the rope to two blocks and a pulley.",
  body_two_ropes: "A block can hold only one rope.",
  rope_needs_hanging: "Hang one block below the pulley.",
  angle_range: "Keep the slope between 0° and 75°.",
  mass_positive: "Give every block a mass above zero.",
  friction_order: "Keep 0 ≤ μk ≤ μs ≤ 1.5.",
  unknown_surface: "Place the block on a surface.",
  force_unknown_body: "Attach the force to a block.",
  too_many_springs: "Use one spring at most.",
  spring_unknown_ref: "Attach the spring to a block on a surface.",
  spring_k: "Give the spring a stiffness above zero.",
} as const;

type IssueCode = keyof typeof messages;

export function issue(code: IssueCode, elementId?: string): ValidationIssue {
  return elementId === undefined
    ? { code, message: messages[code] }
    : { code, message: messages[code], elementId };
}

export function validate(scene: Scene): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (scene.bodies.length > 2) issues.push(issue("too_many_bodies"));
  if (scene.ropes.length > 1) issues.push(issue("too_many_ropes"));
  if (scene.pulleys.length > 1) issues.push(issue("too_many_pulleys"));
  if (scene.appliedForces.length > 1) issues.push(issue("too_many_forces"));

  const surfaceIds = new Set(scene.surfaces.map(({ id }) => id));
  const bodyIds = new Set(scene.bodies.map(({ id }) => id));
  const pulleyIds = new Set(scene.pulleys.map(({ id }) => id));
  const attachedBodies = new Set<string>();

  for (const surface of scene.surfaces) {
    if (surface.angleDeg < 0 || surface.angleDeg > 75) issues.push(issue("angle_range", surface.id));
    if (!(0 <= surface.muK && surface.muK <= surface.muS && surface.muS <= 1.5)) {
      issues.push(issue("friction_order", surface.id));
    }
  }

  for (const body of scene.bodies) {
    if (body.mass <= 0) issues.push(issue("mass_positive", body.id));
    if (body.surfaceId !== null && !surfaceIds.has(body.surfaceId)) {
      issues.push(issue("unknown_surface", body.id));
    }
  }

  for (const rope of scene.ropes) {
    const validBodies = bodyIds.has(rope.fromBodyId) && bodyIds.has(rope.toBodyId);
    if (!validBodies || !pulleyIds.has(rope.pulleyId)) {
      issues.push(issue("rope_unknown_ref", rope.id));
      continue;
    }
    if (rope.fromBodyId === rope.toBodyId) issues.push(issue("rope_same_body", rope.id));
    for (const bodyId of new Set([rope.fromBodyId, rope.toBodyId])) {
      if (attachedBodies.has(bodyId)) issues.push(issue("body_two_ropes", bodyId));
      attachedBodies.add(bodyId);
    }
    const ends = scene.bodies.filter((body) => body.id === rope.fromBodyId || body.id === rope.toBodyId);
    if (rope.fromBodyId !== rope.toBodyId && ends.every((body) => body.surfaceId !== null)) issues.push(issue("rope_needs_hanging", rope.id));
  }

  for (const body of scene.bodies) {
    if (body.surfaceId === null && !attachedBodies.has(body.id)) {
      issues.push(issue("hanging_without_rope", body.id));
    }
  }

  for (const force of scene.appliedForces) {
    if (!bodyIds.has(force.bodyId)) issues.push(issue("force_unknown_body", force.id));
  }

  if (scene.springs.length > 1) issues.push(issue("too_many_springs"));
  for (const spring of scene.springs) {
    const body = scene.bodies.find(({ id }) => id === spring.bodyId);
    if (!body || body.surfaceId === null || !surfaceIds.has(body.surfaceId)) issues.push(issue("spring_unknown_ref", spring.id));
    else if (!(spring.k > 0)) issues.push(issue("spring_k", spring.id));
  }

  return issues;
}

/**
 * A stored scene, upgraded: version 1 (saved before springs) is the same scene with no springs, so it opens unchanged
 * as version 2. Anything else that does not check out is null.
 */
export function upgradeScene(value: unknown): Scene | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Scene | (Omit<Scene, "version" | "springs"> & { version: 1 });
  const scene = raw.version === 1 && !("springs" in raw) ? { ...raw, version: 2 as const, springs: [] } : raw as Scene;
  return validScene(scene) ? scene : null;
}
export function validScene(value: unknown): value is Scene {
  if (!value || typeof value !== "object") return false;
  try {
    const scene = value as Scene;
    const finite = (item: object, keys: string[]) => keys.every((key) => Number.isFinite((item as Record<string, unknown>)[key]));
    const named = (item: object, keys: string[]) => keys.every((key) => typeof (item as Record<string, unknown>)[key] === "string");
    return scene.version === 2 && Number.isFinite(scene.g) && [scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces, scene.springs].every(Array.isArray)
      && scene.surfaces.every((item) => named(item, ["id"]) && finite(item, ["x", "y", "length", "angleDeg", "muS", "muK"]) && item.length > 0)
      && scene.bodies.every((item) => named(item, ["id", "label"]) && finite(item, ["mass", "s", "x", "y"]) && (item.surfaceId === null || typeof item.surfaceId === "string"))
      && scene.pulleys.every((item) => named(item, ["id"]) && finite(item, ["x", "y"]))
      && scene.ropes.every((item) => named(item, ["id", "fromBodyId", "toBodyId", "pulleyId"]))
      && scene.appliedForces.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["magnitude", "angleDeg"]))
      && scene.springs.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["k", "rest"]) && item.rest >= 0 && (item.end === 0 || item.end === 1));
  } catch { return false; }
}
