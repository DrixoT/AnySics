import { BODY_SIZE, PX_PER_METRE, slopeUnit, springClamp } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";

/** The longest a spring run plays, in seconds: a frictionless spring would swing forever. */
export const SPRING_RUN_MAX = 6;

/** One half-swing: from rest at `from` (metres along the surface's up-slope direction) about `centre`, lasting π/ω. */
export type Swing = { start: number; from: number; centre: number };

/**
 * A released block on a spring, read from the AI's own answer: it sets off at the stated `a` in the stated direction,
 * so the first half-swing is centred at q = a·m/k (`x_eq = x0 + a0·m/k`) with ω = √(k/m). Each later half-swing is
 * centred so the AI's kinetic friction opposes it, which shrinks every swing by 2f/k, until the spring's pull at a
 * turning point no longer beats the AI's μsN. A wrong `a` shows as a wrong centre. `q` is metres along the surface
 * (up the slope), from the release; `direction` is +1 when the block sets off up the slope.
 */
export function springRun(scene: Scene, answer: Analysis) {
  const motion = answer.motion[0], spring = motion && scene.springs.find(({ bodyId }) => bodyId === motion.bodyId);
  const body = spring && scene.bodies.find(({ id }) => id === spring.bodyId), surface = body && scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!answer.supported || answer.regime === "static" || !spring || !body || !surface || !(answer.acceleration > 0) || !(spring.k > 0) || !(body.mass > 0)) return null;
  const k = spring.k, m = body.mass, omega = Math.sqrt(k / m), half = Math.PI / omega;
  const angle = motion.directionDeg * Math.PI / 180, slope = slopeUnit(surface);
  const direction = Math.cos(angle) * slope.x - Math.sin(angle) * slope.y >= 0 ? 1 : -1;
  const kinetic = answer.forces.find((force) => force.bodyId === body.id && force.type === "friction")?.magnitude ?? 0;
  const holds = Math.max(0, answer.maxStaticFriction);
  // The pull along the slope at q, before friction, is drive0 - k·q; at release it must equal m·a + f in the travel direction.
  const drive0 = direction * (m * answer.acceleration + kinetic);
  const swings: Swing[] = [];
  let q = 0, heading = direction, t = 0;
  while (t < SPRING_RUN_MAX && swings.length < 64) {
    const centre = (drive0 - heading * kinetic) / k, next = 2 * centre - q;
    if ((next - q) * heading <= 1e-9) break;
    swings.push({ start: t, from: q, centre });
    q = next; t += half;
    const pull = drive0 - k * q;
    if (Math.abs(pull) <= holds + 1e-9) break;
    heading = pull > 0 ? 1 : -1;
  }
  return { body, spring, surface, direction, omega, half, swings, rest: q, duration: Math.min(SPRING_RUN_MAX, t) };
}

export type SpringRun = NonNullable<ReturnType<typeof springRun>>;

/** Where the block is (`q`, metres up the slope from release) and how fast it goes (`v`, m/s up the slope) at `t` seconds. */
export function springState(run: SpringRun, t: number) {
  const time = Math.max(0, Math.min(run.duration, t));
  const swing = [...run.swings].reverse().find(({ start }) => start <= time);
  if (!swing || time >= run.swings.length * run.half) return { q: run.rest, v: 0 };
  const phase = run.omega * (time - swing.start), amplitude = swing.from - swing.centre;
  return { q: swing.centre + amplitude * Math.cos(phase), v: -amplitude * run.omega * Math.sin(phase) };
}

/** Distance and speed along the direction the block set off in: what the x(t) and v(t) graphs plot. */
export function springKinematics(run: SpringRun, t: number) {
  const { q, v } = springState(run, t);
  return { x: q * run.direction + 0, v: v * run.direction + 0 };
}

/**
 * The scene at `t` seconds of the run. ponytail: the pose is clamped to the surface and the spring's shortest length,
 * with no bounce off the post or the surface end; model a collision if a scene ever swings that far.
 */
export function springSceneAt(scene: Scene, run: SpringRun, t: number): Scene {
  const { q } = springState(run, t), { body, surface } = run, edge = BODY_SIZE / 2 / surface.length;
  const s = springClamp(scene, body, Math.max(edge, Math.min(1 - edge, body.s + q * PX_PER_METRE / surface.length)));
  return { ...scene, bodies: scene.bodies.map((item) => item.id === body.id ? { ...item, s } : item) };
}

/** Seconds of the first turning point: the run's widest reach from the release (every later swing is narrower). */
export const firstTurn = (run: SpringRun) => Math.min(run.duration, run.half);
