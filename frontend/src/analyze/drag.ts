import { slopeUnit, supportSurface } from "../scene/geometry";
import { dragTerms, inFluid } from "../scene/fluids";
import type { Scene } from "../scene/types";
import type { Analysis, Force } from "./api";
import { FLUID_RUN_SECONDS, movesOf, travelAt, type Move } from "./displacement";
import { physicsRun } from "./physics";

/**
 * A run in a fluid that Analyze plays from the AI's own answer (not one the physics engine plays, nor a spring run):
 * its moving bodies, each held back by its group's drag (see `travelAt`), or null when nothing moves or there is no
 * fluid. The physics engine works its fluid out step by step instead.
 */
export function fluidRunOf(scene: Scene, answer: Analysis): Move[] | null {
  if (!inFluid(scene) || !answer.supported || answer.regime === "static" || scene.springs.length || physicsRun(scene)) return null;
  const moves = movesOf(scene, answer).filter((move) => move.fluid);
  return moves.length ? moves : null;
}

/** The way a move goes, in degrees (counterclockwise from the right, y up): along its track when it has one. */
function travelDeg(scene: Scene, move: Move) {
  const angle = move.directionDeg * Math.PI / 180, direction = { x: Math.cos(angle), y: -Math.sin(angle) }, surface = supportSurface(scene, move.body);
  if (!surface) return move.directionDeg;
  const unit = slopeUnit(surface), sign = direction.x * unit.x + direction.y * unit.y < 0 ? -1 : 1;
  return (Math.atan2(-unit.y * sign, unit.x * sign) * 180 / Math.PI + 360) % 360;
}

/** World length of a fluid run's largest force: every arrow of the run shares this one scale, as a spring run's do. */
const FLUID_ARROW_MAX = 96;

/**
 * The answer as it is `t` seconds into a fluid run. The fluid drags each moving body back against the way it goes with
 * b v + c v², from nothing at the release; its group's acceleration falls with it (see `travelAt`). What ties a body to
 * the others in its group takes up the change, so each body's forces still add up to m·a: a rope's tension, the push of
 * a block it is pushed along with, the grip of the block it rides on, or a rolling body's friction. Every arrow of the
 * run shares one scale, so the drag visibly grows toward what it balances. Null when the run is not a fluid run.
 */
export function fluidAnswerAt(scene: Scene, answer: Analysis, t: number): (Analysis & { newtonLength: number }) | null {
  const moves = fluidRunOf(scene, answer);
  if (!moves) return null;
  const at = (time: number) => {
    const moving = new Set(moves.map((move) => move.body.id));
    const forces: Force[] = answer.forces.filter((force) => !(force.type === "drag" && moving.has(force.bodyId))).map((force) => ({ ...force }));
    const own = new Map<string, number>();
    for (const move of moves) {
      const { v, a } = travelAt(move, time), { b, c } = dragTerms(scene, move.body), drag = b * v + c * v * v, way = travelDeg(scene, move);
      own.set(move.body.id, a);
      // The change along the way it goes that the force tying it to its group takes up.
      const change = move.body.mass * (a - move.acceleration) + drag;
      const ties = (force: Force) => force.bodyId === move.body.id && (force.type === "tension"
        || ((force.type === "normal" || force.type === "friction") && scene.bodies.some(({ id }) => id === force.exertedBy))
        || (force.type === "friction" && move.spin === "roll"));
      const tie = forces.find((force) => force.bodyId === move.body.id && force.type === "tension") ?? forces.find(ties);
      if (tie && Math.abs(change) > 1e-12) {
        const along = Math.cos((tie.angleDeg - way) * Math.PI / 180);
        if (Math.abs(along) > 0.2) {
          const next = tie.magnitude + change / along;
          tie.magnitude = Math.abs(next) < 1e-9 ? 0 : Math.abs(next);
          if (next < 0) tie.angleDeg = (tie.angleDeg + 180) % 360;
        }
      }
      if (drag > 1e-9) forces.push({ bodyId: move.body.id, type: "drag", magnitude: drag, angleDeg: (way + 180) % 360, exertedBy: "fluid", regime: null });
    }
    const motion = answer.motion.map((item) => own.has(item.bodyId) ? { ...item, acceleration: own.get(item.bodyId)! } : item);
    const first = motion.find((item) => own.has(item.bodyId));
    return { ...answer, forces, motion, acceleration: first ? first.acceleration ?? answer.acceleration : answer.acceleration };
  };
  const now = at(t);
  // The largest force anywhere in the run sets the scale: the drag grows to its largest at the end.
  const largest = Math.max(1e-9, ...[0, 0.5, 1, 2, 4, FLUID_RUN_SECONDS].flatMap((time) => at(time).forces.map(({ magnitude }) => magnitude)));
  return { ...now, newtonLength: FLUID_ARROW_MAX / largest };
}
