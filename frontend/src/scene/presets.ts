import type { Scene } from "./types";

const files = import.meta.glob("../../../scenes/*.json", { eager: true, import: "default" }) as Record<string, Scene>;

export const presets: Scene[] = Object.entries(files)
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([, scene]) => scene);
