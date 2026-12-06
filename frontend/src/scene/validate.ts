import type { Body, Pulley, Scene, Shape, ValidationIssue } from "./types";

const messages = {
  too_many_bodies: "Use at most four blocks.",
  too_many_ropes: "Use at most three ropes.",
  too_many_pulleys: "Use at most three pulleys.",
  too_many_forces: "Give each block one push at most.",
  rope_same_body: "Tie the rope between two different blocks.",
  rope_unknown_ref: "Connect the rope to two blocks, over a pulley or straight between them.",
  body_two_ropes: "A block can hold two ropes at most, one on each side.",
  hanging_two_ropes: "A hanging block hangs from one rope only.",
  pulley_one_rope: "A pulley carries one rope only.",
  rope_needs_pulley: "Run a rope between blocks on different surfaces over a pulley.",
  rope_same_surface: "Tie two blocks on one surface straight to each other, without a pulley.",
  angle_range: "Keep the slope between -75° and 75°, or stand it up as a wall at 90°.",
  mass_positive: "Give every block a mass above zero.",
  pulley_mass: "Give the pulley a mass of zero or more.",
  friction_order: "Keep 0 ≤ μk ≤ μs ≤ 1.5.",
  unknown_surface: "Place the block on a surface.",
  blocks_overlap: "Keep blocks on one surface from overlapping.",
  stack_unknown: "Stack the block on another block.",
  stack_base: "Stack a block only on a block that rests on a surface.",
  stack_one: "Put one block on another at most.",
  stack_rope: "A block on another block cannot hold a rope yet.",
  stack_round: "Stack only blocks: a ball, cylinder or ring cannot sit on a block or carry one.",
  force_unknown_body: "Attach the force to a block.",
  too_many_springs: "Use one spring at most.",
  spring_unknown_ref: "Attach the spring to a block on a surface, or hang a block from it.",
  spring_hook: "Hang the spring from a hook above its block.",
  spring_k: "Give the spring a stiffness above zero.",
  spring_round: "Attach the spring to a block, not to a ball, cylinder or ring.",
  tether_unknown_ref: "Tie the rope from a block on a surface to a post at one of its ends, or from a hanging block to a hook above it.",
  tether_hook: "Tie the rope to a hook above its block.",
  tether_one: "Tie a block to one post at most.",
  tether_end: "Tie the block to an end of its surface with room before it and no block or pulley in the way.",
} as const;

export const MAX_BODIES = 4, MAX_ROPES = 3, MAX_PULLEYS = 3;
/** World units of slack allowed when two blocks on one surface touch (a block is 56 wide). */
export const CONTACT_TOLERANCE = 1;
const BLOCK = 56;

type IssueCode = keyof typeof messages;

export function issue(code: IssueCode, elementId?: string): ValidationIssue {
  return elementId === undefined
    ? { code, message: messages[code] }
    : { code, message: messages[code], elementId };
}

export const SHAPES: readonly Shape[] = ["block", "ball", "cylinder", "ring"];
/** A ball, cylinder or ring: drawn as a circle as wide as a block, it rolls on its surface instead of sliding. */
export const isRound = (body: Body) => !!body.shape && body.shape !== "block";
/** A pulley with mass: a uniform disc the rope turns, so its two sides pull differently while it turns. */
export const isHeavy = (pulley: Pulley) => (pulley.mass ?? 0) > 0;

/** In the air: not on a surface and not on a block (hanging from a rope or a hook spring, or free to fall). */
export const airborne = (body: Body) => body.surfaceId === null && !body.onBodyId;

export function validate(scene: Scene): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (scene.bodies.length > MAX_BODIES) issues.push(issue("too_many_bodies"));
  if (scene.ropes.length > MAX_ROPES) issues.push(issue("too_many_ropes"));
  if (scene.pulleys.length > MAX_PULLEYS) issues.push(issue("too_many_pulleys"));
  if (scene.springs.length > 1) issues.push(issue("too_many_springs"));

  const surfaces = new Map(scene.surfaces.map((surface) => [surface.id, surface]));
  const bodies = new Map(scene.bodies.map((body) => [body.id, body]));
  const pulleys = new Map(scene.pulleys.map((pulley) => [pulley.id, pulley]));

  for (const pulley of scene.pulleys) if ((pulley.mass ?? 0) < 0) issues.push(issue("pulley_mass", pulley.id));

  for (const surface of scene.surfaces) {
    if ((surface.angleDeg < -75 || surface.angleDeg > 75) && Math.abs(surface.angleDeg) !== 90) issues.push(issue("angle_range", surface.id));
    if (!(0 <= surface.muK && surface.muK <= surface.muS && surface.muS <= 1.5)) issues.push(issue("friction_order", surface.id));
  }

  for (const body of scene.bodies) {
    if (body.mass <= 0) issues.push(issue("mass_positive", body.id));
    if (body.surfaceId !== null && !surfaces.has(body.surfaceId)) issues.push(issue("unknown_surface", body.id));
    if (body.onBodyId) {
      const base = bodies.get(body.onBodyId);
      if (!base || base.id === body.id || body.surfaceId !== null) issues.push(issue("stack_unknown", body.id));
      else if (base.surfaceId === null || !surfaces.has(base.surfaceId) || base.onBodyId) issues.push(issue("stack_base", body.id));
      else if (isRound(body) || isRound(base)) issues.push(issue("stack_round", body.id));
      else if (scene.bodies.filter((other) => other.onBodyId === base.id).length > 1) issues.push(issue("stack_one", body.id));
      const muS = body.muS ?? 0, muK = body.muK ?? 0;
      if (!(0 <= muK && muK <= muS && muS <= 1.5)) issues.push(issue("friction_order", body.id));
    }
  }

  scene.bodies.forEach((first, index) => {
    for (const second of scene.bodies.slice(index + 1)) {
      const surface = first.surfaceId === null ? undefined : surfaces.get(first.surfaceId);
      if (!surface || second.surfaceId !== first.surfaceId) continue;
      if (Math.abs(first.s - second.s) * surface.length < BLOCK - CONTACT_TOLERANCE) issues.push(issue("blocks_overlap", second.id));
    }
  });

  const ropesOn = new Map<string, number>(), ropesOver = new Map<string, number>();
  for (const rope of scene.ropes) {
    const ends = [bodies.get(rope.fromBodyId), bodies.get(rope.toBodyId)];
    const pulley = rope.pulleyId === null ? undefined : pulleys.get(rope.pulleyId);
    if (!ends[0] || !ends[1] || (rope.pulleyId !== null && !pulley)) { issues.push(issue("rope_unknown_ref", rope.id)); continue; }
    if (rope.fromBodyId === rope.toBodyId) { issues.push(issue("rope_same_body", rope.id)); continue; }
    for (const body of ends as Body[]) {
      ropesOn.set(body.id, (ropesOn.get(body.id) ?? 0) + 1);
      if (body.onBodyId) issues.push(issue("stack_rope", body.id));
    }
    const [first, second] = ends as Body[];
    if (!pulley) {
      if (first.surfaceId === null || first.surfaceId !== second.surfaceId) issues.push(issue("rope_needs_pulley", rope.id));
      continue;
    }
    ropesOver.set(pulley.id, (ropesOver.get(pulley.id) ?? 0) + 1);
    if (first.surfaceId !== null && first.surfaceId === second.surfaceId) issues.push(issue("rope_same_surface", rope.id));
  }
  // A rope to a post takes one of its block's rope places, as a rope does.
  const tied = new Set<string>();
  for (const tether of scene.tethers) {
    const body = bodies.get(tether.bodyId);
    if (!body || (tether.end === "hook") !== airborne(body) || (tether.end !== "hook" && (body.surfaceId === null || !surfaces.has(body.surfaceId)))) { issues.push(issue("tether_unknown_ref", tether.id)); continue; }
    if (tied.has(body.id)) { issues.push(issue("tether_one", tether.id)); continue; }
    tied.add(body.id);
    ropesOn.set(body.id, (ropesOn.get(body.id) ?? 0) + 1);
    if (tether.end === "hook" && (tether.hookY == null || tether.hookY >= body.y - BLOCK / 2)) issues.push(issue("tether_hook", tether.id));
  }
  for (const body of scene.bodies) {
    const count = ropesOn.get(body.id) ?? 0;
    if (airborne(body) && count > 1) issues.push(issue("hanging_two_ropes", body.id));
    else if (count > 2) issues.push(issue("body_two_ropes", body.id));
  }
  for (const [pulleyId, count] of ropesOver) if (count > 1) issues.push(issue("pulley_one_rope", pulleyId));

  const pushed = new Map<string, number>();
  for (const force of scene.appliedForces) {
    if (!bodies.has(force.bodyId)) { issues.push(issue("force_unknown_body", force.id)); continue; }
    pushed.set(force.bodyId, (pushed.get(force.bodyId) ?? 0) + 1);
    if (pushed.get(force.bodyId) === 2) issues.push(issue("too_many_forces", force.id));
  }

  for (const spring of scene.springs) {
    const body = bodies.get(spring.bodyId);
    if (!body) issues.push(issue("spring_unknown_ref", spring.id));
    else if (isRound(body)) issues.push(issue("spring_round", spring.id));
    else if (spring.end === "hook") {
      if (!airborne(body)) issues.push(issue("spring_unknown_ref", spring.id));
      else if (spring.hookY == null || spring.hookY >= body.y - BLOCK / 2) issues.push(issue("spring_hook", spring.id));
      else if (!(spring.k > 0)) issues.push(issue("spring_k", spring.id));
    } else if (body.surfaceId === null || !surfaces.has(body.surfaceId)) issues.push(issue("spring_unknown_ref", spring.id));
    else if (!(spring.k > 0)) issues.push(issue("spring_k", spring.id));
  }

  return issues;
}

/**
 * A stored scene, upgraded: version 1 (saved before springs) is the same scene with no springs, so it opens unchanged
 * as version 2, and a scene saved before ropes to a post has none. Anything else that does not check out is null.
 */
export function upgradeScene(value: unknown): Scene | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<Omit<Scene, "version">> & { version?: number };
  const springs = raw.version === 1 && !("springs" in raw) ? { version: 2 as const, springs: [] } : {};
  const scene = { ...raw, ...springs, ...("tethers" in raw ? {} : { tethers: [] }) };
  return validScene(scene) ? scene : null;
}
export function validScene(value: unknown): value is Scene {
  if (!value || typeof value !== "object") return false;
  try {
    const scene = value as Scene;
    const finite = (item: object, keys: string[]) => keys.every((key) => Number.isFinite((item as Record<string, unknown>)[key]));
    const named = (item: object, keys: string[]) => keys.every((key) => typeof (item as Record<string, unknown>)[key] === "string");
    return scene.version === 2 && Number.isFinite(scene.g) && [scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces, scene.springs, scene.tethers].every(Array.isArray)
      && scene.surfaces.every((item) => named(item, ["id"]) && finite(item, ["x", "y", "length", "angleDeg", "muS", "muK"]) && item.length > 0)
      && scene.bodies.every((item) => named(item, ["id", "label"]) && finite(item, ["mass", "s", "x", "y"]) && (item.surfaceId === null || typeof item.surfaceId === "string")
        && (item.onBodyId == null || typeof item.onBodyId === "string") && [item.muS, item.muK].every((value) => value == null || Number.isFinite(value))
        && (item.shape === undefined || SHAPES.includes(item.shape)))
      && scene.pulleys.every((item) => named(item, ["id"]) && finite(item, ["x", "y"]) && (item.mass === undefined || Number.isFinite(item.mass)))
      && scene.ropes.every((item) => named(item, ["id", "fromBodyId", "toBodyId"]) && (item.pulleyId === null || typeof item.pulleyId === "string"))
      && scene.appliedForces.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["magnitude", "angleDeg"]))
      && scene.springs.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["k", "rest"]) && item.rest >= 0 && (item.end === 0 || item.end === 1 || (item.end === "hook" && Number.isFinite(item.hookY))))
      && scene.tethers.every((item) => named(item, ["id", "bodyId"]) && (item.end === 0 || item.end === 1 || (item.end === "hook" && Number.isFinite(item.hookY))));
  } catch { return false; }
}
