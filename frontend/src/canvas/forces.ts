import type { StudentForce } from "../analyze/api";
import type { ThemeTokens } from "../theme";

export function forceSymbol(type: StudentForce["type"]): string | undefined {
  return { gravity: "mg", normal: "N", friction: "f", tension: "T", applied: "F", motion: undefined, air: undefined }[type];
}

export function forceColor(type: StudentForce["type"], tokens: ThemeTokens): string {
  if (type === "motion" || type === "air") return tokens.muted;
  return tokens[`force-${type}`];
}

export function forceArrowGeometry(x: number, y: number, angleDeg: number, length: number) {
  const radians = -angleDeg * Math.PI / 180;
  return { radians, tipX: x + Math.cos(radians) * length, tipY: y + Math.sin(radians) * length };
}

export function flagOffset(angleDeg: number, distance = 46) {
  const radians = -angleDeg * Math.PI / 180 - Math.PI / 4;
  return { x: Math.cos(radians) * distance, y: Math.sin(radians) * distance };
}
