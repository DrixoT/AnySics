import { create } from "zustand";
import { presets } from "./presets";
import type { Scene } from "./types";

export type Mode = "build" | "exercise" | "analyze";
export type Tool = "block" | "surface" | "pulley" | "rope" | "applied" | null;

type SceneStore = {
  scene: Scene;
  mode: Mode;
  tool: Tool;
  setMode: (mode: Mode) => void;
  setTool: (tool: Tool) => void;
  loadScene: (scene: Scene) => void;
};

export const useSceneStore = create<SceneStore>((set) => ({
  scene: presets[2],
  mode: "build",
  tool: null,
  setMode: (mode) => set({ mode }),
  setTool: (tool) => set({ tool }),
  loadScene: (scene) => set({ scene, tool: null }),
}));
