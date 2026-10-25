import type { Scene } from "./types";
import { validate } from "./validate";

const files = import.meta.glob("../../../scenes/*.json", { eager: true, import: "default" }) as Record<string, Scene>;

export const presets: Scene[] = Object.entries(files)
  .sort(([left], [right]) => left.localeCompare(right))
  .flatMap(([path, scene]) => {
    try {
      const issues = validate(scene);
      if (issues.length) { console.error(`Invalid preset ${path}`, issues); return []; }
    } catch (error) {
      console.error(`Invalid preset ${path}`, error);
      return [];
    }
    return [scene];
  });
