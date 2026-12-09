import { create } from "zustand";
import type { Analysis, StudentForce } from "../analyze/api";
import { PX_PER_METRE, baseOf, bodyNoun, isWall, supportSurface } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import { CHECK_ANGLE_DEG, angleGap } from "./aim";
import { isAcceleration } from "./acceleration";

/** A vector in the physical frame: x to the right, y up (the frame of every force angle). */
export type Vec = { x: number; y: number };

/** How far, in metres, the block that travels furthest goes in a play. */
export const PLAY_REACH_METRES = 3;
export const PLAY_MAX_SECONDS = 1.6;
export const PLAY_MIN_SECONDS = 0.6;
/** Below this acceleration (m/s²) a block counts as staying where it is. */
export const STILL = 0.05;

const polar = (size: number, angleDeg: number): Vec => {
  const angle = angleDeg * Math.PI / 180;
  return { x: size * Math.cos(angle), y: size * Math.sin(angle) };
};
const length = (v: Vec) => Math.hypot(v.x, v.y);

/**
 * The size an arrow of the student's is played with: theirs when they typed one, else the real force of the same kind on
 * that block (so only its direction is the student's), else, for a force the real block does not feel, its weight.
 */
export function playedSize(force: StudentForce, body: Body, reference: Analysis, g: number) {
  if (force.magnitude !== undefined && Number.isFinite(force.magnitude)) return Math.max(0, force.magnitude);
  // The reference force from the same agent first (a block's normal from the floor, not from the block on it).
  const same = reference.forces.filter((item) => item.bodyId === force.bodyId && item.type === force.type), agent = same.filter((item) => item.exertedBy === force.exertedBy);
  if (agent.length) return Math.max(...agent.map(({ magnitude }) => magnitude));
  if (same.length) return Math.max(...same.map(({ magnitude }) => magnitude));
  return body.mass * g;
}


/**
 * The direction an arrow of the student's is played with: the real force's, when Check would call the arrow right (within
 * CHECK_ANGLE_DEG of the real force of its kind on that block, the same agent's first), so an arrow a finger left a few
 * degrees off plays as the right one Check said it is; else the student's own.
 */
export function playedAngle(force: StudentForce, reference: Analysis) {
  const same = reference.forces.filter((item) => item.bodyId === force.bodyId && item.type === force.type), agent = same.filter((item) => item.exertedBy === force.exertedBy);
  const near = (agent.length ? agent : same).filter((item) => angleGap(item.angleDeg, force.angleDeg) <= CHECK_ANGLE_DEG);
  return near.length ? near.reduce((a, b) => angleGap(b.angleDeg, force.angleDeg) < angleGap(a.angleDeg, force.angleDeg) ? b : a).angleDeg : force.angleDeg;
}

export type PlayedBody = {
  bodyId: string;
  label: string;
  /** What the sentences call it: block (when unset), ball, cylinder or ring. */
  noun?: string;
  /** The acceleration the student's forces give the block, taken literally (no surface or rope holds it). */
  mine: Vec;
  /** The block's real acceleration, from the solver. */
  real: Vec;
  /** The sum of the student's forces on the block, in N. */
  net: Vec;
  /** For a block resting on a surface: the surface's outward normal, and what to call the surface. */
  surface?: { normal: Vec; word: string };
};

export type PlayPlan = { bodies: PlayedBody[]; seconds: number; verdict: string; matches: boolean };

/** What the student's forces would do to each block, beside what really happens, and one sentence comparing them. */
export function planPlay(scene: Scene, forces: StudentForce[], reference: Analysis): PlayPlan {
  const bodies = scene.bodies.map((body) => {
    // The student's `a` is what they say the forces do, not one of them: the play shows what the forces do.
    const net = forces.filter((force) => force.bodyId === body.id && !isAcceleration(force)).reduce<Vec>((sum, force) => {
      const part = polar(playedSize(force, body, reference, scene.g), playedAngle(force, reference));
      return { x: sum.x + part.x, y: sum.y + part.y };
    }, { x: 0, y: 0 });
    const motion = reference.regime === "moving" ? reference.motion.find(({ bodyId }) => bodyId === body.id) : undefined;
    const real = motion ? polar(motion.acceleration ?? reference.acceleration, motion.directionDeg) : { x: 0, y: 0 };
    const mine = body.mass > 0 ? { x: net.x / body.mass, y: net.y / body.mass } : { x: 0, y: 0 };
    // A block on another rests on that block's top face, which runs along the surface under it.
    const rest = supportSurface(scene, body), base = baseOf(scene, body);
    const surface = rest && { normal: polar(1, rest.angleDeg + 90), word: base ? `block ${base.label}` : isWall(rest) ? "the wall" : rest.angleDeg !== 0 ? "the slope" : "the floor" };
    return { bodyId: body.id, label: body.label, noun: bodyNoun(body), mine, real, net, ...(surface ? { surface } : {}) };
  });
  const fastest = Math.max(0, ...bodies.flatMap(({ mine, real }) => [length(mine), length(real)]));
  // s = ½at² reaches PLAY_REACH_METRES at the end of the play, within the time bounds.
  const seconds = fastest < STILL ? PLAY_MAX_SECONDS : Math.max(PLAY_MIN_SECONDS, Math.min(PLAY_MAX_SECONDS, Math.sqrt(2 * PLAY_REACH_METRES / fastest)));
  const { verdict, matches } = judge(bodies);
  return { bodies, seconds, verdict, matches };
}

/** Whether the student's acceleration is close enough to the real one: within 10% of it, and 0.3 m/s² at least. */
export function agrees(mine: Vec, real: Vec) {
  return length({ x: mine.x - real.x, y: mine.y - real.y }) <= Math.max(0.3, 0.1 * length(real));
}

function judge(bodies: PlayedBody[]): { verdict: string; matches: boolean } {
  const many = bodies.length > 1, noun = (body: PlayedBody) => body.noun ?? "block";
  // "the blocks" when every body is a block, else "the bodies"; one body by what it is.
  const all = many ? bodies.every((body) => noun(body) === "block") ? "the blocks" : "the bodies" : bodies.length ? `the ${noun(bodies[0])}` : "the block";
  const off = bodies.filter(({ mine, real }) => !agrees(mine, real));
  if (!off.length) {
    const still = bodies.every(({ real }) => length(real) < STILL);
    return { matches: true, verdict: still
      ? `Your forces balance, and so do the real ones: ${all} ${many ? "stay" : "stays"} at rest.`
      : `Your forces move ${all} just as the real ones do.` };
  }
  // The block whose played motion is furthest from the real one says what to look at.
  const worst = off.reduce((a, b) => length({ x: b.mine.x - b.real.x, y: b.mine.y - b.real.y }) > length({ x: a.mine.x - a.real.x, y: a.mine.y - a.real.y }) ? b : a);
  const name = many ? `${noun(worst)} ${worst.label}` : `the ${noun(worst)}`;
  const mine = length(worst.mine), real = length(worst.real);
  if (real < STILL) return { matches: false, verdict: `Your forces would move ${name}, but the real forces hold it still.` };
  if (mine < STILL) return { matches: false, verdict: `Your forces cancel out on ${name}, but the real one speeds up.` };
  // A block on a surface moves along it: the student's forces taking it into the surface or off it say the most.
  if (worst.surface) {
    const across = worst.mine.x * worst.surface.normal.x + worst.mine.y * worst.surface.normal.y, room = Math.max(0.3, 0.1 * real);
    if (across < -room) return { matches: false, verdict: `Your forces push ${name} into ${worst.surface.word}, but the real one moves along it.` };
    if (across > room) return { matches: false, verdict: `Your forces lift ${name} off ${worst.surface.word}, but the real one stays on it.` };
  }
  const cos = (worst.mine.x * worst.real.x + worst.mine.y * worst.real.y) / (mine * real);
  if (cos < Math.cos(25 * Math.PI / 180)) return { matches: false, verdict: `Your forces send ${name} another way than the real one goes.` };
  return { matches: false, verdict: `Your forces move ${name} the right way, but ${mine > real ? "faster" : "slower"} than the real one.` };
}

/** How far a block has gone `t` seconds into the play, from rest, in world units (y grows downward on the canvas). */
export function playedShift(accel: Vec, t: number) {
  const metres = 0.5 * t * t;
  return { dx: accel.x * metres * PX_PER_METRE, dy: -accel.y * metres * PX_PER_METRE };
}

type PlayState = {
  plan: PlayPlan | null;
  /** Seconds into the play shown on the canvas; the end frame stays until the forces or the scene change. */
  t: number;
  playing: boolean;
  /** Play was pressed before a check: it starts as soon as the check's reference arrives. */
  waiting: boolean;
  show: (plan: PlayPlan) => void;
  at: (t: number, playing: boolean) => void;
  wait: () => void;
  clear: () => void;
};

export const usePlayForces = create<PlayState>((set) => ({
  plan: null,
  t: 0,
  playing: false,
  waiting: false,
  show: (plan) => set({ plan, t: 0, playing: true, waiting: false }),
  // A frame from a play the student has since cleared (by editing a force) is dropped.
  at: (t, playing) => set((state) => state.plan ? { t, playing } : {}),
  wait: () => set({ waiting: true }),
  clear: () => set({ plan: null, t: 0, playing: false, waiting: false }),
}));
