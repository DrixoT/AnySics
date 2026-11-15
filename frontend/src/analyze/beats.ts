import type { Analysis } from "./api";
import { RUN_SECONDS } from "./displacement";

/** Beat timing in ms; the motion beat lasts the answer's travel time (`travel` seconds, real time). */
export function beats(answer: Analysis, travel = RUN_SECONDS) {
  const bodies = new Set(answer.forces.map(({ bodyId }) => bodyId)).size;
  const arrows = 400 + Math.max(0, bodies - 1) * 80;
  return { arrows: 400, stagger: 80, arrowsEnd: arrows, bar: 500, barStart: arrows, motion: answer.motion.length ? travel * 1000 : 0, motionStart: arrows + 500 };
}

export function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
