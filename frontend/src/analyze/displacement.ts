import { BODY_SIZE, PX_PER_METRE, ROLL_FACTOR, TETHER_MIN, baseOf, bodyPose, inAir, isHeavy, isRound, isWall, pulleyRadius, ropeDrawingPath, slopeUnit, supportSurface, surfaceEnd, tetherGeometry } from "../scene/geometry";
import type { Body, Pulley, Scene } from "../scene/types";
import type { Analysis } from "./api";
import { dragTerms, inFluid } from "../scene/fluids";

export { PX_PER_METRE };
/** The run the animation plays: progress 0..1 covers these seconds. */
export const RUN_SECONDS = 2;
/** The longest a run in a fluid plays, in seconds: its drag slows what moves, so it is given longer to get somewhere. */
export const FLUID_RUN_SECONDS = 6;
/** World room reserved below a hanging body in Analyze, shared with the camera framing. */
export const FALL_ROOM = 240;
/** Force arrows keep a scale-independent world length cap so falling labels fit in FALL_ROOM. */
export const FORCE_ARROW_MAX_WORLD = 120;
/** The most world distance any body travels in one run. */
export const TRAVEL_CAP = 220;

/** A moving body stops at least one block length short of its pulley, so the end pose never jams the block into the wheel. */
export const PULLEY_GAP = BODY_SIZE;

/**
 * How far a free body in the air drops before it lands on a surface under it (world units, from its bottom to the
 * surface), or null when no surface is under it or a rope, a hook or a spring holds it.
 */
export function groundBelow(scene: Scene, body: Body) {
  const held = scene.ropes.some(({ fromBodyId, toBodyId }) => fromBodyId === body.id || toBodyId === body.id) || scene.tethers.some(({ bodyId }) => bodyId === body.id) || scene.springs.some(({ bodyId }) => bodyId === body.id);
  if (!inAir(body) || held) return null;
  const pose = bodyPose(scene, body), bottom = pose.y + BODY_SIZE / 2;
  const drops = scene.surfaces.flatMap((surface) => {
    const end = surfaceEnd(surface), along = (pose.x - surface.x) / (end.x - surface.x);
    if (isWall(surface) || Math.abs(end.x - surface.x) < 1 || along < 0 || along > 1) return [];
    const gap = surface.y + (end.y - surface.y) * along - bottom;
    return gap >= -1 ? [Math.max(0, gap)] : [];
  });
  return drops.length ? Math.min(...drops) : null;
}

/** How far a body dropped straight down falls to the ground under it, or null when it is not dropped onto one. */
function landing(scene: Scene, body: Body, directionDeg: number) {
  const angle = directionDeg * Math.PI / 180;
  return Math.abs(Math.cos(angle)) < 1e-6 && Math.sin(angle) < 0 ? groundBelow(scene, body) : null;
}

function allowedDistance(scene: Scene, body: Body, directionDeg: number, arrowBelow = 0) {
  const angle = directionDeg * Math.PI / 180;
  const dx = Math.cos(angle), dy = -Math.sin(angle), pose = bodyPose(scene, body);
  const pulleys = scene.ropes.filter((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id).flatMap((rope) => scene.pulleys.filter(({ id }) => id === rope.pulleyId));
  if (body.surfaceId) {
    const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
    if (!surface) return TRAVEL_CAP;
    const unit = slopeUnit(surface), sign = dx * unit.x + dy * unit.y < 0 ? -1 : 1;
    let available = sign > 0 ? (1 - body.s) * surface.length : body.s * surface.length;
    // A pulley at the end the block heads for: it stops a block length short of the wheel.
    const ahead = pulleys.find((pulley) => ((pulley.x - pose.x) * unit.x + (pulley.y - pose.y) * unit.y) * sign > 0);
    if (ahead) available = Math.max(0, available - pulleyRadius(scene, ahead) - PULLEY_GAP);
    // A block heading for the post its rope is tied to (the rope slack) stops just short of the post.
    if (scene.tethers.some((tether) => tether.bodyId === body.id && tether.end === (sign > 0 ? 1 : 0))) available -= TETHER_MIN;
    return Math.max(0, available - BODY_SIZE / 2);
  }
  const pulley = pulleys[0], hook = scene.tethers.find((tether) => tether.bodyId === body.id && tether.end === "hook");
  if (dy < 0 && pulley) return Math.max(0, pose.y - (pulley.y + pulleyRadius(scene, pulley) + PULLEY_GAP + BODY_SIZE / 2));
  // Lifted toward its hook (the rope slack), it stops just under the hook.
  if (dy < 0 && hook?.hookY != null) return Math.max(0, pose.y - BODY_SIZE / 2 - (hook.hookY + TETHER_MIN));
  if (dy < 0) return Math.max(0, pose.y - BODY_SIZE / 2);
  // Dropped onto the ground under it, it falls until it lands; with nothing under it, as far as the room kept below it.
  if (dy > 0) return landing(scene, body, directionDeg) ?? Math.max(0, FALL_ROOM - arrowBelow - BODY_SIZE / 2);
  return TRAVEL_CAP;
}

export function displacement(scene: Scene, body: Body, directionDeg: number, acceleration: number, seconds: number, limit = TRAVEL_CAP, arrowBelow = 0) {
  const angle = directionDeg * Math.PI / 180, dx = Math.cos(angle), dy = -Math.sin(angle);
  const distance = Math.min(Math.max(0, limit), Math.max(0, allowedDistance(scene, body, directionDeg, arrowBelow)), Math.max(0, 0.5 * acceleration * seconds * seconds * PX_PER_METRE));
  return { x: dx * distance, y: dy * distance };
}

export function ropeDisplacements(scene: Scene, members: { body: Body; directionDeg: number }[], acceleration: number, seconds: number, arrowBelowByBody: Record<string, number> = {}) {
  const requested = Math.max(0, 0.5 * acceleration * seconds * seconds * PX_PER_METRE);
  const common = Math.min(TRAVEL_CAP, requested, ...members.map(({ body, directionDeg }) => allowedDistance(scene, body, directionDeg, arrowBelowByBody[body.id] ?? 0)));
  return members.map(({ directionDeg }) => {
    const angle = directionDeg * Math.PI / 180;
    return { x: Math.cos(angle) * common, y: -Math.sin(angle) * common };
  });
}

export function displacementAt(scene: Scene, body: Body, directionDeg: number, acceleration: number, progress: number, arrowBelow = 0) {
  return displacement(scene, body, directionDeg, acceleration, Math.max(0, Math.min(1, progress)) * RUN_SECONDS, TRAVEL_CAP, arrowBelow);
}

/**
 * A body the answer sets moving: the way it goes and its own acceleration in m/s². A round body on a surface also turns:
 * `spin` "roll" when it rolls without slipping (it turns by its travel over its radius), or the angular acceleration in
 * degrees/s², clockwise on screen, that kinetic friction gives it as it slips. Without friction it slides unturned.
 *
 * In a fluid, `fluid` is what holds back the group of bodies that move together with it (tied by a rope, or one riding
 * on another): the group's inertia `m` in kg (a rolling body's turning and a turning pulley's included) and the drag
 * terms b, c summed over its bodies, so the drag b v + c v² grows with their speed (see `travelAt`).
 */
export type Move = { body: Body; directionDeg: number; acceleration: number; spin?: "roll" | number; fluid?: FluidHold };
export type FluidHold = { m: number; b: number; c: number };

/**
 * How far (`x`, metres) and how fast (`v`, m/s) a move has gone `t` seconds after it set off from rest, and its
 * acceleration then (`a`, m/s²): ½·a·t² at the answer's steady `a`, or in a fluid with the drag b v + c v² growing with
 * the speed, m dv/dt = m a₀ - b v - c v², so `a` falls from the answer's a₀ toward zero as v nears the terminal speed
 * where the drag balances the rest of the pull. Worked out exactly: with c > 0 the speed tends to the root v₁ of
 * c v² + b v = m a₀ as v = (v₁ - R v₂)/(1 - R), R = (v₁/v₂)·e^(-κt), κ = c (v₁ - v₂)/m.
 */
export function travelAt(move: Pick<Move, "acceleration" | "fluid">, t: number) {
  const a0 = move.acceleration, time = Math.max(0, t), hold = move.fluid;
  if (!hold || !(hold.m > 0) || (hold.b <= 0 && hold.c <= 0) || !(a0 > 0)) return { x: 0.5 * a0 * time * time, v: a0 * time, a: a0 };
  const { m, b, c } = hold;
  if (c <= 1e-12) {
    // Only the slow, viscous drag: v rises to a₀ m/b as 1 - e^(-bt/m).
    const k = b / m, top = a0 / k, fade = Math.exp(-k * time);
    return { x: top * (time - (1 - fade) / k), v: top * (1 - fade), a: a0 * fade };
  }
  const p = b / c, root = Math.sqrt(p * p + 4 * m * a0 / c), v1 = (-p + root) / 2, v2 = (-p - root) / 2;
  const start = v1 / v2, ratio = start * Math.exp(-c / m * root * time), v = (v1 - ratio * v2) / (1 - ratio);
  return { x: Math.max(0, v1 * time + m / c * Math.log((1 - ratio) / (1 - start))), v, a: Math.max(0, a0 - (b * v + c * v * v) / m) };
}

/**
 * In a fluid, each move with the hold of the group it moves with (see `Move`): bodies tied by a rope, and a body that
 * rides on another at the same acceleration, move as one, so they share one inertia and the drag on all of them.
 */
function holdInFluid(scene: Scene, moves: Move[]): Move[] {
  const root = new Map(moves.map((move) => [move.body.id, move.body.id]));
  const find = (id: string): string => { const parent = root.get(id)!; return parent === id ? id : find(parent); };
  const join = (a: string, b: string) => { if (root.has(a) && root.has(b)) root.set(find(a), find(b)); };
  for (const rope of scene.ropes) join(rope.fromBodyId, rope.toBodyId);
  const together = (a: Move | undefined, b: Move | undefined) => !!a && !!b && Math.abs(a.acceleration - b.acceleration) < 1e-6 && Math.abs(a.directionDeg - b.directionDeg) < 1e-3;
  const moveOf = (body: Body) => moves.find((item) => item.body.id === body.id);
  for (const move of moves) {
    const base = move.body.onBodyId ? moves.find((item) => item.body.id === move.body.onBodyId) : undefined;
    if (base && together(base, move)) join(move.body.id, base.body.id);
  }
  // Blocks touching on one surface that set off together push each other along.
  for (const surface of scene.surfaces) {
    const on = scene.bodies.filter((body) => body.surfaceId === surface.id).sort((first, second) => first.s - second.s);
    for (let index = 0; index + 1 < on.length; index++)
      if ((on[index + 1].s - on[index].s) * surface.length - BODY_SIZE <= 1 && together(moveOf(on[index]), moveOf(on[index + 1]))) join(on[index].id, on[index + 1].id);
  }
  const holds = new Map<string, FluidHold>();
  for (const move of moves) {
    const key = find(move.body.id), hold = holds.get(key) ?? { m: 0, b: 0, c: 0 }, { b, c } = dragTerms(scene, move.body);
    const rolling = move.spin === "roll" && move.body.shape && move.body.shape in ROLL_FACTOR ? ROLL_FACTOR[move.body.shape as keyof typeof ROLL_FACTOR] : 0;
    holds.set(key, { m: hold.m + move.body.mass * (1 + rolling), b: hold.b + b, c: hold.c + c });
  }
  // A pulley with mass turns with the rope over it: a uniform disc adds half its mass to what the rope moves.
  for (const rope of scene.ropes) {
    const pulley = scene.pulleys.find(({ id }) => id === rope.pulleyId), hold = root.has(rope.fromBodyId) ? holds.get(find(rope.fromBodyId)) : undefined;
    if (pulley && isHeavy(pulley) && hold) hold.m += (pulley.mass ?? 0) / 2;
  }
  return moves.map((move) => ({ ...move, fluid: holds.get(find(move.body.id)) }));
}

/** Each moving body's acceleration: its own when the answer gives one, else the answer's single `a`. */
export function accelerationOf(answer: Analysis, bodyId?: string) {
  const motion = bodyId === undefined ? answer.motion[0] : answer.motion.find((item) => item.bodyId === bodyId);
  return motion ? motion.acceleration ?? answer.acceleration : 0;
}

/** A round body's radius in metres: it is as wide as a block. */
export const ROUND_RADIUS_M = BODY_SIZE / 2 / PX_PER_METRE;

/**
 * How the answer's friction turns a moving round body on a surface (see `Move`). Friction f along the surface's unit u
 * acts at the contact point, so it spins the body at -f/(k·m·r) rad/s², clockwise on screen.
 */
function spinOf(scene: Scene, answer: Analysis, body: Body): Move["spin"] {
  const surface = isRound(body) ? scene.surfaces.find(({ id }) => id === body.surfaceId) : undefined;
  const friction = surface && answer.forces.find((force) => force.bodyId === body.id && force.type === "friction" && force.magnitude > 1e-9);
  if (!surface || !friction || !(body.shape === "ball" || body.shape === "cylinder" || body.shape === "ring")) return undefined;
  if (friction.regime !== "kinetic") return "roll";
  const unit = slopeUnit(surface), angle = friction.angleDeg * Math.PI / 180;
  const along = friction.magnitude * (Math.cos(angle) * unit.x - Math.sin(angle) * unit.y);
  return -along / (ROLL_FACTOR[body.shape] * body.mass * ROUND_RADIUS_M) * 180 / Math.PI;
}

/** The answer's moving bodies, each with its own acceleration (and a round one with how it turns; in a fluid, what holds it back). */
export function movesOf(scene: Scene, answer: Analysis): Move[] {
  if (!answer.supported || answer.regime === "static") return [];
  const moves = answer.motion.flatMap((motion): Move[] => {
    const body = scene.bodies.find(({ id }) => id === motion.bodyId), acceleration = motion.acceleration ?? answer.acceleration;
    if (!body || acceleration <= 0) return [];
    const spin = spinOf(scene, answer, body);
    return [spin === undefined ? { body, directionDeg: motion.directionDeg, acceleration } : { body, directionDeg: motion.directionDeg, acceleration, spin }];
  });
  return inFluid(scene) && moves.length ? holdInFluid(scene, moves) : moves;
}

const heading = (directionDeg: number) => ({ x: Math.cos(directionDeg * Math.PI / 180), y: -Math.sin(directionDeg * Math.PI / 180) });

/** The world shift of a move `t` seconds from rest: ½·a·t² (or its travel in a fluid, see `travelAt`), along its track when it has one. */
export function moveShift(scene: Scene, move: Move, t: number) {
  const distance = (move.fluid ? travelAt(move, t).x : 0.5 * move.acceleration * t * t) * PX_PER_METRE, direction = heading(move.directionDeg), surface = supportSurface(scene, move.body);
  if (!surface) return { x: direction.x * distance, y: direction.y * distance };
  const unit = slopeUnit(surface), along = direction.x * unit.x + direction.y * unit.y;
  return { x: unit.x * along * distance, y: unit.y * along * distance };
}

/**
 * Seconds until the first thing that stops the run, at most RUN_SECONDS (FLUID_RUN_SECONDS in a fluid): a body reaching
 * a surface's end, a pulley, the fall room or the travel cap; a block catching up with the next one on its surface; a
 * block on another reaching the edge of the block under it (its centre over the edge). Every body stops then, so the
 * frame stays one moment in time.
 */
export function runEnd(scene: Scene, moves: Move[], arrowBelow: Record<string, number> = {}) {
  if (moves.some((move) => move.fluid)) return fluidRunEnd(scene, moves, arrowBelow);
  const reach = (distance: number, acceleration: number) => acceleration > 0 ? Math.sqrt(2 * Math.max(0, distance) / (acceleration * PX_PER_METRE)) : Infinity;
  // Signed acceleration along the body's track (its surface, or its base's surface).
  const along = (body: Body) => {
    const move = moves.find((item) => item.body.id === body.id), surface = supportSurface(scene, body);
    if (!move || !surface) return 0;
    const unit = slopeUnit(surface), direction = heading(move.directionDeg);
    return move.acceleration * (direction.x * unit.x + direction.y * unit.y);
  };
  let end = RUN_SECONDS;
  for (const move of moves) if (!move.body.onBodyId) {
    // A body dropped onto the ground falls all the way down to it, however far that is.
    const room = allowedDistance(scene, move.body, move.directionDeg, arrowBelow[move.body.id] ?? 0);
    end = Math.min(end, reach(landing(scene, move.body, move.directionDeg) === null ? Math.min(TRAVEL_CAP, room) : room, move.acceleration));
  }
  for (const surface of scene.surfaces) {
    const on = scene.bodies.filter((body) => body.surfaceId === surface.id).sort((first, second) => first.s - second.s);
    for (let index = 0; index + 1 < on.length; index++) {
      const behind = on[index], ahead = on[index + 1], closing = along(behind) - along(ahead);
      if (closing > 0.01) end = Math.min(end, reach((ahead.s - behind.s) * surface.length - BODY_SIZE, closing));
    }
  }
  for (const top of scene.bodies) {
    const base = baseOf(scene, top);
    if (!base) continue;
    const slip = along(top) - along(base);
    if (Math.abs(slip) > 0.01) end = Math.min(end, reach(BODY_SIZE / 2 - top.s * Math.sign(slip), Math.abs(slip)));
  }
  return Math.max(0, end);
}

/**
 * The first time in [0, `limit`] seconds that `travel(t)` reaches `target`, or Infinity: stepped through in small steps,
 * then narrowed down by halving, so a travel that slows (in a fluid) or turns back is still read right.
 */
function reachBy(travel: (t: number) => number, target: number, limit: number) {
  if (target <= 0) return 0;
  const steps = 1200;
  let before = 0;
  for (let index = 1; index <= steps; index++) {
    const now = limit * index / steps;
    if (travel(now) < target) { before = now; continue; }
    let low = before, high = now;
    for (let halving = 0; halving < 40; halving++) { const middle = (low + high) / 2; if (travel(middle) >= target) high = middle; else low = middle; }
    return high;
  }
  return Infinity;
}

/** `runEnd` for a run in a fluid, where each group's travel follows `travelAt` instead of ½·a·t². */
function fluidRunEnd(scene: Scene, moves: Move[], arrowBelow: Record<string, number>) {
  // Signed travel along the body's track (its surface, or its base's surface), in world units, `t` seconds in.
  const factor = (body: Body) => {
    const move = moves.find((item) => item.body.id === body.id), surface = supportSurface(scene, body);
    if (!move || !surface) return 0;
    const unit = slopeUnit(surface), direction = heading(move.directionDeg);
    return direction.x * unit.x + direction.y * unit.y;
  };
  const alongAt = (body: Body, t: number) => { const move = moves.find((item) => item.body.id === body.id); return move ? travelAt(move, t).x * PX_PER_METRE * factor(body) : 0; };
  const startAlong = (body: Body) => { const move = moves.find((item) => item.body.id === body.id); return move ? move.acceleration * factor(body) : 0; };
  let end = FLUID_RUN_SECONDS;
  for (const move of moves) if (!move.body.onBodyId) {
    const room = allowedDistance(scene, move.body, move.directionDeg, arrowBelow[move.body.id] ?? 0);
    end = Math.min(end, reachBy((t) => travelAt(move, t).x * PX_PER_METRE, landing(scene, move.body, move.directionDeg) === null ? Math.min(TRAVEL_CAP, room) : room, end));
  }
  const holdOf = (body: Body) => moves.find((item) => item.body.id === body.id)?.fluid;
  for (const surface of scene.surfaces) {
    const on = scene.bodies.filter((body) => body.surfaceId === surface.id).sort((first, second) => first.s - second.s);
    for (let index = 0; index + 1 < on.length; index++) {
      const behind = on[index], ahead = on[index + 1], gap = (ahead.s - behind.s) * surface.length - BODY_SIZE;
      // Closing from the start, or (held back differently) catching up later; a group moving as one keeps its gaps.
      const apart = (holdOf(behind) ?? holdOf(ahead)) !== undefined && holdOf(behind) !== holdOf(ahead);
      if (startAlong(behind) - startAlong(ahead) > 0.01 || (apart && gap > 0)) end = Math.min(end, reachBy((t) => alongAt(behind, t) - alongAt(ahead, t), gap, end));
    }
  }
  for (const top of scene.bodies) {
    const base = baseOf(scene, top);
    if (!base) continue;
    const slip = startAlong(top) - startAlong(base);
    if (Math.abs(slip) > 0.01) end = Math.min(end, reachBy((t) => (alongAt(top, t) - alongAt(base, t)) * Math.sign(slip), BODY_SIZE / 2 - top.s * Math.sign(slip), end));
  }
  return Math.max(0, end);
}

/**
 * How far a pulley with mass has turned: its rim runs with the rope over it, so it turns by the rope's run over its
 * radius, the way the rope enters it from the rope's first block. The rope runs with a side the answer keeps taut (one
 * side of a rope over a pulley with mass can go slack on its own); without an answer both sides count as taut.
 */
function pulleyTurn(scene: Scene, pulley: Pulley, shift: (body: Body) => { x: number; y: number }, answer?: Analysis): Pulley {
  const rope = scene.ropes.find(({ pulleyId }) => pulleyId === pulley.id), path = rope && ropeDrawingPath(scene, rope);
  const from = rope && scene.bodies.find(({ id }) => id === rope.fromBodyId), to = rope && scene.bodies.find(({ id }) => id === rope.toBodyId);
  if (!rope || !path || !from || !to) return pulley;
  const taut = (body: Body) => !answer || answer.forces.some((force) => force.type === "tension" && force.bodyId === body.id && force.exertedBy === rope.id && force.magnitude > 1e-9);
  // How far a block has moved toward the wheel, along the rope from its end to where the rope meets the wheel.
  const toward = (body: Body, end: { x: number; y: number }, onWheel: { x: number; y: number }) => {
    const own = shift(body);
    return Math.hypot(own.x, own.y) * Math.sign(own.x * (onWheel.x - end.x) + own.y * (onWheel.y - end.y));
  };
  const run = taut(from) ? toward(from, path.start, path.entry) : taut(to) ? -toward(to, path.end, path.exit) : 0;
  const rim = { x: path.entry.x - pulley.x, y: path.entry.y - pulley.y }, along = { x: path.entry.x - path.start.x, y: path.entry.y - path.start.y };
  const way = Math.sign(rim.x * along.y - rim.y * along.x) || 1;
  return { ...pulley, turnDeg: way * run / path.radius * 180 / Math.PI };
}

/**
 * The scene `t` seconds into a uniform run (t past `runEnd` holds the end frame). A block on another moves with its base
 * plus its own slip along the base's top face; one the answer leaves at rest keeps its ground place while its base slides.
 * A round body that turns carries `turnDeg`, how far it has turned, for the drawing only, and so does a pulley with mass;
 * a rope to a post carries its `length` at the start, so it sags once its block comes closer to the post.
 */
export function runSceneAt(scene: Scene, moves: Move[], t: number, end: number, answer?: Analysis): Scene {
  if (!moves.length) return scene;
  const time = Math.max(0, Math.min(end, t));
  const shift = (body: Body) => { const move = moves.find((item) => item.body.id === body.id); return move ? moveShift(scene, move, time) : { x: 0, y: 0 }; };
  const bodies = scene.bodies.map((body) => {
    const base = baseOf(scene, body), surface = supportSurface(scene, body);
    if (base && surface) {
      const own = shift(body), under = shift(base), unit = slopeUnit(surface);
      return { ...body, s: body.s + (own.x - under.x) * unit.x + (own.y - under.y) * unit.y };
    }
    const move = moves.find((item) => item.body.id === body.id);
    if (!move) return body;
    const own = shift(body);
    if (surface) {
      const unit = slopeUnit(surface), s = Math.max(0, Math.min(1, body.s + (own.x * unit.x + own.y * unit.y) / surface.length));
      // Rolling turns it by the arc it rolled (its travel along the surface over its radius); slipping, by ½·α·t².
      if (move.spin === undefined) return { ...body, s };
      const turnDeg = move.spin === "roll" ? (s - body.s) * surface.length / (BODY_SIZE / 2) * 180 / Math.PI : 0.5 * move.spin * time * time;
      return { ...body, s, turnDeg };
    }
    return { ...body, x: body.x + own.x, y: body.y + own.y };
  });
  const tethers = scene.tethers.map((tether) => { const layout = tetherGeometry(scene, tether); return layout ? { ...tether, length: layout.length } : tether; });
  if (!scene.pulleys.some(isHeavy)) return { ...scene, bodies, tethers };
  return { ...scene, bodies, tethers, pulleys: scene.pulleys.map((pulley) => isHeavy(pulley) ? pulleyTurn(scene, pulley, shift, answer) : pulley) };
}
