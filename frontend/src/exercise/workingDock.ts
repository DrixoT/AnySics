import { GUTTER } from "../canvas/Feedback";
import { rectDistance as boxDistance } from "../analyze/labels";
import type { Point } from "./flagLayout";

export type Rect = { x: number; y: number; width: number; height: number };

const rectDistance = (point: Point, rect: Rect) => boxDistance({ ...point, width: 0, height: 0 }, rect);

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
