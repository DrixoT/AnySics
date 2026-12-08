import { BODY_SIZE, PX_PER_METRE, SPRING_MIN, isCar, signed, slopeUnit, postClamp, springGeometry } from "../scene/geometry";
import { isMoving } from "../scene/validate";
import type { Scene } from "../scene/types";
import type { Analysis, Force } from "./api";
import { FALL_ROOM, accelerationOf } from "./displacement";
import { fluidAnswerAt } from "./drag";

/** The longest a spring run plays, in seconds: a frictionless spring would swing forever. */
export const SPRING_RUN_MAX = 6;

/**
 * One swing: from rest at `from` (metres up the slope from release) about `centre`, for `length` seconds (π/ω, or less
 * where a limit stops it). The swing of a body let go already moving began before the release (`start` < 0).
 */
export type Swing = { start: number; from: number; centre: number; length: number };

/**
 * The answer for a body that already moves on a spring along its surface (a car pulling the spring), ready to play as a
 * spring run. Its forces may balance at the start (a car setting off at the spring's natural length): the AI then gives
 * regime "static" and no motion, as for any body that keeps its speed, yet the spring is about to slow it. Such an
 * answer gets the body's motion, the way it moves with a = 0, and regime "moving". Any other answer as it is.
 */
export function withSpringMotion(scene: Scene, answer: Analysis): Analysis {
  const spring = scene.springs[0], body = spring && spring.end !== "hook" ? scene.bodies.find(({ id }) => id === spring.bodyId) : undefined;
  if (!answer.supported || !body || body.surfaceId === null || !isMoving(body) || (answer.regime === "moving" && answer.motion.some(({ bodyId }) => bodyId === body.id))) return answer;
  const motion = { bodyId: body.id, directionDeg: (Math.atan2(body.vy ?? 0, body.vx ?? 0) * 180 / Math.PI + 360) % 360, acceleration: 0 };
  return answer.regime === "static" || !answer.motion.length ? { ...answer, regime: "moving", acceleration: 0, motion: [motion] } : { ...answer, motion: [...answer.motion, motion] };
}

/**
 * A block or car on a spring, read from the AI's own answer: at release it accelerates at the stated `a` in the stated
 * direction, so the first half-swing is centred at q = a·m/k (`x_eq = x0 + a0·m/k`) with ω = √(k/m). Let go from rest
 * it starts that swing at a turning point; let go already moving (a car pulling the spring), it passes q = 0 at its
 * starting speed v0, partway through a swing that began, unseen, at the turning point before: the swing's reach from its
 * centre is √(c² + (v0/ω)²). Each later half-swing is centred so the AI's kinetic friction opposes it, which shrinks
 * every swing by 2f/k, until the spring's pull at a turning point no longer beats the AI's μsN. A wrong `a` shows as a
 * wrong centre. A swing that would carry the body past the surface's end or squeeze the spring below its shortest
 * length ends the run where the body meets that limit. `q` is metres up the slope from the release; `direction` is +1
 * when the answer's motion points up the slope (the way the body sets off from rest). A block hung from a hook swings
 * straight up and down (`q` metres up) with no friction, so its run lasts SPRING_RUN_MAX.
 */
export function springRun(scene: Scene, answer: Analysis) {
  const spring = scene.springs[0], motion = spring && answer.motion.find(({ bodyId }) => bodyId === spring.bodyId);
  const body = motion && scene.bodies.find(({ id }) => id === spring.bodyId), hook = spring?.end === "hook";
  const surface = body && !hook ? scene.surfaces.find(({ id }) => id === body.surfaceId) : undefined;
  const layout = spring && springGeometry(scene, spring), acceleration = body ? accelerationOf(answer, body.id) : 0;
  // The speed it is let go with, up the slope (m/s); a block under a hook starts from rest.
  const slope = surface ? slopeUnit(surface) : { x: 0, y: -1 }, v0 = body && surface ? (body.vx ?? 0) * slope.x - (body.vy ?? 0) * slope.y : 0, rolling = Math.abs(v0) > 1e-9;
  if (!answer.supported || answer.regime === "static" || !spring || !motion || !body || !(hook || surface) || !layout || !(acceleration > 0 || (rolling && acceleration === 0)) || !(spring.k > 0) || !(body.mass > 0)) return null;
  const k = spring.k, m = body.mass, omega = Math.sqrt(k / m), half = Math.PI / omega;
  const angle = motion.directionDeg * Math.PI / 180;
  const direction = Math.cos(angle) * slope.x - Math.sin(angle) * slope.y >= 0 ? 1 : -1;
  const kinetic = surface ? answer.forces.find((force) => force.bodyId === body.id && force.type === "friction")?.magnitude ?? 0 : 0;
  const holds = surface ? Math.max(0, answer.maxStaticFriction) : 0;
  // The way it moves at release: its own speed's, or from rest the way the answer sets it off.
  const going = rolling ? Math.sign(v0) : direction;
  // The pull along the slope at q, before friction, is drive0 - k·q; at release it must equal m·a in the answer's
  // direction plus the kinetic friction against the way it moves.
  const drive0 = direction * m * acceleration + going * kinetic;
  // Where the block can go, in q: the surface's ends and the spring's shortest length; under a hook, the spring's
  // shortest length above and the fall room below.
  const edge = surface ? BODY_SIZE / 2 / surface.length : 0, toQ = (s: number) => (s - body.s) * (surface?.length ?? 0) / PX_PER_METRE;
  const low = surface ? toQ(Math.max(edge, postClamp(scene, body, 0))) : -(FALL_ROOM - BODY_SIZE / 2) / PX_PER_METRE;
  const high = surface ? toQ(Math.min(1 - edge, postClamp(scene, body, 1))) : Math.max(0, layout.length - SPRING_MIN) / PX_PER_METRE;
  const swings: Swing[] = [];
  let q = 0, heading = going, t = 0, stopped = false, settled = false;
  if (rolling) {
    // Already moving: the swing under way began at rest `reach` behind its centre, `before` seconds ahead of the release.
    const centre = (drive0 - heading * kinetic) / k, reach = Math.hypot(centre, v0 / omega);
    const before = Math.atan2(Math.abs(v0) / omega, heading * centre) / omega;
    q = centre - heading * reach; t = -before;
  }
  while (t < SPRING_RUN_MAX && swings.length < 64) {
    const centre = (drive0 - heading * kinetic) / k, next = 2 * centre - q;
    if ((next - q) * heading <= 1e-9) { settled = true; break; }
    const limit = next > high ? high : next < low ? low : null;
    if (limit !== null) {
      // Stopped at the limit: the swing ends when cos(ω·τ) brings it there.
      const length = Math.acos(Math.max(-1, Math.min(1, (limit - centre) / (q - centre)))) / omega;
      swings.push({ start: t, from: q, centre, length });
      q = limit; t += length; stopped = settled = true;
      break;
    }
    swings.push({ start: t, from: q, centre, length: half });
    q = next; t += half;
    const pull = drive0 - k * q;
    if (Math.abs(pull) <= holds + 1e-9) { settled = true; break; }
    heading = pull > 0 ? 1 : -1;
  }
  return { body, spring, surface, direction, omega, half, swings, rest: q, stopped, settled, duration: Math.max(0, Math.min(SPRING_RUN_MAX, t)), k, m, kinetic, holds, drive0, x0: layout.x, sign: layout.sign, theta: surface ? surface.angleDeg : 90 };
}

export type SpringRun = NonNullable<ReturnType<typeof springRun>>;

/** The swing under way at `t` seconds, or null once the block rests. A run cut off by the cap never came to rest, so its last swing still stands at the end. */
const swingAt = (run: SpringRun, t: number) => run.swings.find(({ start, length }) => t >= start && t < start + length) ?? (run.settled ? null : run.swings[run.swings.length - 1] ?? null);

/** Where the block is (`q`, metres up the slope from release) and how fast it goes (`v`, m/s up the slope) at `t` seconds. */
export function springState(run: SpringRun, t: number) {
  const time = Math.max(0, Math.min(run.duration, t)), swing = swingAt(run, time);
  if (!swing) return { q: run.rest, v: 0 };
  const phase = run.omega * (time - swing.start), amplitude = swing.from - swing.centre;
  return { q: swing.centre + amplitude * Math.cos(phase), v: -amplitude * run.omega * Math.sin(phase) };
}

/** The spring's stretch `x` (metres from its natural length, positive stretched) and `v = dx/dt`: what x(t), v(t), the slider and the tick read. */
export function springKinematics(run: SpringRun, t: number) {
  const { q, v } = springState(run, t);
  return { x: run.x0 + run.sign * q + 0, v: run.sign * v + 0 };
}

/** Speed along the way the block set off: what the `v` arrow's lane measures. */
export const springLaneSpeed = (run: SpringRun, t: number) => springState(run, t).v * run.direction;

/**
 * The AI's forces as they are at `t`, in the answer's order: the spring force is the AI's release value changed by k
 * times the displacement since release, toward the natural length (zero at the tick, flipping past it); friction is
 * the AI's kinetic value against the swing under way (at a turning point, against the swing about to start, so the
 * arrows always add up to m·a), and static at the final rest, balancing the pull up to μsN. N and mg do not change.
 * `a` is the acceleration up the slope; `aStretch` is d²x/dt² in the stretch's sign.
 */
export function springForcesAt(run: SpringRun, answer: Analysis, t: number) {
  const { q } = springState(run, t), swing = swingAt(run, Math.max(0, Math.min(run.duration, t)));
  const along = (force: Force) => force.magnitude * Math.cos((force.angleDeg - run.theta) * Math.PI / 180);
  // A spring released at its natural length has no force in the answer yet: it starts from zero.
  const released = answer.forces.find((force) => force.bodyId === run.body.id && force.type === "spring");
  const listed = released ? answer.forces : [...answer.forces, { bodyId: run.body.id, type: "spring" as const, magnitude: 0, angleDeg: run.theta, exertedBy: run.spring.id, regime: null }];
  const spring = (released ? along(released) : 0) - run.k * q, pull = run.drive0 - run.k * q;
  const heading = swing ? Math.sign(swing.centre - swing.from) : 0;
  const friction = swing ? -heading * run.kinetic : -Math.max(-run.holds, Math.min(run.holds, pull));
  const a = swing ? (pull + friction) / run.m : 0;
  const toward = (value: number) => value >= 0 ? run.theta : run.theta + 180;
  const forces = listed.map((force): Force => force.bodyId !== run.body.id ? force
    : force.type === "spring" ? { ...force, magnitude: Math.abs(spring) < 1e-9 ? 0 : Math.abs(spring), angleDeg: toward(spring) % 360 }
    : force.type === "friction" ? { ...force, magnitude: Math.abs(friction) < 1e-9 ? 0 : Math.abs(friction), angleDeg: toward(friction) % 360, regime: swing ? "kinetic" : "static" }
    : force);
  return { forces, a, aStretch: run.sign * a + 0, resting: !swing };
}

/**
 * The gauge and the feedback line at `t`: the pull along the surface before friction (spring, gravity's component and
 * any push, from the run model) against the AI's μsN, static at the final rest; the AI's own sentence at release and
 * while the block swings, and at rest one sentence on why it stopped, from the run's own numbers.
 */
export function springGaugeAt(run: SpringRun, answer: Analysis, t: number) {
  const { q } = springState(run, t), resting = !swingAt(run, Math.max(0, Math.min(run.duration, t)));
  // The track's full width: the largest pull at a point the body reaches, the release and every turning point after it.
  const reached = [0, ...run.swings.filter(({ start }) => start >= 0).map(({ from }) => from), run.rest];
  const pull = Math.abs(run.drive0 - run.k * q), full = Math.max(...reached.map((at) => Math.abs(run.drive0 - run.k * at)), pull);
  return { drive: pull, full, regime: resting ? "static" as const : "moving" as const, hint: resting ? stopSentence(run, answer) : answer.hint };
}

/** Why a spring run's block or car is still: under friction's limit, squeezed as short as the spring goes, or at the surface's end. */
export function stopSentence(run: SpringRun, answer: Analysis) {
  const x = run.x0 + run.sign * run.rest, at = `At x = ${signed(x)} m`, noun = isCar(run.body) ? "car" : "block";
  if (run.stopped) {
    const last = run.swings[run.swings.length - 1], towardPost = run.sign * (run.rest - last.from) < 0;
    if (towardPost) return `${at} the spring is squeezed as short as it goes, so the ${noun} stops.`;
    return run.surface ? `${at} the ${noun} reaches the end of the surface, so it stops.` : `${at} the block has dropped as far as the view goes, so the run stops.`;
  }
  const pull = Math.abs(run.drive0 - run.k * run.rest).toFixed(1), word = x < 0 ? "push" : "pull";
  const others = [...(run.theta > 0 ? ["gravity"] : []), ...(answer.forces.some((force) => force.bodyId === run.body.id && force.type === "applied") ? ["the hand"] : [])];
  const what = others.length ? `the ${pull} N ${word} of the spring and ${others.join(" and ")}` : `the spring's ${pull} N ${word}`;
  return `${at} ${what} is under friction's ${run.holds.toFixed(1)} N limit, so the ${noun} stops.`;
}

/** World length of a spring run's largest force: every arrow of the run shares this one scale. */
export const SPRING_ARROW_MAX = 96;

/** An answer as drawn at one instant; `newtonLength` (world units per newton) sets its arrows' scale when given. */
export type ShownAnalysis = Analysis & { newtonLength?: number };

/**
 * The answer as drawn at `t`: for a spring run, live forces, `acceleration` = d²x/dt², and one arrow scale for the
 * whole run (its largest force, at release or at a turning point, is SPRING_ARROW_MAX long), so Fs visibly grows,
 * shrinks and vanishes; for a run in a fluid, the drag as it grows and the acceleration it leaves (`fluidAnswerAt`);
 * the answer itself otherwise.
 */
export function answerAt(scene: Scene, answer: Analysis, t: number): ShownAnalysis {
  const run = springRun(scene, answer);
  if (!run) return fluidAnswerAt(scene, answer, t) ?? answer;
  const live = springForcesAt(run, answer, t);
  const largest = Math.max(...answer.forces.map(({ magnitude }) => magnitude), ...[0, ...run.swings.map(({ start }) => start), run.duration].flatMap((time) => springForcesAt(run, answer, time).forces.map(({ magnitude }) => magnitude)));
  return { ...answer, forces: live.forces, acceleration: live.aStretch, motion: answer.motion.map((item) => item.bodyId === run.body.id ? { ...item, acceleration: live.aStretch } : item), newtonLength: SPRING_ARROW_MAX / Math.max(1e-9, largest) };
}

/**
 * The answer at `t` as the free-body view sums it: its forces as `answerAt` draws them, and the body's `a` along the
 * way the answer's motion points (the view's ∥ axis), where `answerAt` gives d²x/dt² in the stretch's sign. The two
 * differ in sign when the body sets off toward a post at the surface's start or away from one at its end.
 */
export function freeBodyAnswerAt(scene: Scene, answer: Analysis, t: number): Analysis {
  const run = springRun(scene, answer);
  if (!run) return fluidAnswerAt(scene, answer, t) ?? answer;
  const shown = answerAt(scene, answer, t), a = springForcesAt(run, answer, t).a * run.direction + 0;
  return { ...shown, acceleration: a, motion: shown.motion.map((item) => item.bodyId === run.body.id ? { ...item, acceleration: a } : item) };
}

/**
 * The scene at `t` seconds of the run. The run already ends at the surface's end or the spring's shortest length,
 * so the clamp here only guards rounding.
 */
export function springSceneAt(scene: Scene, run: SpringRun, t: number): Scene {
  const { q } = springState(run, t), { body, surface } = run;
  if (!surface) return { ...scene, bodies: scene.bodies.map((item) => item.id === body.id ? { ...item, y: body.y - q * PX_PER_METRE } : item) };
  const edge = BODY_SIZE / 2 / surface.length;
  const s = postClamp(scene, body, Math.max(edge, Math.min(1 - edge, body.s + q * PX_PER_METRE / surface.length)));
  return { ...scene, bodies: scene.bodies.map((item) => item.id === body.id ? { ...item, s } : item) };
}

/** Seconds of the first turning point: the run's widest reach from the release (every later swing is narrower). */
export const firstTurn = (run: SpringRun) => Math.max(0, Math.min(run.duration, run.swings[0] ? run.swings[0].start + run.swings[0].length : 0));
