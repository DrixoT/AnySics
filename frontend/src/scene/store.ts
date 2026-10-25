import { create } from "zustand";
import { presets } from "./presets";
import { bodyPose } from "./geometry";
import type { AppliedForce, Body, Pulley, Rope, Scene, Surface } from "./types";
import { validate } from "./validate";

export type Mode = "build" | "exercise" | "analyze";
export type Tool = "block" | "surface" | "pulley" | "rope" | "applied" | null;
type Element = Surface | Body | Pulley | Rope | AppliedForce;
type SceneStore = {
  scene: Scene; mode: Mode; tool: Tool; selectionId: string | null;
  setMode: (mode: Mode) => void; setTool: (tool: Tool) => void; select: (id: string | null) => void;
  loadScene: (scene: Scene) => void; add: (kind: "surface" | "body" | "pulley" | "rope" | "appliedForce", element: Element) => void;
  update: (id: string, patch: Partial<Element>) => void; setGravity: (gravity: number) => void; remove: (id: string) => void;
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
    return scene.version === 1 && Number.isFinite(scene.g) && [scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces].every(Array.isArray) && validate(scene).length === 0;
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
  setMode: (mode) => set({ mode }), setTool: (tool) => set({ tool }), select: (selectionId) => set({ selectionId }),
  loadScene: (scene) => { const copy = structuredClone(scene); persist(copy); set({ scene: copy, tool: null, selectionId: null }); },
  add: (kind, element) => set((state) => { const key = kind === "appliedForce" ? "appliedForces" : kind === "body" ? "bodies" : `${kind}s` as "surfaces" | "pulleys" | "ropes"; const scene = { ...state.scene, [key]: [...state.scene[key], element] } as Scene; persist(scene); return { scene, selectionId: element.id, tool: null }; }),
  update: (id, patch) => set((state) => {
    const keys = ["surfaces", "bodies", "pulleys", "ropes", "appliedForces"] as const;
    const scene = { ...state.scene };
    for (const key of keys) scene[key] = state.scene[key].map((element) => element.id === id ? { ...element, ...patch } as never : element) as never;
    persist(scene); return { scene };
  }),
  setGravity: (gravity) => set((state) => { const scene = { ...state.scene, g: gravity }; persist(scene); return { scene }; }),
  remove: (id) => set((state) => {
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
    persist(scene); return { scene, selectionId: state.selectionId === id ? null : state.selectionId };
  }),
}));
