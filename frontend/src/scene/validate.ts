import type { Body, Pieces, Pulley, Scene, Shape, Surface, Tether, ValidationIssue } from "./types";
import { MEDIA, VOLUME_RANGE } from "./fluids";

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
  volume_range: "Give every body a volume from 0.01 L to 100000 L.",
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
  too_many_pieces: "Use at most three rows of dominoes or walls of bricks.",
  pieces_unknown_ref: "Stand the dominoes or bricks on a surface that is not a wall or a seesaw.",
  pieces_count: "Stand up to twelve dominoes in a row, or build a wall up to six bricks long and eight high.",
  pieces_mass: "Give each domino or brick a mass above zero.",
  pieces_slope: "Stand dominoes or bricks on a surface no steeper than 30°.",
  pieces_fit: "Keep the dominoes or bricks on their surface, clear of the blocks and of each other.",
  seesaw_tilt: "Start a seesaw with its fulcrum along it, tilted at most until its low end rests on its ground.",
  seesaw_mass: "Give the seesaw's plank a mass of zero or more.",
  seesaw_load: "On a seesaw, put blocks or balls only, with no rope, spring or block on top.",
  speed_range: "Keep a starting speed under 40 m/s.",
  car_alone: "A car cannot sit on a block, carry one or hang from a spring.",
  swing_range: "Pull a pendulum out at most 80° from straight down.",
  speed_tied: "Only a body that no rope holds and that hangs from no spring, on nothing and carrying nothing, can start moving.",
} as const;

export const MAX_BODIES = 4, MAX_ROPES = 3, MAX_PULLEYS = 3, MAX_PIECES = 3;
/** World units of slack allowed when two blocks on one surface touch (a block is 56 wide). */
export const CONTACT_TOLERANCE = 1;
const BLOCK = 56;
/** A domino's (width, height) and the step from one domino's middle to the next; a brick's (length, height). World units. */
export const DOMINO = { width: 10, height: 52 }, DOMINO_STEP = 34, BRICK = { width: 36, height: 18 };
/** The most pieces in a row (or a course) and the most courses, by kind. */
export const PIECE_LIMITS = { dominoes: { count: 12, rows: 1 }, bricks: { count: 6, rows: 8 } } as const;
/** A seesaw's fulcrum: how far its ground lies below the plank, and the plank's thickness under its surface line. */
export const FULCRUM = 64, PLANK = 8;
/** The steepest a seesaw may start, in degrees, on a side whose end is too short to reach its ground. */
export const SEESAW_TILT = 45;
/** A pendulum's stand: how far below the bob's lowest point its foot stands, and how far its post stays clear of the swing. */
export const STAND_CLEAR = 24, STAND_ROOM = 16;
/** The steepest a slope with dominoes or bricks may be, the fastest start (m/s), and the widest swing (degrees). */
export const PIECE_SLOPE = 30, TOP_SPEED = 40, WIDEST_SWING = 80;

type IssueCode = keyof typeof messages;

export function issue(code: IssueCode, elementId?: string): ValidationIssue {
  return elementId === undefined
    ? { code, message: messages[code] }
    : { code, message: messages[code], elementId };
}

export const SHAPES: readonly Shape[] = ["block", "ball", "cylinder", "ring", "car"];
/** A ball, cylinder or ring: drawn as a circle as wide as a block, it rolls on its surface instead of sliding. */
export const isRound = (body: Body) => body.shape === "ball" || body.shape === "cylinder" || body.shape === "ring";
/** A car: its wheels turn freely, so its surface pushes on it but gives it no friction along it. */
export const isCar = (body: Body) => body.shape === "car";
/** A plank on a fulcrum that turns, a seesaw or a lever (see `Surface.pivot`). */
export const isSeesaw = (surface: Surface) => surface.pivot != null;
/** Whether a body already moves when the scene is let go. */
export const isMoving = (body: Body) => Math.abs(body.vx ?? 0) > 1e-9 || Math.abs(body.vy ?? 0) > 1e-9;
/** A rope from a hook beside its block, not straight above it: let go, the block swings (a pendulum). */
export const isPendulum = (tether: Tether) => tether.end === "hook" && tether.hookX != null && tether.hookY != null;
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
    if (isSeesaw(surface)) {
      const tilt = 0.05 <= surface.pivot! && surface.pivot! <= 0.95 ? seesawTilt(surface) : null;
      if (!tilt || surface.angleDeg < tilt.min - 1e-6 || surface.angleDeg > tilt.max + 1e-6) issues.push(issue("seesaw_tilt", surface.id));
      if ((surface.mass ?? 0) < 0) issues.push(issue("seesaw_mass", surface.id));
    }
  }
  /** Whether a rope, a spring or a rope to a post holds a body. */
  const held = (body: Body) => scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id) || [...scene.springs, ...scene.tethers].some((item) => item.bodyId === body.id);
  /** Whether a body may not start moving for what holds it: a rope, a rope to a post or a hook spring. A spring to a post along its surface may hold a body that already moves (a car pulling it). */
  const stays = (body: Body) => scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id) || scene.tethers.some((item) => item.bodyId === body.id)
    || scene.springs.some((spring) => spring.bodyId === body.id && spring.end === "hook");
  const carries = (body: Body) => scene.bodies.some((other) => other.onBodyId === body.id);

  for (const body of scene.bodies) {
    if (body.mass <= 0) issues.push(issue("mass_positive", body.id));
    if (body.volume != null && !(VOLUME_RANGE.min - 1e-9 <= body.volume && body.volume <= VOLUME_RANGE.max + 1e-9)) issues.push(issue("volume_range", body.id));
    if (Math.hypot(body.vx ?? 0, body.vy ?? 0) > TOP_SPEED) issues.push(issue("speed_range", body.id));
    else if (isMoving(body) && (stays(body) || !!body.onBodyId || carries(body))) issues.push(issue("speed_tied", body.id));
    if (isCar(body) && (!!body.onBodyId || carries(body))) issues.push(issue("car_alone", body.id));
    const support = body.surfaceId === null ? undefined : surfaces.get(body.surfaceId);
    if (support && isSeesaw(support) && (held(body) || carries(body))) issues.push(issue("seesaw_load", body.id));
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
    if (isPendulum(tether)) {
      // A pendulum: the rope runs from the hook to the near face of the block, which hangs along it.
      const reach = Math.hypot(body.x - tether.hookX!, body.y - tether.hookY!), swing = swingOf(scene, tether) ?? 0;
      if (tether.hookY! >= body.y || reach - BLOCK / 2 < 16) issues.push(issue("tether_hook", tether.id));
      else if (Math.abs(swing) > WIDEST_SWING) issues.push(issue("swing_range", tether.id));
    } else if (tether.end === "hook" && (tether.hookY == null || tether.hookY >= body.y - BLOCK / 2)) issues.push(issue("tether_hook", tether.id));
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
    else if (isCar(body) && spring.end === "hook") issues.push(issue("car_alone", body.id));
    else if (isRound(body)) issues.push(issue("spring_round", spring.id));
    else if (spring.end === "hook") {
      if (!airborne(body)) issues.push(issue("spring_unknown_ref", spring.id));
      else if (spring.hookY == null || spring.hookY >= body.y - BLOCK / 2) issues.push(issue("spring_hook", spring.id));
      else if (!(spring.k > 0)) issues.push(issue("spring_k", spring.id));
    } else if (body.surfaceId === null || !surfaces.has(body.surfaceId)) issues.push(issue("spring_unknown_ref", spring.id));
    else if (!(spring.k > 0)) issues.push(issue("spring_k", spring.id));
  }

  return [...issues, ...piecesIssues(scene)];
}

/**
 * How far a seesaw may start tilted, in degrees: `max` with its left end down (the plank rising to the right, as a
 * positive angle does) and `min` with its right end down, each as far as that end's lower corner coming to rest on the
 * fulcrum's ground (FULCRUM below the pivot, the plank PLANK thick under its top line), and never past SEESAW_TILT.
 */
export function seesawTilt(surface: Surface) {
  const side = (arm: number) => {
    const reach = Math.hypot(arm, PLANK);
    return reach <= FULCRUM ? SEESAW_TILT : Math.min(SEESAW_TILT, (Math.asin(FULCRUM / reach) - Math.atan2(PLANK, arm)) * 180 / Math.PI);
  };
  return { min: -side((1 - surface.pivot!) * surface.length), max: side(surface.pivot! * surface.length) };
}

/** How far from straight down (degrees, positive when the block hangs out to the right of its hook) a pendulum's rope holds its block; null for any other rope. */
export function swingOf(scene: Scene, tether: Tether) {
  const body = scene.bodies.find(({ id }) => id === tether.bodyId);
  if (!isPendulum(tether) || !body) return null;
  const dx = body.x - tether.hookX!, dy = body.y - tether.hookY!;
  return Math.abs(dx) <= 0.5 ? null : Math.atan2(dx, dy) * 180 / Math.PI;
}

/** One domino's or brick's size in world units. */
export const pieceSize = (pieces: Pieces) => pieces.kind === "dominoes" ? DOMINO : BRICK;

/** How long a row of dominoes or a wall of bricks is along its surface, and how high it stands, in world units. */
export function piecesSpan(pieces: Pieces) {
  const { width, height } = pieceSize(pieces);
  return pieces.kind === "dominoes" ? { length: (pieces.count - 1) * DOMINO_STEP + width, height } : { length: pieces.count * width, height: (pieces.rows ?? 1) * height };
}

/** Rows of dominoes and walls of bricks: on a surface that holds them, sized within limits, clear of the blocks there and of each other. */
function piecesIssues(scene: Scene): ValidationIssue[] {
  const issues: ValidationIssue[] = [], all = scene.pieces ?? [];
  if (all.length > MAX_PIECES) issues.push(issue("too_many_pieces"));
  const surfaces = new Map(scene.surfaces.map((surface) => [surface.id, surface])), taken = new Map<string, [number, number][]>();
  for (const body of scene.bodies) {
    const surface = body.surfaceId === null ? undefined : surfaces.get(body.surfaceId);
    if (surface) taken.set(surface.id, [...taken.get(surface.id) ?? [], [body.s * surface.length - BLOCK / 2, body.s * surface.length + BLOCK / 2]]);
  }
  for (const pieces of all) {
    const surface = surfaces.get(pieces.surfaceId);
    if (!surface || Math.abs(surface.angleDeg) === 90 || isSeesaw(surface)) { issues.push(issue("pieces_unknown_ref", pieces.id)); continue; }
    const limits = PIECE_LIMITS[pieces.kind], rows = pieces.rows ?? 1;
    if (!(Number.isInteger(pieces.count) && 1 <= pieces.count && pieces.count <= limits.count && Number.isInteger(rows) && 1 <= rows && rows <= limits.rows)) { issues.push(issue("pieces_count", pieces.id)); continue; }
    if (!(pieces.mass > 0)) issues.push(issue("pieces_mass", pieces.id));
    if (Math.abs(surface.angleDeg) > PIECE_SLOPE) issues.push(issue("pieces_slope", pieces.id));
    const span = piecesSpan(pieces).length, centre = pieces.s * surface.length, low = centre - span / 2, high = centre + span / 2;
    const clear = (taken.get(surface.id) ?? []).every(([start, end]) => high <= start + CONTACT_TOLERANCE || low >= end - CONTACT_TOLERANCE);
    if (low < -CONTACT_TOLERANCE || high > surface.length + CONTACT_TOLERANCE || !clear) issues.push(issue("pieces_fit", pieces.id));
    taken.set(surface.id, [...taken.get(surface.id) ?? [], [low, high]]);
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
  const scene = { ...raw, ...springs, ...("tethers" in raw ? {} : { tethers: [] }), ...("pieces" in raw ? {} : { pieces: [] }) };
  return validScene(scene) ? scene : null;
}
export function validScene(value: unknown): value is Scene {
  if (!value || typeof value !== "object") return false;
  try {
    const scene = value as Scene;
    const finite = (item: object, keys: string[]) => keys.every((key) => Number.isFinite((item as Record<string, unknown>)[key]));
    const named = (item: object, keys: string[]) => keys.every((key) => typeof (item as Record<string, unknown>)[key] === "string");
    const optional = (item: object, keys: string[]) => keys.every((key) => (item as Record<string, unknown>)[key] == null || Number.isFinite((item as Record<string, unknown>)[key]));
    const pieces = scene.pieces ?? [];
    return scene.version === 2 && Number.isFinite(scene.g) && (scene.medium === undefined || MEDIA.includes(scene.medium)) && [scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces, scene.springs, scene.tethers, pieces].every(Array.isArray)
      && scene.surfaces.every((item) => named(item, ["id"]) && finite(item, ["x", "y", "length", "angleDeg", "muS", "muK"]) && item.length > 0 && optional(item, ["pivot", "mass"]) && (item.gapFrom == null || typeof item.gapFrom === "string"))
      && scene.bodies.every((item) => named(item, ["id", "label"]) && finite(item, ["mass", "s", "x", "y"]) && (item.surfaceId === null || typeof item.surfaceId === "string")
        && (item.onBodyId == null || typeof item.onBodyId === "string") && [item.muS, item.muK].every((value) => value == null || Number.isFinite(value))
        && (item.shape === undefined || SHAPES.includes(item.shape)) && optional(item, ["vx", "vy", "volume"]))
      && pieces.every((item) => named(item, ["id", "surfaceId"]) && (item.kind === "dominoes" || item.kind === "bricks") && finite(item, ["s", "count", "mass"]) && optional(item, ["rows"]))
      && scene.pulleys.every((item) => named(item, ["id"]) && finite(item, ["x", "y"]) && (item.mass === undefined || Number.isFinite(item.mass)))
      && scene.ropes.every((item) => named(item, ["id", "fromBodyId", "toBodyId"]) && (item.pulleyId === null || typeof item.pulleyId === "string"))
      && scene.appliedForces.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["magnitude", "angleDeg"]))
      && scene.springs.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["k", "rest"]) && item.rest >= 0 && (item.end === 0 || item.end === 1 || (item.end === "hook" && Number.isFinite(item.hookY))))
      && scene.tethers.every((item) => named(item, ["id", "bodyId"]) && (item.end === 0 || item.end === 1 || (item.end === "hook" && Number.isFinite(item.hookY))) && optional(item, ["hookX"]));
  } catch { return false; }
}
