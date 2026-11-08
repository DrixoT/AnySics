import { create } from "zustand";
import type { StudentForce } from "../analyze/api";
import type { Scene } from "./types";
import { editGesture, useSceneStore } from "./store";
import { logEvent } from "../events";

const LIMIT = 50;

type Snapshot = Scene | StudentForce[];
type History = { build: Scene[]; exercise: StudentForce[][]; buildFuture: Scene[]; exerciseFuture: StudentForce[][]; gesture: boolean };
export const useHistory = create<History>(() => ({ build: [], exercise: [], buildFuture: [], exerciseFuture: [], gesture: false }));

let restoring = false;
let gestureStart: { scene: Scene; forces: StudentForce[] } | null = null;

/** A pointer gesture is one reversible edit, regardless of its duration. */
export function beginGesture() {
  if (gestureStart) return;
  const { scene, studentForces } = useSceneStore.getState();
  gestureStart = { scene, forces: studentForces };
  editGesture.active = true;
  useHistory.setState({ gesture: true });
}
export function endGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  const { scene, studentForces } = useSceneStore.getState();
  record(scene, start.scene, studentForces, start.forces);
  editGesture.active = false;
  useHistory.setState({ gesture: false });
  if (scene !== start.scene || studentForces !== start.forces) logEvent("edit", { action: "update", elementType: scene !== start.scene ? "scene" : "forces" });
}
export function cancelGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  restoring = true;
  try {
    const store = useSceneStore.getState();
    if (store.scene !== start.scene) store.applySceneSnapshot(start.scene);
    if (store.studentForces !== start.forces) store.applyForcesSnapshot(start.forces);
  } finally {
    restoring = false;
    editGesture.active = false;
    useHistory.setState({ gesture: false });
  }
}
function record(scene: Scene, previousScene: Scene, forces: StudentForce[], previousForces: StudentForce[]) {
  if (scene !== previousScene) useHistory.setState(({ build }) => ({ build: [...build, previousScene].slice(-LIMIT), buildFuture: [] }));
  // Arrow pruning belongs to its build edit.
  if (scene === previousScene && forces !== previousForces && (forces.length || previousForces.length)) useHistory.setState(({ exercise }) => ({ exercise: [...exercise, previousForces].slice(-LIMIT), exerciseFuture: [] }));
}
useSceneStore.subscribe((state, previous) => {
  if (restoring) return;
  if (state.mode !== previous.mode) endGesture();
  if (gestureStart) return;
  record(state.scene, previous.scene, state.studentForces, previous.studentForces);
});

function apply(mode: "build" | "exercise", snapshot: Snapshot) {
  restoring = true;
  try {
    if (mode === "build") useSceneStore.getState().applySceneSnapshot(snapshot as Scene);
    else useSceneStore.getState().applyForcesSnapshot(snapshot as StudentForce[]);
  } finally { restoring = false; }
}

function current(mode: "build" | "exercise"): Snapshot {
  const state = useSceneStore.getState();
  return mode === "build" ? state.scene : state.studentForces;
}

export function undo(mode: "build" | "exercise") {
  endGesture();
  const futureKey = mode === "build" ? "buildFuture" : "exerciseFuture", past = useHistory.getState()[mode] as Snapshot[];
  if (!past.length) return;
  const future = useHistory.getState()[futureKey] as Snapshot[];
  useHistory.setState({ [mode]: past.slice(0, -1), [futureKey]: [...future, current(mode)].slice(-LIMIT) } as Partial<History>);
  apply(mode, past[past.length - 1]);
}

export function redo(mode: "build" | "exercise") {
  endGesture();
  const futureKey = mode === "build" ? "buildFuture" : "exerciseFuture", future = useHistory.getState()[futureKey] as Snapshot[];
  if (!future.length) return;
  const past = useHistory.getState()[mode] as Snapshot[];
  useHistory.setState({ [futureKey]: future.slice(0, -1), [mode]: [...past, current(mode)].slice(-LIMIT) } as Partial<History>);
  apply(mode, future[future.length - 1]);
}
