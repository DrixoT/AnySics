import type { StudentForce } from "../analyze/api";
import type { ThemeTokens } from "../theme";

export function forceSymbol(type: StudentForce["type"]): string | undefined {
  return { gravity: "mg", normal: "N", friction: "f", tension: "T", applied: "F", spring: "Fs", buoyancy: "Fb", drag: "Fd", motion: undefined, air: undefined, acceleration: "a" }[type];
}

export function forceColor(type: StudentForce["type"], tokens: ThemeTokens): string {
  if (type === "motion" || type === "air") return tokens.muted;
  // The acceleration is Cobalt, as Analyze draws it: it is no force, so it takes no force colour.
  if (type === "acceleration") return tokens.accent;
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

/** The box ForceArrow paints its symbol in (world units): 15 past the tip, a 13-unit mono line, moved by `offset`. */
export function forceLabelBox(x: number, y: number, angleDeg: number, length: number, symbol: string, offset = { x: 0, y: 0 }) {
  const { radians, tipX, tipY } = forceArrowGeometry(x, y, angleDeg, length);
  return { x: tipX + Math.cos(radians) * 15 + offset.x, y: tipY + Math.sin(radians) * 15 - 8 + offset.y, width: symbol.length * 8, height: 16 };
}
