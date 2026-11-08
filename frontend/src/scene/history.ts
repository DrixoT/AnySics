import { create } from "zustand";
import type { StudentForce } from "../analyze/api";
import type { Scene } from "./types";
import { useSceneStore } from "./store";

const LIMIT = 50, GESTURE_MS = 600;

type Snapshot = Scene | StudentForce[];
type History = { build: Scene[]; exercise: StudentForce[][]; buildFuture: Scene[]; exerciseFuture: StudentForce[][]; gesture: boolean };
export const useHistory = create<History>(() => ({ build: [], exercise: [], buildFuture: [], exerciseFuture: [], gesture: false }));

/** A pointer gesture (drag, scrub) is in progress. The camera holds its frame until it ends. */
export function beginGesture() { useHistory.setState({ gesture: true }); }
export function endGesture() { useHistory.setState({ gesture: false }); }

let restoring = false, lastBuild = 0, lastExercise = 0;

useSceneStore.subscribe((state, previous) => {
  if (restoring) return;
  const now = Date.now();
  if (state.scene !== previous.scene) {
    if (now - lastBuild > GESTURE_MS) useHistory.setState(({ build }) => ({ build: [...build, previous.scene].slice(-LIMIT) }));
    useHistory.setState({ buildFuture: [] });
    lastBuild = now;
  }
  if (state.studentForces !== previous.studentForces && (state.studentForces.length || previous.studentForces.length)) {
    if (now - lastExercise > GESTURE_MS) useHistory.setState(({ exercise }) => ({ exercise: [...exercise, previous.studentForces].slice(-LIMIT) }));
    useHistory.setState({ exerciseFuture: [] });
    lastExercise = now;
  }
});

function apply(mode: "build" | "exercise", snapshot: Snapshot) {
  restoring = true;
  if (mode === "build") useSceneStore.getState().applySceneSnapshot(snapshot as Scene);
  else useSceneStore.getState().applyForcesSnapshot(snapshot as StudentForce[]);
  restoring = false;
  lastBuild = lastExercise = 0;
}

function current(mode: "build" | "exercise"): Snapshot {
  const state = useSceneStore.getState();
  return mode === "build" ? state.scene : state.studentForces;
}

export function undo(mode: "build" | "exercise") {
  const futureKey = mode === "build" ? "buildFuture" : "exerciseFuture", past = useHistory.getState()[mode] as Snapshot[];
  if (!past.length) return;
  const future = useHistory.getState()[futureKey] as Snapshot[];
  useHistory.setState({ [mode]: past.slice(0, -1), [futureKey]: [...future, current(mode)].slice(-LIMIT) } as Partial<History>);
  apply(mode, past[past.length - 1]);
}

export function redo(mode: "build" | "exercise") {
  const futureKey = mode === "build" ? "buildFuture" : "exerciseFuture", future = useHistory.getState()[futureKey] as Snapshot[];
  if (!future.length) return;
  const past = useHistory.getState()[mode] as Snapshot[];
  useHistory.setState({ [futureKey]: future.slice(0, -1), [mode]: [...past, current(mode)].slice(-LIMIT) } as Partial<History>);
  apply(mode, future[future.length - 1]);
}
