import { bodyPose } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { overlaps } from "./beats";
import { sceneAt, type LabelRect } from "./labels";
import { PX_PER_METRE, RUN_SECONDS } from "./displacement";

export { PX_PER_METRE, RUN_SECONDS };

/** Animation progress (for `sceneAt`) at `t` seconds. */
export const progressAt = (t: number) => Math.max(0, Math.min(1, t / RUN_SECONDS));

/** Uniform acceleration from rest: x = ½·a·t² in metres and v = a·t in m/s, from the AI's stated `a`. */
export function kinematics(acceleration: number, t: number) {
  return { x: 0.5 * acceleration * t * t, v: acceleration * t };
}

/** Seconds the answer's bodies move before their clamped travel stops them (at most the run), 0 when nothing moves. */
export function travelTime(scene: Scene, answer: Analysis, scale = 1) {
  if (!answer.supported || answer.regime === "static" || !answer.motion.length || !(answer.acceleration > 0)) return 0;
  const end = sceneAt(scene, answer, 1, scale);
  const distance = Math.max(0, ...answer.motion.map(({ bodyId }) => {
    const from = scene.bodies.find(({ id }) => id === bodyId), to = end.bodies.find(({ id }) => id === bodyId);
    if (!from || !to) return 0;
    const a = bodyPose(scene, from), b = bodyPose(end, to);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }));
  // Floored to the 0.01 s the thumb reads, so the end values on the graphs follow from the shown numbers.
  return Math.floor(Math.min(RUN_SECONDS, Math.sqrt(2 * distance / PX_PER_METRE / answer.acceleration)) * 100 + 1e-9) / 100;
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
export const THUMB_WIDTH = 88;
/** Most travel the thumb gets: over four thumb widths. */
export const TRACK_TRAVEL = 368;

const overlapArea = (rect: LabelRect, avoid: LabelRect[]) => avoid.reduce((sum, item) => sum + (overlaps(rect, item) ? (Math.min(rect.x + rect.width, item.x + item.width) - Math.max(rect.x, item.x)) * (Math.min(rect.y + rect.height, item.y + item.height) - Math.max(rect.y, item.y)) : 0), 0);
/** The first candidate touching nothing in `avoid`, else the one covering the least of it. */
const firstFree = <T extends LabelRect>(candidates: T[], avoid: LabelRect[]) =>
  candidates.find((rect) => !avoid.some((item) => overlaps(rect, item))) ?? candidates.reduce((best, rect) => overlapArea(rect, avoid) < overlapArea(best, avoid) ? rect : best);

/**
 * The time track, in canvas px: inside the action band, on the primary action's baseline, right beside it, so time
 * runs away from the replay button. It takes as much of the row as it can, up to TRACK_TRAVEL of thumb travel.
 */
export function trackPlacement({ canvas }: { canvas: { width: number; height: number } }) {
  const width = Math.min(THUMB_WIDTH + TRACK_TRAVEL, canvas.width / 2 - ACTION / 2 - GAP - MARGIN);
  return { x: canvas.width / 2 + ACTION / 2 + GAP, y: canvas.height - ACTION_BOTTOM - ACTION, width, height: ACTION };
}

export const GRAPH_SIZE = { width: 216, height: 192 };

/** The linked x(t) and v(t) card, in canvas px: the first canvas corner clear of `avoid` (top right first). */
export function graphPlacement({ canvas, avoid = [] }: { canvas: { width: number; height: number }; avoid?: LabelRect[] }) {
  const { width, height } = GRAPH_SIZE, right = canvas.width - MARGIN - width, bottom = canvas.height - ACTION_BAND - height;
  return firstFree([
    { x: right, y: MARGIN, width, height },
    { x: MARGIN, y: MARGIN, width, height },
    { x: right, y: bottom, width, height },
    { x: MARGIN, y: bottom, width, height },
  ], avoid);
}
