import type { Scene } from "./types";
import { upgradeScene, validate } from "./validate";

const files = import.meta.glob("../../../scenes/*.json", { eager: true, import: "default" }) as Record<string, unknown>;

export const presets: Scene[] = Object.entries(files)
  .sort(([left], [right]) => left.localeCompare(right))
  .flatMap(([path, file]) => {
    const scene = upgradeScene(file);
    if (!scene) { console.error(`Invalid preset ${path}`); return []; }
    try {
      const issues = validate(scene);
      if (issues.length) { console.error(`Invalid preset ${path}`, issues); return []; }
    } catch (error) {
      console.error(`Invalid preset ${path}`, error);
      return [];
    }
    return [scene];
  });
