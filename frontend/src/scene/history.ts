import { create } from "zustand";
import type { StudentForce } from "../analyze/api";
import type { Scene } from "./types";
import { useSceneStore } from "./store";

const LIMIT = 50, GESTURE_MS = 600;

type History = { build: Scene[]; exercise: StudentForce[][] };
export const useHistory = create<History>(() => ({ build: [], exercise: [] }));

let restoring = false, lastBuild = 0, lastExercise = 0;

useSceneStore.subscribe((state, previous) => {
  if (restoring) return;
  const now = Date.now();
  if (state.scene !== previous.scene) {
    if (now - lastBuild > GESTURE_MS) useHistory.setState(({ build }) => ({ build: [...build, previous.scene].slice(-LIMIT) }));
    lastBuild = now;
  }
  if (state.studentForces !== previous.studentForces && (state.studentForces.length || previous.studentForces.length)) {
    if (now - lastExercise > GESTURE_MS) useHistory.setState(({ exercise }) => ({ exercise: [...exercise, previous.studentForces].slice(-LIMIT) }));
    lastExercise = now;
  }
});

export function undo(mode: "build" | "exercise") {
  const stack = useHistory.getState()[mode];
  if (!stack.length) return;
  const previous = stack[stack.length - 1];
  restoring = true;
  if (mode === "build") useSceneStore.getState().applySceneSnapshot(previous as Scene);
  else useSceneStore.getState().applyForcesSnapshot(previous as StudentForce[]);
  restoring = false;
  useHistory.setState({ [mode]: stack.slice(0, -1) } as Partial<History>);
  lastBuild = lastExercise = 0;
}
