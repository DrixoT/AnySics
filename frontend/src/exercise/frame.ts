import type { StudentForce } from "../analyze/api";
import { bodyNoun, bodyPose, isWall, supportSurface } from "../scene/geometry";
import type { StudentFrame } from "../scene/store";
import type { Scene } from "../scene/types";
import { aimTargets, angleGap } from "./aim";
import { applicationPoints, atCentre, toWorld, type ApplicationPoint, type Point } from "./points";

const norm = (deg: number) => { const turned = ((deg % 360) + 360) % 360; return Math.round(turned * 1e6) / 1e6 % 360; };
/** A line through the scene as the axes' x: the way along it that points right (straight up for a vertical one). */
const rightward = (deg: number) => { const way = norm(deg); return Math.cos(way * Math.PI / 180) < -1e-9 ? norm(way + 180) : way; };

/**
 * Where the app puts the axes when the student has not moved them: x along the surface most bodies rest on (a slope's
 * line, pointing right; a textbook resolves an incline that way), level when as many or more rest on level ground or
 * the bodies hang, and the origin at the centre of the first body resting along that x (else the first body).
 */
export function defaultFrame(scene: Scene): { deg: number; bodyId: string | null } {
  const votes = new Map<number, string[]>();
  for (const body of scene.bodies) {
    const surface = supportSurface(scene, body);
    if (!surface || isWall(surface)) continue;
    const deg = surface.pivot == null && Math.abs(surface.angleDeg % 180) > 1e-9 ? rightward(surface.angleDeg) : 0;
    votes.set(deg, [...votes.get(deg) ?? [], body.id]);
  }
  // One line with the most bodies on it wins; a tie (or no body resting anywhere) keeps the axes level.
  const most = Math.max(0, ...[...votes.values()].map((ids) => ids.length)), top = [...votes.entries()].filter(([, ids]) => ids.length === most);
  const deg = top.length === 1 ? top[0][0] : 0;
  return { deg, bodyId: votes.get(deg)?.[0] ?? scene.bodies[0]?.id ?? null };
}

/** The axes the scene is solved on, the student's turn and origin over the app's: x at `deg`, from `origin` (on a body), at `point` (world). */
export type Frame = { deg: number; origin: { bodyId: string; at?: Point }; point: Point; placed: { deg: boolean; origin: boolean } };

export function frameOf(scene: Scene, frame: StudentFrame): Frame | null {
  const fallback = defaultFrame(scene), owner = frame.origin && scene.bodies.find(({ id }) => id === frame.origin!.bodyId);
  const origin = owner ? frame.origin! : fallback.bodyId ? { bodyId: fallback.bodyId } : null;
  const body = origin && scene.bodies.find(({ id }) => id === origin.bodyId);
  if (!origin || !body) return null;
  return { deg: frame.deg ?? fallback.deg, origin, point: toWorld(bodyPose(scene, body), origin.at ?? { x: 0, y: 0 }), placed: { deg: frame.deg === undefined, origin: !owner } };
}

/** Every body's x axis for the working and the worked solution: the one set of axes, the same for all. */
export function frameAxes(scene: Scene, frame: StudentFrame): Record<string, number> {
  const deg = frameOf(scene, frame)?.deg ?? 0;
  return Object.fromEntries(scene.bodies.map((body) => [body.id, deg]));
}

/** The directions the axes' x snaps to while turned: the scene's lines (straight, its surfaces, ropes and pushes), each both ways. */
export function frameTargets(scene: Scene): number[] {
  const targets: number[] = [0, 90, 180, 270];
  for (const body of scene.bodies) for (const deg of aimTargets(scene, body)) if (!targets.some((target) => angleGap(target, deg) < 0.01)) targets.push(deg);
  return targets.sort((a, b) => a - b);
}

/** Every body's application points, as places the origin can sit, body by body. */
export function originPoints(scene: Scene): { bodyId: string; point: ApplicationPoint }[] {
  return scene.bodies.flatMap((body) => applicationPoints(scene, body).map((point) => ({ bodyId: body.id, point })));
}

/** How the origin reads in a sentence: "at the centre of block A", "where block A touches the surface", "where the rope is tied, on block B". */
export function originName(scene: Scene, frame: Frame) {
  const body = scene.bodies.find(({ id }) => id === frame.origin.bodyId), name = body ? `${bodyNoun(body)} ${body.label}` : "the body";
  if (atCentre(frame.origin.at)) return `at the centre of ${name}`;
  const point = body && applicationPoints(scene, body).find(({ at }) => Math.hypot(at.x - frame.origin.at!.x, at.y - frame.origin.at!.y) < 0.5);
  if (!point) return `on ${name}`;
  return /\bit\b/.test(point.name) ? point.name.replace(/\bit\b/, name) : `${point.name}, on ${name}`;
}

/** The moment a force's arrow is marked with: out of the page (it turns its body counter-clockwise about the origin), into it, or none. */
export type Moment = NonNullable<StudentForce["moment"]>;
/** How far, in world units, a force's line may pass from the origin and still count as through it (about 2° off on a block). */
export const THROUGH = 1.5;

/**
 * The moment of a force about the axes' origin, from where it acts (its point, else its body's centre) and the way it
 * points: z of r × F, out of the page when it turns counter-clockwise, none when its line passes through the origin.
 */
export function momentOf(scene: Scene, force: StudentForce, frame: Frame): Moment | null {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  const at = toWorld(bodyPose(scene, body), atCentre(force.at) ? { x: 0, y: 0 } : force.at!), r = { x: at.x - frame.point.x, y: frame.point.y - at.y };
  const way = force.angleDeg * Math.PI / 180, torque = r.x * Math.sin(way) - r.y * Math.cos(way);
  return Math.abs(torque) <= THROUGH ? "none" : torque > 0 ? "out" : "in";
}
