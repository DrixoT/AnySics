import { create } from "zustand";
import type { StudentForce } from "../analyze/api";
import type { Scene } from "./types";
import { editGesture, useSceneStore, type StudentFrame } from "./store";
import { logEvent } from "../events";

const LIMIT = 50;

/** What Exercise's undo brings back: the forces drawn and the axes taken. */
type ExerciseSnapshot = { forces: StudentForce[]; frame: StudentFrame };
type Snapshot = Scene | ExerciseSnapshot;
type History = { build: Scene[]; exercise: ExerciseSnapshot[]; buildFuture: Scene[]; exerciseFuture: ExerciseSnapshot[]; gesture: boolean };
export const useHistory = create<History>(() => ({ build: [], exercise: [], buildFuture: [], exerciseFuture: [], gesture: false }));

let restoring = false;
let gestureStart: { scene: Scene; forces: StudentForce[]; frame: StudentFrame } | null = null;

/** A pointer gesture is one reversible edit, regardless of its duration. */
export function beginGesture() {
  if (gestureStart) return;
  const { scene, studentForces, studentFrame } = useSceneStore.getState();
  gestureStart = { scene, forces: studentForces, frame: studentFrame };
  editGesture.active = true;
  useHistory.setState({ gesture: true });
}
export function endGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  const { scene, studentForces, studentFrame } = useSceneStore.getState();
  record(scene, start.scene, { forces: studentForces, frame: studentFrame }, { forces: start.forces, frame: start.frame });
  editGesture.active = false;
  useHistory.setState({ gesture: false });
  if (scene !== start.scene || studentForces !== start.forces || studentFrame !== start.frame) logEvent("edit", { action: "update", elementType: scene !== start.scene ? "scene" : studentForces !== start.forces ? "forces" : "axes" });
}
export function cancelGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  restoring = true;
  try {
    const store = useSceneStore.getState();
    if (store.scene !== start.scene) store.applySceneSnapshot(start.scene);
    if (store.studentForces !== start.forces || store.studentFrame !== start.frame) store.applyExerciseSnapshot({ forces: start.forces, frame: start.frame });
  } finally {
    restoring = false;
    editGesture.active = false;
    useHistory.setState({ gesture: false });
  }
}
function record(scene: Scene, previousScene: Scene, exercise: ExerciseSnapshot, previous: ExerciseSnapshot) {
  if (scene !== previousScene) useHistory.setState(({ build }) => ({ build: [...build, previousScene].slice(-LIMIT), buildFuture: [] }));
  // Arrow and axes pruning belong to their build edit.
  const changed = exercise.forces !== previous.forces || exercise.frame !== previous.frame;
  const any = exercise.forces.length || previous.forces.length || Object.keys(exercise.frame).length || Object.keys(previous.frame).length;
  if (scene === previousScene && changed && any) useHistory.setState(({ exercise: past }) => ({ exercise: [...past, previous].slice(-LIMIT), exerciseFuture: [] }));
}
useSceneStore.subscribe((state, previous) => {
  if (restoring) return;
  if (state.mode !== previous.mode) endGesture();
  if (gestureStart) return;
  record(state.scene, previous.scene, { forces: state.studentForces, frame: state.studentFrame }, { forces: previous.studentForces, frame: previous.studentFrame });
});

function apply(mode: "build" | "exercise", snapshot: Snapshot) {
  restoring = true;
  try {
    if (mode === "build") useSceneStore.getState().applySceneSnapshot(snapshot as Scene);
    else useSceneStore.getState().applyExerciseSnapshot(snapshot as ExerciseSnapshot);
  } finally { restoring = false; }
}

function current(mode: "build" | "exercise"): Snapshot {
  const state = useSceneStore.getState();
  return mode === "build" ? state.scene : { forces: state.studentForces, frame: state.studentFrame };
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
