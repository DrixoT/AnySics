import { GUTTER } from "../canvas/Feedback";
import type { FlagArrow, FlagBody, Point } from "./flagLayout";

export type Rect = { x: number; y: number; width: number; height: number };
/** A drawn line the gizmo keeps off, in screen px: a stretch of rope, or a surface (`solid`: the ground under it is off too). */
export type Line = { from: Point; to: Point; solid?: boolean };

/** How far the gizmo's origin sits from its block's edge, on each screen axis. */
export const GIZMO_OFFSET = 30;
/** The room a gizmo needs around its origin: its 28px arrows and their x and y labels. */
export const GIZMO_RADIUS = 36;

/**
 * Lower-left first (the axes open toward the block like a corner frame), then lower-right, upper-left, upper-right;
 * then straight above, left, right and below, a little further out, for a block whose arrows take every corner.
 */
const CORNERS = [[-1, 1], [1, 1], [-1, -1], [1, -1], [0, -1.4], [-1.4, 0], [1.4, 0], [0, 1.4]] as const;

function segmentDistance(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

function bodyDistance(point: Point, body: FlagBody) {
  const rotation = body.rotationDeg * Math.PI / 180, dx = point.x - body.x, dy = point.y - body.y;
  const x = Math.abs(dx * Math.cos(rotation) + dy * Math.sin(rotation)), y = Math.abs(-dx * Math.sin(rotation) + dy * Math.cos(rotation));
  return Math.hypot(Math.max(0, x - body.halfSize), Math.max(0, y - body.halfSize));
}

/** Whether a point lies in the ground under a surface: below the line, within its horizontal span. */
function underneath(point: Point, line: Line) {
  const [left, right] = line.from.x < line.to.x ? [line.from, line.to] : [line.to, line.from];
  if (right.x - left.x < 1 || point.x < left.x || point.x > right.x) return false;
  return point.y > left.y + (right.y - left.y) * (point.x - left.x) / (right.x - left.x);
}

function rectDistance(point: Point, rect: Rect) {
  return Math.hypot(Math.max(0, rect.x - point.x, point.x - rect.x - rect.width), Math.max(0, rect.y - point.y, point.y - rect.y - rect.height));
}

/**
 * Where each body's axes gizmo sits, in screen px: beside its block at a corner or a side, the first one that stays
 * inside the canvas (16px gutter) and clear of every body, every student arrow, every rope, every surface and the ground
 * under it, the reserved
 * controls and the gizmos already placed. When no spot is free, the one with the fewest clashes, kept inside the canvas.
 */
export function gizmoSpots(bodies: FlagBody[], arrows: FlagArrow[], lines: Line[], reserved: Rect[], size: { width: number; height: number }): Record<string, Point> {
  const spots: Record<string, Point> = {}, low = GUTTER + GIZMO_RADIUS;
  const clamp = (point: Point) => ({ x: Math.max(low, Math.min(size.width - low, point.x)), y: Math.max(low, Math.min(size.height - low, point.y)) });
  for (const body of bodies) {
    const reach = body.halfSize + GIZMO_OFFSET;
    const clashes = (point: Point) => [
      point.x < low || point.y < low || point.x > size.width - low || point.y > size.height - low,
      ...bodies.map((other) => bodyDistance(point, other) < GIZMO_RADIUS - 8),
      ...arrows.map((arrow) => segmentDistance(point, arrow.start, arrow.tip) < GIZMO_RADIUS - 6),
      ...lines.map((line) => segmentDistance(point, line.from, line.to) < GIZMO_RADIUS || (!!line.solid && underneath(point, line))),
      ...reserved.map((rect) => rectDistance(point, rect) < GIZMO_RADIUS),
      ...Object.values(spots).map((other) => Math.hypot(point.x - other.x, point.y - other.y) < GIZMO_RADIUS * 2),
    ].filter(Boolean).length;
    const ranked = CORNERS.map(([sx, sy]) => ({ x: body.x + sx * reach, y: body.y + sy * reach })).map((point) => ({ point, count: clashes(point) }));
    const best = ranked.reduce((a, b) => b.count < a.count ? b : a);
    spots[body.id] = clamp(best.point);
  }
  return spots;
}

/** The working panel's width, and its height with and without the mini diagram. */
export const PANEL = { width: 320, full: 500, compact: 290 };

/**
 * Where the working panel docks, in screen px: top-right, else top-left under the undo and redo, first with its mini
 * diagram and then without it, taking the first that covers none of `boxes` (the bodies, their played copies and the
 * student's arrowheads, each a centre and a radius). When every dock covers one, the compact one at top-right.
 */
export function workingDock(boxes: (Point & { r: number })[], size: { width: number; height: number }): Rect & { compact: boolean } {
  const right = size.width - GUTTER - PANEL.width, left = GUTTER, belowHistory = GUTTER + 46 + 12;
  const docks = [false, true].flatMap((compact) => [{ x: right, y: GUTTER }, { x: left, y: belowHistory }].map((corner) => ({ ...corner, width: PANEL.width, height: compact ? PANEL.compact : PANEL.full, compact })));
  const fits = (dock: Rect) => dock.x >= GUTTER && dock.y + dock.height <= size.height - GUTTER && boxes.every((box) => rectDistance(box, dock) >= box.r + 8);
  return docks.find(fits) ?? docks[2];
}
