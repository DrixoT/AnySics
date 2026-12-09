import { bodyPose, supportSurface, tetherGeometry } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";

/** How far, in degrees, an arrow may point from the real force and still count as right: ANGLE_TOLERANCE_DEG in the backend's compare.py. */
export const CHECK_ANGLE_DEG = 10;

/**
 * How near, in degrees, a dragged arrowhead must come to a direction to snap onto it: Check's own tolerance, so an arrow
 * a finger leaves close enough to count as right lands exactly on its line.
 */
export const SNAP_DEG = CHECK_ANGLE_DEG;

const norm = (deg: number) => ((deg % 360) + 360) % 360;
/** The angle between two directions, 0 to 180. */
export const angleGap = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
/** A step on the canvas (y down) as a direction in degrees counter-clockwise from +x with y up, as forces are drawn. */
const direction = (dx: number, dy: number) => norm(Math.atan2(-dy, dx) * 180 / Math.PI);

/**
 * The directions a force arrow on `body` snaps to, in [0, 360): straight up, down, left and right; along and across
 * the surface the body rests on (a slope, a wall, a seesaw's plank) and the body's own sides (a pendulum's ball turns
 * toward its hook); along a rope tied to a post or hook; along each push on it; and along the way it already moves,
 * which its drag lies against. Each is a whole line, so both ways along it count. Ropes over a pulley run straight up
 * from a hanging body and along the surface from one that rests on it, so those lines are already there.
 */
export function aimTargets(scene: Scene, body: Body): number[] {
  const lines = [0, 90];
  const surface = supportSurface(scene, body);
  if (surface) lines.push(surface.angleDeg, surface.angleDeg + 90);
  const pose = bodyPose(scene, body);
  lines.push(-pose.rotationDeg, 90 - pose.rotationDeg);
  for (const tether of scene.tethers) {
    const layout = tether.bodyId === body.id ? tetherGeometry(scene, tether) : null;
    if (layout && Math.hypot(layout.along.x, layout.along.y) > 1e-9) lines.push(direction(layout.along.x, layout.along.y));
  }
  for (const push of scene.appliedForces) if (push.bodyId === body.id) lines.push(push.angleDeg);
  if (Math.hypot(body.vx ?? 0, body.vy ?? 0) > 1e-9) lines.push(Math.atan2(body.vy ?? 0, body.vx ?? 0) * 180 / Math.PI);
  const targets: number[] = [];
  for (const line of lines) for (const deg of [norm(line), norm(line + 180)]) {
    if (!targets.some((target) => angleGap(target, deg) < 0.01)) targets.push(Math.round(deg * 1e6) / 1e6);
  }
  return targets.sort((a, b) => a - b);
}

/** A dragged direction, snapped onto the nearest target within `tolerance` degrees; otherwise as it is. Both in [0, 360). */
export function snapAim(angleDeg: number, targets: number[], tolerance = SNAP_DEG) {
  let best: number | null = null, gap = tolerance;
  for (const target of targets) { const off = angleGap(angleDeg, target); if (off <= gap) { best = target; gap = off; } }
  return best ?? norm(angleDeg);
}

/** The target an arrow lies exactly along, if any. */
export function snappedTarget(angleDeg: number, targets: number[]) {
  return targets.find((target) => angleGap(angleDeg, target) < 1e-6) ?? null;
}

/**
 * One key step of `delta` degrees (counter-clockwise when positive) that stops on the first target it would pass, so
 * stepping by 5° still lands on a 37° slope; a step that ends right on a target lands there anyway.
 */
export function stepAim(angleDeg: number, delta: number, targets: number[]) {
  const from = norm(angleDeg);
  let stop: number | null = null, nearest = Infinity;
  for (const target of targets) {
    const ahead = delta > 0 ? norm(target - from) : norm(from - target);
    if (ahead > 1e-6 && ahead < Math.abs(delta) - 1e-6 && ahead < nearest) { nearest = ahead; stop = target; }
  }
  return stop ?? norm(from + delta);
}
