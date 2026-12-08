import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { overlaps } from "./beats";
import { arrowBelowByBody, type LabelRect } from "./labels";
import { PX_PER_METRE, RUN_SECONDS, accelerationOf, movesOf, runEnd, travelAt } from "./displacement";
import { springKinematics, springLaneSpeed, springRun } from "./oscillation";
import { physicsMotion, physicsRun } from "./physics";

export { PX_PER_METRE, RUN_SECONDS };

/** Animation progress (for `sceneAt`) at `t` seconds; past 1 only for a spring run, which lasts longer than RUN_SECONDS. */
export const progressAt = (t: number) => Math.max(0, t / RUN_SECONDS);

/** Uniform acceleration from rest: x = ½·a·t² in metres and v = a·t in m/s, from the AI's stated `a`. */
export function kinematics(acceleration: number, t: number) {
  return { x: 0.5 * acceleration * t * t, v: acceleration * t };
}

/**
 * Where the answer puts a moving body (`bodyId`, else its first) `t` seconds into the motion: `x` in metres along the
 * way it set off, `v` in m/s the same way, at its own acceleration; for a block on a spring, `x` is the spring's
 * stretch (as in Build) and `v = dx/dt`. Uniform acceleration for most scenes, the spring's oscillation for a block on
 * a spring, and in a fluid the travel its drag allows (see `travelAt`). The bodies, the thumb and both graphs all read
 * this one function.
 */
export function motionAt(scene: Scene, answer: Analysis, t: number, bodyId?: string) {
  // A run the physics engine plays: the distance its lead body has gone along its path and its speed (a pendulum's along its arc).
  const physics = physicsRun(scene);
  if (physics) return physicsMotion(scene, physics, t, bodyId);
  const run = springRun(scene, answer);
  if (run) return springKinematics(run, t);
  const held = fluidMove(scene, answer, bodyId);
  if (held) { const { x, v } = travelAt(held, t); return { x, v }; }
  return kinematics(accelerationOf(answer, bodyId), t);
}

/** The body's move (`bodyId`, else the answer's first moving body) when a fluid holds it back, else null. */
function fluidMove(scene: Scene, answer: Analysis, bodyId?: string) {
  const id = bodyId ?? answer.motion[0]?.bodyId, move = id === undefined ? undefined : movesOf(scene, answer).find((item) => item.body.id === id);
  return move?.fluid ? move : null;
}

/** Speed along the way the body set off at `t`: the `v` arrow's lane (for uniform acceleration it is `v` itself). */
export function laneSpeedAt(scene: Scene, answer: Analysis, t: number, bodyId?: string) {
  const physics = physicsRun(scene);
  if (physics) return physicsMotion(scene, physics, t, bodyId).v;
  const run = springRun(scene, answer);
  if (run) return springLaneSpeed(run, t);
  const held = fluidMove(scene, answer, bodyId);
  return held ? travelAt(held, t).v : kinematics(accelerationOf(answer, bodyId), t).v;
}

/** Seconds the answer's bodies move before their clamped travel stops them (at most the run), 0 when nothing moves. */
export function travelTime(scene: Scene, answer: Analysis, scale = 1) {
  if (!answer.supported) return 0;
  // The physics engine's run lasts until everything settles (a car that keeps going, until it has landed), whatever the
  // answer says sets off at the release.
  const physics = physicsRun(scene);
  if (physics) return Math.ceil(physics.duration * 100 - 1e-9) / 100;
  if (answer.regime === "static" || !answer.motion.length) return 0;
  const run = springRun(scene, answer);
  // Rounded up, so the last hundredth on the thumb shows the block at rest.
  if (run) return Math.ceil(run.duration * 100 - 1e-9) / 100;
  const moves = movesOf(scene, answer);
  if (!moves.length) return 0;
  // Floored to the 0.01 s the thumb reads, so the end values on the graphs follow from the shown numbers.
  return Math.floor(runEnd(scene, moves, arrowBelowByBody(scene, answer, scale)) * 100 + 1e-9) / 100;
}

/** Time as the thumb shows it: to 0.01 s. */
export const roundTime = (t: number) => Math.round(t * 100) / 100;

/** The smallest box holding both, for something that slides from `a` to `b` over the run. */
export const union = (a: LabelRect, b: LabelRect): LabelRect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

const MARGIN = 16, GAP = 12, ACTION = 56, ACTION_BOTTOM = 24;
/**
 * Screen px at the bottom of the canvas that Analyze keeps for its action row (the primary button and the time track
 * on one baseline, with 16px above them). The camera frames the scene above it, falling bodies stop above it, and no
 * label, gauge or hint enters it.
 */
export const ACTION_BAND = ACTION_BOTTOM + ACTION + 16;
/** The band as a canvas rect. */
export const actionBand = (canvas: { width: number; height: number }): LabelRect => ({ x: 0, y: canvas.height - ACTION_BAND, width: canvas.width, height: ACTION_BAND });
/** Width of the time thumb chip (`t = 1.20 s`). */
export const THUMB_WIDTH = 100;
/** Most travel the thumb gets: over four thumb widths. */
export const TRACK_TRAVEL = 368;


/**
 * The time track, in canvas px: inside the action band, on the primary action's baseline, right beside it, so time
 * runs away from the replay button. It takes as much of the row as it can, up to TRACK_TRAVEL of thumb travel.
 */
export function trackPlacement({ canvas }: { canvas: { width: number; height: number } }) {
  const width = Math.min(THUMB_WIDTH + TRACK_TRAVEL, canvas.width / 2 - ACTION / 2 - GAP - MARGIN);
  return { x: canvas.width / 2 + ACTION / 2 + GAP, y: canvas.height - ACTION_BOTTOM - ACTION, width, height: ACTION };
}

export const GRAPH_SIZE = { width: 216, height: 188 };

/** The linked x(t) and v(t) card, in canvas px: the first canvas corner clear of `avoid` (top right first), or none, so it never covers the scene. */
export function graphPlacement({ canvas, avoid = [] }: { canvas: { width: number; height: number }; avoid?: LabelRect[] }) {
  const { width, height } = GRAPH_SIZE, right = canvas.width - MARGIN - width, bottom = canvas.height - ACTION_BAND - height;
  return [
    { x: right, y: MARGIN, width, height },
    { x: MARGIN, y: MARGIN, width, height },
    { x: right, y: bottom, width, height },
    { x: MARGIN, y: bottom, width, height },
  ].find((rect) => rect.y >= MARGIN && !avoid.some((item) => overlaps(rect, item))) ?? null;
}
