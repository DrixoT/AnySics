import { overlaps } from "./beats";

export type LabelRect = { x: number; y: number; width: number; height: number };

export function placeLabel(candidates: LabelRect[], occupied: LabelRect[]) {
  return candidates.find((candidate) => !occupied.some((item) => overlaps(candidate, item))) ?? candidates[0];
}

export function alignedForceLabel(end: { x: number; y: number }, width: number, height: number): LabelRect {
  return { x: end.x - width, y: end.y - height / 2, width, height };
}
