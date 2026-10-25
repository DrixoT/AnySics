import { create } from "zustand";
import { presets } from "./presets";
import { bodyPose } from "./geometry";
import type { AppliedForce, Body, Pulley, Rope, Scene, Surface } from "./types";
import type { Finding, StudentForce } from "../analyze/api";
import { logEvent } from "../events";

export type Mode = "build" | "exercise" | "analyze";
export type Tool = "block" | "surface" | "pulley" | "rope" | "applied" | null;
type Element = Surface | Body | Pulley | Rope | AppliedForce;
type SceneStore = {
  scene: Scene; mode: Mode; tool: Tool; selectionId: string | null;
  studentForces: StudentForce[]; studentForcesRevision: number; sceneEpoch: number; selectedStudentForceId: string | null; findings: Finding[]; checkState: "idle" | "checking" | "done" | "error"; feedbackStep: number;
  setMode: (mode: Mode) => void; setTool: (tool: Tool) => void; select: (id: string | null) => void;
  addStudentForce: (force: StudentForce) => void; updateStudentForce: (id: string, patch: Partial<StudentForce>) => void; removeStudentForce: (id: string) => void; selectStudentForce: (id: string | null) => void; setCheckState: (state: SceneStore["checkState"]) => void; setFindings: (findings: Finding[]) => void; setFeedbackStep: (step: number) => void; resetExercise: () => void;
  loadScene: (scene: Scene, presetIndex?: number) => void; add: (kind: "surface" | "body" | "pulley" | "rope" | "appliedForce", element: Element) => void;
  update: (id: string, patch: Partial<Element>) => void; setGravity: (gravity: number) => void; remove: (id: string) => void;
  applySceneSnapshot: (scene: Scene) => void; applyForcesSnapshot: (forces: StudentForce[]) => void;
};

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist(scene: Scene) {
  if (typeof window === "undefined") return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem("anysics.scene", JSON.stringify(scene)); } catch { /* storage can be unavailable */ } }, 300);
}
export function validScene(value: unknown): value is Scene {
  if (!value || typeof value !== "object") return false;
  try {
    const scene = value as Scene;
    const finite = (item: object, keys: string[]) => keys.every((key) => Number.isFinite((item as Record<string, unknown>)[key]));
    const named = (item: object, keys: string[]) => keys.every((key) => typeof (item as Record<string, unknown>)[key] === "string");
    return scene.version === 1 && Number.isFinite(scene.g) && [scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces].every(Array.isArray)
      && scene.surfaces.every((item) => named(item, ["id"]) && finite(item, ["x", "y", "length", "angleDeg", "muS", "muK"]))
      && scene.bodies.every((item) => named(item, ["id", "label"]) && finite(item, ["mass", "s", "x", "y"]) && (item.surfaceId === null || typeof item.surfaceId === "string"))
      && scene.pulleys.every((item) => named(item, ["id"]) && finite(item, ["x", "y"]))
      && scene.ropes.every((item) => named(item, ["id", "fromBodyId", "toBodyId", "pulleyId"]))
      && scene.appliedForces.every((item) => named(item, ["id", "bodyId"]) && finite(item, ["magnitude", "angleDeg"]));
  } catch { return false; }
}
export function restoreScene(raw: string | null): Scene {
  try { if (raw) { const parsed: unknown = JSON.parse(raw); if (validScene(parsed)) return parsed; } } catch { /* use preset */ }
  return structuredClone(presets[2]);
}
function initialScene(): Scene {
  if (typeof window !== "undefined") {
    try { return restoreScene(localStorage.getItem("anysics.scene")); } catch { /* use preset */ }
  }
  return structuredClone(presets[2]);
}
export const useSceneStore = create<SceneStore>((set) => ({
  scene: initialScene(), mode: "build", tool: null, selectionId: null,
  studentForces: [], studentForcesRevision: 0, sceneEpoch: 0, selectedStudentForceId: null, findings: [], checkState: "idle", feedbackStep: 0,
  setMode: (mode) => { set({ mode, tool: null, selectionId: null }); logEvent("mode", { mode }); }, setTool: (tool) => set({ tool }), select: (selectionId) => set({ selectionId }),
  addStudentForce: (force) => { set((state) => ({ studentForces: [...state.studentForces, force], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: force.id, checkState: "idle", findings: [], feedbackStep: 0 })); logEvent("edit", { action: "add", elementType: force.type }); },
  updateStudentForce: (id, patch) => { set((state) => ({ studentForces: state.studentForces.map((force) => force.id === id ? { ...force, ...patch } : force), studentForcesRevision: state.studentForcesRevision + 1, findings: state.findings.filter((finding) => finding.studentForceId !== id), checkState: "idle", feedbackStep: 0 })); logEvent("edit", { action: "update", elementType: "force" }); },
  removeStudentForce: (id) => { const force = useSceneStore.getState().studentForces.find((item) => item.id === id); set((state) => ({ studentForces: state.studentForces.filter((item) => item.id !== id), studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: state.selectedStudentForceId === id ? null : state.selectedStudentForceId, findings: state.findings.filter((finding) => finding.studentForceId !== id), checkState: "idle", feedbackStep: 0 })); if (force) logEvent("edit", { action: "remove", elementType: force.type }); },
  selectStudentForce: (id) => set({ selectedStudentForceId: id }), setCheckState: (checkState) => set({ checkState }), setFindings: (findings) => set({ findings, checkState: "done", feedbackStep: 0 }), setFeedbackStep: (feedbackStep) => set({ feedbackStep }), resetExercise: () => set((state) => ({ studentForces: [], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle", feedbackStep: 0 })),
  applySceneSnapshot: (scene) => { persist(scene); set({ scene, selectionId: null, tool: null, findings: [], checkState: "idle", feedbackStep: 0 }); logEvent("edit", { action: "undo", elementType: "scene" }); },
  applyForcesSnapshot: (forces) => { set((state) => ({ studentForces: forces, studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle", feedbackStep: 0 })); logEvent("edit", { action: "undo", elementType: "forces" }); },
  loadScene: (scene, presetIndex) => { const copy = structuredClone(scene); persist(copy); set((state) => ({ scene: copy, sceneEpoch: state.sceneEpoch + 1, tool: null, selectionId: null, studentForces: [], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle", feedbackStep: 0 })); if (presetIndex !== undefined) logEvent("preset", { index: presetIndex }); },
  add: (kind, element) => { set((state) => { const key = kind === "appliedForce" ? "appliedForces" : kind === "body" ? "bodies" : `${kind}s` as "surfaces" | "pulleys" | "ropes"; const scene = { ...state.scene, [key]: [...state.scene[key], element] } as Scene; persist(scene); return { scene, selectionId: element.id, tool: null, ...(kind === "body" ? { studentForces: [], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle" as const, feedbackStep: 0 } : {}) }; }); logEvent("edit", { action: "add", elementType: kind }); },
  update: (id, patch) => { const before = useSceneStore.getState().scene; const elementType = before.bodies.some((item) => item.id === id) ? "body" : before.surfaces.some((item) => item.id === id) ? "surface" : before.pulleys.some((item) => item.id === id) ? "pulley" : before.ropes.some((item) => item.id === id) ? "rope" : "appliedForce"; set((state) => {
    const keys = ["surfaces", "bodies", "pulleys", "ropes", "appliedForces"] as const;
    const scene = { ...state.scene };
    for (const key of keys) scene[key] = state.scene[key].map((element) => element.id === id ? { ...element, ...patch } as never : element) as never;
    persist(scene); const bodiesChanged = JSON.stringify(scene.bodies) !== JSON.stringify(state.scene.bodies); return { scene, ...(bodiesChanged ? { studentForces: [], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle" as const, feedbackStep: 0 } : {}) };
  }); logEvent("edit", { action: "update", elementType }); },
  setGravity: (gravity) => { set((state) => { const scene = { ...state.scene, g: gravity }; persist(scene); return { scene }; }); logEvent("edit", { action: "update", elementType: "gravity" }); },
  remove: (id) => { const before = useSceneStore.getState().scene; const elementType = before.bodies.some((item) => item.id === id) ? "body" : before.surfaces.some((item) => item.id === id) ? "surface" : before.pulleys.some((item) => item.id === id) ? "pulley" : before.ropes.some((item) => item.id === id) ? "rope" : "appliedForce"; set((state) => {
    const scene = structuredClone(state.scene);
    if (scene.bodies.some((body) => body.id === id)) {
      scene.ropes = scene.ropes.filter((rope) => rope.fromBodyId !== id && rope.toBodyId !== id);
      scene.appliedForces = scene.appliedForces.filter((force) => force.bodyId !== id);
      scene.bodies = scene.bodies.filter((body) => body.id !== id);
    } else if (scene.surfaces.some((surface) => surface.id === id)) {
      for (const body of scene.bodies.filter((item) => item.surfaceId === id)) { const pose = bodyPose(scene, body); body.surfaceId = null; body.x = pose.x; body.y = pose.y; }
      scene.surfaces = scene.surfaces.filter((surface) => surface.id !== id);
    } else if (scene.pulleys.some((pulley) => pulley.id === id)) {
      scene.ropes = scene.ropes.filter((rope) => rope.pulleyId !== id); scene.pulleys = scene.pulleys.filter((item) => item.id !== id);
    } else { scene.ropes = scene.ropes.filter((item) => item.id !== id); scene.appliedForces = scene.appliedForces.filter((item) => item.id !== id); }
    persist(scene); const bodiesChanged = JSON.stringify(scene.bodies) !== JSON.stringify(state.scene.bodies); return { scene, selectionId: state.selectionId === id ? null : state.selectionId, ...(bodiesChanged ? { studentForces: [], studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, findings: [], checkState: "idle" as const, feedbackStep: 0 } : {}) };
  }); logEvent("edit", { action: "remove", elementType }); },
}));
