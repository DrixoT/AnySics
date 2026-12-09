import { create } from "zustand";
import type { Drawing } from "../analyze/api";

/**
 * Sketch's page is the board itself: the pen strokes and typed labels the student puts down, in world units as the
 * scene is, so they stay where they were drawn when the view moves, and the board the AI gives can be built right
 * under them. They are kept while Sketch is closed, so a drawing can be fixed and sent again. The ink is drawn the
 * same way on screen (in the theme's ink) and in the image sent to the AI (black on white).
 */
export type Point = [number, number];
/** A typed value or name: where its text starts (the middle of its left edge) and its font size, in world units. */
export type Label = { x: number; y: number; text: string; size: number };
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

/**
 * Whether a finger draws in Sketch. Off by default, so the Pencil draws and fingers move the board (and a palm resting
 * on the glass draws nothing); a mouse and a pen always draw. Remembered on this device.
 */
const FINGER_KEY = "anysics.sketch.finger";
const fingerSaved = () => { try { return localStorage.getItem(FINGER_KEY) === "1"; } catch { return false; } };
export const useFingerDraws = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: fingerSaved(),
  set: (on) => { try { localStorage.setItem(FINGER_KEY, on ? "1" : "0"); } catch { /* not kept */ } set({ on }); },
}));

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

/** A point is kept only once the pen has moved at least this far (screen px) from the last one. */
const STEP = 2;

/** The stroke with the points closer than `step` to the last kept one dropped, and the pen's last point kept. */
export function thin(points: Point[], step = STEP): Point[] {
  if (points.length < 3) return points.map(([x, y]) => [round(x), round(y)]);
  const out: Point[] = [[round(points[0][0]), round(points[0][1])]];
  for (const [x, y] of points.slice(1, -1)) {
    const [lx, ly] = out[out.length - 1];
    if (Math.hypot(x - lx, y - ly) >= step) out.push([round(x), round(y)]);
  }
  const [x, y] = points[points.length - 1];
  out.push([round(x), round(y)]);
  return out;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The pen's width and a label's font size on screen, in px, whatever the zoom. */
export const PEN_WIDTH = 3;
export const LABEL_FONT = 18;
export const FONT_FAMILY = `"Geist Variable", system-ui, sans-serif`;
/** The longest side of the image sent to the AI. */
export const MAX_IMAGE_SIDE = 1568;
/** Free space around the drawing in the image, in screen px. */
const MARGIN = 24;

/** Where the page is drawn: the world point (x, y) lands on (x * scale + x0, y * scale + y0) in the context's pixels. */
export type View = { scale: number; x0: number; y0: number };

/** Draw the page into a 2D context, the pen `pen` context pixels wide. */
export function paint(context: CanvasRenderingContext2D, strokes: Point[][], labels: Label[], ink: string, view: View, pen = PEN_WIDTH) {
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.x0, view.y0);
  context.strokeStyle = ink;
  context.fillStyle = ink;
  context.lineWidth = pen / view.scale;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    context.beginPath();
    context.moveTo(stroke[0][0], stroke[0][1]);
    for (const [x, y] of stroke.slice(1)) context.lineTo(x, y);
    if (stroke.length === 1) context.lineTo(stroke[0][0] + 0.1, stroke[0][1]);
    context.stroke();
  }
  context.textBaseline = "middle";
  for (const label of labels) {
    context.font = `${label.size}px ${FONT_FAMILY}`;
    context.fillText(label.text, label.x, label.y);
  }
  context.restore();
}

/**
 * The drawing as the AI sees it: black on white, cropped to what was drawn (with a margin), at the size it has on
 * screen (`zoom` screen px per world unit) or smaller, so that no side is longer than MAX_IMAGE_SIDE. The strokes and
 * labels go along in the image's pixels, and the frame says where the image sits on the board: its pixel (x, y) is the
 * world point (left + x / scale, top + y / scale). `measure` gives a label's width in world units.
 */
export function toDrawing(strokes: Point[][], labels: Label[], measure: (label: Label) => number, zoom = 1,
  makeCanvas = () => document.createElement("canvas")): Drawing & { labels: { x: number; y: number; text: string }[] } {
  const xs: number[] = [], ys: number[] = [];
  for (const stroke of strokes) for (const [x, y] of stroke) { xs.push(x); ys.push(y); }
  for (const label of labels) { xs.push(label.x, label.x + measure(label)); ys.push(label.y - label.size / 2, label.y + label.size / 2); }
  const margin = MARGIN / zoom, least = 64 / zoom;
  const left = (xs.length ? Math.min(...xs) : 0) - margin, top = (ys.length ? Math.min(...ys) : 0) - margin;
  const width = Math.max(least, (xs.length ? Math.max(...xs) : 0) + margin - left), height = Math.max(least, (ys.length ? Math.max(...ys) : 0) + margin - top);
  const scale = Math.min(zoom, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = makeCanvas();
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    paint(context, strokes, labels, "#000000", { scale, x0: -left * scale, y0: -top * scale }, Math.max(1.5, PEN_WIDTH * scale / zoom));
  }
  const at = (x: number, y: number): Point => [round((x - left) * scale), round((y - top) * scale)];
  return {
    image: canvas.toDataURL("image/png"),
    strokes: strokes.map((stroke) => stroke.map(([x, y]) => at(x, y))),
    labels: labels.map((label) => { const [x, y] = at(label.x, label.y); return { x, y, text: label.text }; }),
    frame: { left, top, scale, width: canvas.width, height: canvas.height },
  };
}
