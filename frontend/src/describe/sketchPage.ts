import { create } from "zustand";
import type { Drawing } from "../analyze/api";

/**
 * The sketch pad's page: the pen strokes and typed labels the student put down, in page pixels (y down), kept while
 * the pad is closed so a drawing can be fixed and sent again. The page is drawn the same way on screen (in the theme's
 * ink) and in the image sent to the AI (black on white).
 */
export type Point = [number, number];
export type Label = { x: number; y: number; text: string };
type Mark = { kind: "stroke"; index: number } | { kind: "label"; index: number };

type SketchPadState = {
  strokes: Point[][];
  labels: Label[];
  /** What was put down, in order, so Undo takes back the last stroke or label. */
  order: Mark[];
  caption: string;
  addStroke: (stroke: Point[]) => void;
  addLabel: (label: Label) => void;
  undo: () => void;
  clear: () => void;
  setCaption: (caption: string) => void;
};

export const useSketchPad = create<SketchPadState>((set) => ({
  strokes: [], labels: [], order: [], caption: "",
  addStroke: (stroke) => set((state) => stroke.length < 2 ? state : { strokes: [...state.strokes, stroke], order: [...state.order, { kind: "stroke", index: state.strokes.length }] }),
  addLabel: (label) => set((state) => !label.text.trim() ? state : { labels: [...state.labels, { ...label, text: label.text.trim() }], order: [...state.order, { kind: "label", index: state.labels.length }] }),
  undo: () => set((state) => {
    const last = state.order.at(-1);
    if (!last) return state;
    return last.kind === "stroke"
      ? { strokes: state.strokes.slice(0, -1), order: state.order.slice(0, -1) }
      : { labels: state.labels.slice(0, -1), order: state.order.slice(0, -1) };
  }),
  clear: () => set({ strokes: [], labels: [], order: [] }),
  setCaption: (caption) => set({ caption }),
}));

/** A point is kept only once the pen has moved at least this far (page px) from the last one. */
const STEP = 2;

/** The stroke with the points closer than STEP to the last kept one dropped, and the pen's last point kept. */
export function thin(points: Point[]): Point[] {
  if (points.length < 3) return points.map(([x, y]) => [round(x), round(y)]);
  const out: Point[] = [[round(points[0][0]), round(points[0][1])]];
  for (const [x, y] of points.slice(1, -1)) {
    const [lx, ly] = out[out.length - 1];
    if (Math.hypot(x - lx, y - ly) >= STEP) out.push([round(x), round(y)]);
  }
  const [x, y] = points[points.length - 1];
  out.push([round(x), round(y)]);
  return out;
}

const round = (value: number) => Math.round(value * 10) / 10;

export const PEN_WIDTH = 3;
export const LABEL_FONT = 18;
/** The longest side of the image sent to the AI (larger images are scaled down by the API anyway). */
export const MAX_IMAGE_SIDE = 1568;

/** Draw the page into a 2D context: `scale` maps page px to the context's px. */
export function paint(context: CanvasRenderingContext2D, strokes: Point[][], labels: Label[], ink: string, scale = 1) {
  context.save();
  context.scale(scale, scale);
  context.strokeStyle = ink;
  context.fillStyle = ink;
  context.lineWidth = PEN_WIDTH;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    context.beginPath();
    context.moveTo(stroke[0][0], stroke[0][1]);
    for (const [x, y] of stroke.slice(1)) context.lineTo(x, y);
    if (stroke.length === 1) context.lineTo(stroke[0][0] + 0.1, stroke[0][1]);
    context.stroke();
  }
  context.font = `${LABEL_FONT}px "Geist Variable", system-ui, sans-serif`;
  context.textBaseline = "middle";
  for (const label of labels) context.fillText(label.text, label.x, label.y);
  context.restore();
}

/**
 * The page as the AI sees it: black on white, cropped to what was drawn (with a margin) so the drawing fills the
 * image, at most MAX_IMAGE_SIDE px on a side. The strokes and labels go along in the same cropped coordinates.
 */
export function toDrawing(strokes: Point[][], labels: Label[], measure: (text: string) => number, makeCanvas = () => document.createElement("canvas")): Drawing & { labels: Label[] } {
  const xs: number[] = [], ys: number[] = [];
  for (const stroke of strokes) for (const [x, y] of stroke) { xs.push(x); ys.push(y); }
  for (const label of labels) { xs.push(label.x, label.x + measure(label.text)); ys.push(label.y - LABEL_FONT / 2, label.y + LABEL_FONT / 2); }
  const margin = 24;
  const left = (xs.length ? Math.min(...xs) : 0) - margin, top = (ys.length ? Math.min(...ys) : 0) - margin;
  const width = Math.max(64, (xs.length ? Math.max(...xs) : 0) + margin - left), height = Math.max(64, (ys.length ? Math.max(...ys) : 0) + margin - top);
  const moved = strokes.map((stroke) => stroke.map(([x, y]) => [round(x - left), round(y - top)] as Point));
  const placed = labels.map((label) => ({ ...label, x: round(label.x - left), y: round(label.y - top) }));
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = makeCanvas();
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    paint(context, moved, placed, "#000000", scale);
  }
  return { image: canvas.toDataURL("image/png"), strokes: moved, labels: placed };
}
