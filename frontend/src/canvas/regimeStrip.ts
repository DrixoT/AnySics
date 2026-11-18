import type { RegimeField, RegimeSegment } from "../analyze/api";
import type { Scene } from "../scene/types";
import type { Kind } from "./Scrubber";

/**
 * The span a value's regime strip covers: the whole scrubber range for an angle or μs, and for a mass, push or spring a
 * range that doubles past the value (10, 20, 40 … kg), so dragging the value rarely changes the strip under it.
 */
export type StripRange = { field: RegimeField; low: number; high: number; scale: "linear" | "log" };
export function stripRange(kind: Kind, value: number): StripRange | null {
  const doubling = (base: number) => base * 2 ** Math.max(0, Math.ceil(Math.log2(Math.max(value, 1e-9) * 1.25 / base)));
  // A mass or a stiffness spans orders of magnitude, so its strip is on a log scale.
  if (kind === "mass") return { field: "mass", low: 0.1, high: doubling(10), scale: "log" };
  if (kind === "angle") return { field: "angleDeg", low: 0, high: 75, scale: "linear" };
  if (kind === "muS") return { field: "muS", low: 0, high: 1.5, scale: "linear" };
  if (kind === "force") return { field: "magnitude", low: 0, high: doubling(40), scale: "linear" };
  if (kind === "k") return { field: "k", low: 1, high: doubling(40), scale: "log" };
  return null;
}

/** Where a value sits along its strip, from 0 to 1. */
export function stripPosition(range: StripRange, value: number) {
  const t = range.scale === "log" ? (Math.log(Math.max(value, range.low)) - Math.log(range.low)) / (Math.log(range.high) - Math.log(range.low)) : (value - range.low) / (range.high - range.low);
  return Math.max(0, Math.min(1, t));
}

/** The scene with the swept field left out (and μk, which a sweep of μs moves): what the strip depends on. */
export function stripKey(scene: Scene, elementId: string, field: RegimeField, low: number, high: number, scale = "linear") {
  const blank = (item: { id: string }) => item.id === elementId ? { ...item, [field]: null, ...(field === "muS" ? { muK: null } : {}) } : item;
  return JSON.stringify({ elementId, field, low, high, scale, scene: { ...scene, bodies: scene.bodies.map(blank), surfaces: scene.surfaces.map(blank), appliedForces: scene.appliedForces.map(blank), springs: scene.springs.map(blank) } });
}

/** A state's words for the key: "at rest", "moves down the slope". */
export function stateWords(segment: Pick<RegimeSegment, "regime" | "way">) {
  if (segment.regime === "static") return "at rest";
  if (segment.regime === "unsupported") return "outside the solver";
  return segment.way ? `moves ${segment.way}` : "moves";
}

export type StripState = { key: string; words: string; colour: string; hatched: boolean };

/** The distinct states in the order they appear, each with its colour: at rest hatched, the first motion Ink, the next Cobalt. */
export function stripStates(segments: RegimeSegment[]): StripState[] {
  const states: StripState[] = [];
  const motion = ["var(--ink)", "var(--accent)", "var(--force-applied)"];
  for (const segment of segments) {
    const key = `${segment.regime}:${segment.way ?? ""}`;
    if (states.some((state) => state.key === key)) continue;
    const moving = states.filter((state) => state.key.startsWith("moving")).length;
    states.push({
      key, words: stateWords(segment),
      colour: segment.regime === "static" ? "var(--force-friction)" : segment.regime === "unsupported" ? "var(--hairline)" : motion[Math.min(moving, motion.length - 1)],
      hatched: segment.regime === "static",
    });
  }
  return states;
}

/** One sentence for screen readers: "θ: at rest from 0 to 21.8°, then moves down the slope up to 75°." */
export function stripSentence(symbol: string, unit: string, digits: number, segments: RegimeSegment[]) {
  const value = (number: number) => `${number.toFixed(digits)}${unit === "°" ? "°" : unit ? ` ${unit}` : ""}`;
  return `${symbol}: ${segments.map((segment, index) => `${index ? "then " : ""}${stateWords(segment)} ${index ? "up to" : `from ${value(segment.start)} to`} ${value(segment.end)}`).join(", ")}.`;
}
