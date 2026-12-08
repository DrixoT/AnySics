import { create } from "zustand";
import { ApiError, describe, friendlyError, type DescribeNote, type Drawing } from "../analyze/api";
import { useKeyAccess } from "../app/keyAccess";
import { logEvent } from "../events";
import { upgradeScene, useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";

/**
 * Describe: the student types the situation, the AI sketches it and the backend lays it out, and the scene replaces
 * the board (one undo step brings the old one back). The notes say what the AI assumed, left out or simplified, each
 * pointing at the element it is about so the student can check it and fix it on the diagram.
 */
type DescribeState = {
  open: boolean;
  /** Sketch is on: the board is the page the student draws on (it shares the status and error line with the box). */
  sketching: boolean;
  /** A drawing just turned into the board: its ink is fading out over the scene built under it. */
  inkFading: boolean;
  text: string;
  status: "idle" | "sending" | "error";
  /** The line under the text: why the last description could not be drawn, or what went wrong. */
  error: string;
  notes: DescribeNote[];
  /** The described scene the notes belong to, and the epoch it was loaded in. */
  notesScene: Scene | null;
  notesEpoch: number | null;
  dismissed: boolean;
  setOpen: (open: boolean) => void;
  setSketching: (sketching: boolean) => void;
  setText: (text: string) => void;
  dismissNotes: () => void;
};

export const useDescribe = create<DescribeState>((set) => ({
  open: false, sketching: false, inkFading: false, text: "", status: "idle", error: "", notes: [], notesScene: null, notesEpoch: null, dismissed: false,
  setOpen: (open) => set((state) => ({ open, sketching: open ? false : state.sketching, error: open ? state.error : "", status: state.status === "error" ? "idle" : state.status })),
  setSketching: (sketching) => {
    // The board becomes the page: nothing on it stays selected or half placed.
    if (sketching) useSceneStore.setState({ selectionId: null, tool: null });
    set((state) => ({ sketching, inkFading: false, open: sketching ? false : state.open, error: "", status: state.status === "error" ? "idle" : state.status }));
  },
  setText: (text) => set((state) => ({ text, ...(state.status === "error" ? { status: "idle" as const, error: "" } : {}) })),
  dismissNotes: () => set({ dismissed: true }),
}));

/** The longest description the backend takes. */
export const MAX_TEXT = 2000;

let controller: AbortController | null = null;

/** Send the text in the box; on success the described scene replaces the board and the box closes. */
export async function sendDescription() {
  const { text, status } = useDescribe.getState(), trimmed = text.trim();
  if (!trimmed || status === "sending") return;
  if (trimmed.length > MAX_TEXT) { useDescribe.setState({ status: "error", error: `Keep the description under ${MAX_TEXT} characters.` }); return; }
  await submit(trimmed, undefined, sendDescription);
}

/**
 * Send a drawing made on the board, with its caption; on success the board it gives replaces the board (one undo step),
 * built where each element was drawn with the camera kept still, and Sketch closes. A drawing never changes the board:
 * it is a situation of its own.
 */
export async function sendDrawing(drawing: Drawing, caption: string) {
  if (useDescribe.getState().status === "sending") return;
  const trimmed = caption.trim();
  if (trimmed.length > MAX_TEXT) { useDescribe.setState({ status: "error", error: `Keep the caption under ${MAX_TEXT} characters.` }); return; }
  await submit(trimmed, drawing, () => { void sendDrawing(drawing, caption); });
}

async function submit(trimmed: string, drawing: Drawing | undefined, retry: () => unknown) {
  const source = drawing ? "drawing" : "text";
  controller?.abort();
  const mine = controller = new AbortController(), started = performance.now();
  useDescribe.setState({ status: "sending", error: "" });
  const board = useSceneStore.getState().scene, empty = !board.bodies.length && !board.surfaces.length && !board.pulleys.length;
  const facts = drawing ? { source, chars: trimmed.length, strokes: drawing.strokes.length } : { source, chars: trimmed.length };
  try {
    const result = await describe(trimmed, empty || drawing ? null : board, mine.signal, drawing);
    if (mine !== controller) return;
    const scene = result.drawable && result.scene ? upgradeScene(result.scene) : null;
    if (!scene) {
      useDescribe.setState({ status: "error", error: result.reason || (drawing ? "AnySics couldn't read that drawing, so draw it another way." : "AnySics couldn't draw that, so describe it another way.") });
      logEvent("describe", { ...facts, drawable: false, ms: Math.round(performance.now() - started) });
      return;
    }
    useSceneStore.getState().loadScene(scene, undefined, !!drawing);
    useDescribe.setState({
      status: "idle", error: "", open: false, sketching: false, notes: result.notes, dismissed: false, inkFading: !!drawing,
      notesScene: useSceneStore.getState().scene, notesEpoch: useSceneStore.getState().sceneEpoch,
    });
    logEvent("describe", { ...facts, drawable: true, startsFrom: result.startsFrom, notes: result.notes.length, ms: Math.round(performance.now() - started) });
  } catch (cause) {
    if (mine !== controller) return;
    if (mine.signal.aborted) { useDescribe.setState({ status: "idle", error: "" }); return; }
    useDescribe.setState({ status: "error", error: friendlyError(cause, "describe") });
    logEvent("describe", { ...facts, error: cause instanceof ApiError ? cause.status : "network" });
    // No key yet, or one Anthropic refused: the key dialog opens, and the same request goes again once one is accepted.
    if (cause instanceof ApiError && cause.status === 401) useKeyAccess.getState().ask(() => { void retry(); }, cause.detail);
  } finally {
    if (mine === controller) controller = null;
  }
}

/** Stop waiting for the AI: the board stays as it is. */
export function stopDescription() {
  controller?.abort();
}

/**
 * The notes to show: those of the described scene while the board still comes from it (edited or not, but no preset or
 * other description since, and the description not undone) and the card was not closed.
 */
export function visibleNotes(state: Pick<DescribeState, "notes" | "notesScene" | "notesEpoch" | "dismissed">, scene: Scene, sceneEpoch: number, history: Scene[]) {
  if (state.dismissed || !state.notesScene || state.notesEpoch !== sceneEpoch) return [];
  return scene === state.notesScene || history.includes(state.notesScene) ? state.notes : [];
}
