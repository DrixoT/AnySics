import { create } from "zustand";
import type { StudentForce } from "../analyze/api";
import type { Scene } from "./types";
import { editGesture, useSceneStore } from "./store";
import { logEvent } from "../events";

const LIMIT = 50;

type ExerciseSnapshot = { forces: StudentForce[]; axes: Record<string, number> };
type Snapshot = Scene | ExerciseSnapshot;
type History = { build: Scene[]; exercise: ExerciseSnapshot[]; buildFuture: Scene[]; exerciseFuture: ExerciseSnapshot[]; gesture: boolean };
export const useHistory = create<History>(() => ({ build: [], exercise: [], buildFuture: [], exerciseFuture: [], gesture: false }));

let restoring = false;
let gestureStart: { scene: Scene; forces: StudentForce[]; axes: Record<string, number> } | null = null;

/** A pointer gesture is one reversible edit, regardless of its duration. */
export function beginGesture() {
  if (gestureStart) return;
  const { scene, studentForces, studentAxes } = useSceneStore.getState();
  gestureStart = { scene, forces: studentForces, axes: studentAxes };
  editGesture.active = true;
  useHistory.setState({ gesture: true });
}
export function endGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  const { scene, studentForces, studentAxes } = useSceneStore.getState();
  record(scene, start.scene, studentForces, start.forces, studentAxes, start.axes);
  editGesture.active = false;
  useHistory.setState({ gesture: false });
  if (scene !== start.scene || studentForces !== start.forces || studentAxes !== start.axes) logEvent("edit", { action: "update", elementType: scene !== start.scene ? "scene" : studentAxes !== start.axes ? "axes" : "forces" });
}
export function cancelGesture() {
  const start = gestureStart;
  if (!start) return;
  gestureStart = null;
  restoring = true;
  try {
    const store = useSceneStore.getState();
    if (store.scene !== start.scene) store.applySceneSnapshot(start.scene);
    if (store.studentForces !== start.forces || store.studentAxes !== start.axes) store.applyExerciseSnapshot({ forces: start.forces, axes: start.axes });
  } finally {
    restoring = false;
    editGesture.active = false;
    useHistory.setState({ gesture: false });
  }
}
function record(scene: Scene, previousScene: Scene, forces: StudentForce[], previousForces: StudentForce[], axes: Record<string, number>, previousAxes: Record<string, number>) {
  if (scene !== previousScene) useHistory.setState(({ build }) => ({ build: [...build, previousScene].slice(-LIMIT), buildFuture: [] }));
  // Force and axis pruning belong to their build edit.
  if (scene === previousScene && (forces !== previousForces || axes !== previousAxes) && (forces.length || previousForces.length || Object.keys(axes).length || Object.keys(previousAxes).length)) useHistory.setState(({ exercise }) => ({ exercise: [...exercise, { forces: previousForces, axes: previousAxes }].slice(-LIMIT), exerciseFuture: [] }));
}
useSceneStore.subscribe((state, previous) => {
  if (restoring) return;
  if (state.mode !== previous.mode) endGesture();
  if (gestureStart) return;
  record(state.scene, previous.scene, state.studentForces, previous.studentForces, state.studentAxes, previous.studentAxes);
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
  return mode === "build" ? state.scene : { forces: state.studentForces, axes: state.studentAxes };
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
