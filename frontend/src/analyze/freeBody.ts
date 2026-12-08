import { create } from "zustand";
import { forceSymbol } from "../canvas/forces";
import { ROLL_FACTOR, ROLL_TEXT, bodyNoun, supportSurface } from "../scene/geometry";
import type { Body, Scene, Shape } from "../scene/types";
import type { Analysis, Force } from "./api";

/**
 * The free-body view of one block in Analyze: its forces taken apart along the axis it moves on (∥) and across it (⊥),
 * and Newton's second law written out with the answer's own numbers, so the student sees whether they add up. A ball, a
 * cylinder or a ring that rolls adds its turning law, which sets the friction it needs.
 */
export type FreeBodyForce = Force & {
  symbol: string;
  /** Components along ∥ and ⊥, in N. */
  along: number;
  across: number;
  /** How each component reads in the equation: "T", "mg sin θ", "F cos 20°". */
  alongTerm: string;
  acrossTerm: string;
};

export type FreeBodyRow = {
  /** "∥", "⊥", or "" for a hanging block's single vertical axis. */
  axis: "∥" | "⊥" | "";
  /** ΣF∥ = T − mg sin θ − f */
  terms: string;
  /** The right side: "m·a" or "0". */
  rhs: string;
  /** 20.70 − 9.80 − 5.09 = 5.81 N */
  sum: string;
  /** 2.0 × 2.90 = 5.80 N */
  product: string;
  balanced: boolean;
};

/** For a round body that rolls: friction's torque gives it the turn rolling takes, f·r = I·α with α = a/r. */
export type FreeBodyRoll = {
  /** f·r = I·α, α = a/r, so f = 2/5·m·a */
  law: string;
  /** 2/5 × 2.0 × 3.50 = 2.80 N */
  product: string;
  /** The answer's friction: f = 2.80 N */
  friction: string;
  balanced: boolean;
};

export type FreeBody = {
  bodyId: string;
  label: string;
  /** What the body is: a block, a ball, a cylinder or a ring. */
  shape: Shape;
  mass: number;
  /** Direction of ∥ in degrees, counter-clockwise from +x with y up: the way the block moves, else up the surface. */
  axisDeg: number;
  /** Direction of ⊥: away from the surface the block rests on (up from a floor), whichever way it moves. */
  acrossDeg: number;
  /** The surface's slope in degrees, when the block rests on one. */
  slopeDeg: number | null;
  hanging: boolean;
  forces: FreeBodyForce[];
  /** Acceleration along ∥ in m/s² (the answer's, signed by whether the block moves along ∥ or against it). */
  accel: number;
  rows: FreeBodyRow[];
  roll?: FreeBodyRoll;
};

export const rad = (deg: number) => deg * Math.PI / 180;
export const norm = (deg: number) => ((deg % 360) + 360) % 360;
/** A number as it is written in the working: fixed digits, a true minus sign. */
export const fmt = (value: number, digits = 2) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(digits).replace("-", "−");
/** The acute angle between a force's line and the axis line, in whole degrees. */
export const acute = (forceDeg: number, axisDeg: number) => { const d = norm(forceDeg - axisDeg) % 180; return Math.round(Math.min(d, 180 - d)); };

export function terms<T>(forces: T[], pick: (force: T) => { value: number; term: string }) {
  // Positive terms first (T − mg sin θ − f), each group in the answer's order.
  const picked = forces.map(pick).filter(({ value }) => Math.abs(value) >= 0.005);
  const parts = [...picked.filter(({ value }) => value > 0), ...picked.filter(({ value }) => value < 0)];
  if (!parts.length) return { text: "0", sum: "0.00", total: 0 };
  const text = parts.map(({ value, term }, index) => `${value < 0 ? (index ? " − " : "−") : index ? " + " : ""}${term}`).join("");
  const sum = parts.map(({ value }, index) => `${value < 0 ? (index ? " − " : "−") : index ? " + " : ""}${fmt(Math.abs(value))}`).join("");
  return { text, sum, total: parts.reduce((total, { value }) => total + value, 0) };
}

/** A component's term: the bare symbol when the force lies along the axis, sin θ or cos θ for weight on a slope, else cos or sin of its angle. */
function term(force: Force, symbol: string, axisDeg: number, slopeDeg: number | null, component: "along" | "across") {
  const angle = acute(force.angleDeg, axisDeg);
  if (component === "along" ? angle === 0 : angle === 90) return symbol;
  if (component === "along" ? angle === 90 : angle === 0) return symbol;
  if (force.type === "gravity" && slopeDeg !== null && slopeDeg !== 0 && Math.abs(angle - (90 - Math.round(Math.abs(slopeDeg)))) <= 1) return `${symbol} ${component === "along" ? "sin" : "cos"} θ`;
  return `${symbol} ${component === "along" ? "cos" : "sin"} ${angle}°`;
}

function row(axis: FreeBodyRow["axis"], forces: FreeBodyForce[], pick: (force: FreeBodyForce) => { value: number; term: string }, mass: number, accel: number): FreeBodyRow {
  const { text, sum, total } = terms(forces, pick), moving = Math.abs(accel) >= 0.005, ma = mass * accel;
  const name = axis ? `ΣF${axis}` : "ΣF";
  return {
    axis,
    terms: `${name} = ${text}`,
    rhs: moving ? "m·a" : "0",
    sum: `${sum} = ${fmt(total)} N`,
    product: moving ? `${fmt(mass, 1)} × ${fmt(accel)} = ${fmt(ma)} N` : "0 N",
    balanced: Math.abs(total - ma) <= Math.max(0.06, 0.02 * Math.max(Math.abs(total), Math.abs(ma))),
  };
}

export function freeBodyOf(scene: Scene, answer: Analysis, bodyId: string): FreeBody | null {
  const body: Body | undefined = scene.bodies.find(({ id }) => id === bodyId);
  if (!body || !answer.supported) return null;
  // A block on another uses the axes of the surface under its base. A body on a seesaw is carried round as the plank
  // turns, across the plank: like a hanging block, it has one axis, the way it sets off.
  const support = supportSurface(scene, body), surface = support && support.pivot == null ? support : null;
  const motion = answer.regime === "moving" ? answer.motion.find((item) => item.bodyId === bodyId) : undefined;
  const slopeDeg = surface ? surface.angleDeg : null;
  // ∥ points the way the block moves; at rest, up the surface (to the right when flat), or up for a hanging block.
  const axisDeg = motion ? norm(motion.directionDeg) : surface ? norm(surface.angleDeg) : 90;
  const accel = motion ? motion.acceleration ?? answer.acceleration : 0;
  const acrossDeg = surface ? norm(surface.angleDeg + 90) : norm(axisDeg + 90);
  const forces = answer.forces.filter((force) => force.bodyId === bodyId).map((force) => {
    const symbol = forceSymbol(force.type) ?? force.type;
    const along = force.magnitude * Math.cos(rad(force.angleDeg - axisDeg)), across = force.magnitude * Math.cos(rad(force.angleDeg - acrossDeg));
    return { ...force, symbol, along, across, alongTerm: term(force, symbol, axisDeg, slopeDeg, "along"), acrossTerm: term(force, symbol, axisDeg, slopeDeg, "across") };
  });
  const hanging = !surface;
  const rows = [row(hanging ? "" : "∥", forces, (force) => ({ value: force.along, term: force.alongTerm }), body.mass, accel)];
  if (!hanging) rows.push(row("⊥", forces, (force) => ({ value: force.across, term: force.acrossTerm }), body.mass, 0));
  const roll = rollOf(body, forces, accel);
  return { bodyId, label: body.label, shape: bodyNoun(body), mass: body.mass, axisDeg, acrossDeg, slopeDeg, hanging, forces, accel, rows, ...(roll ? { roll } : {}) };
}

/** The rolling line, for a round body on a surface that moves with static friction (it rolls without slipping). */
function rollOf(body: Body, forces: FreeBodyForce[], accel: number): FreeBodyRoll | undefined {
  const friction = forces.find((force) => force.type === "friction");
  if (!body.surfaceId || !(body.shape === "ball" || body.shape === "cylinder" || body.shape === "ring") || !friction || friction.regime !== "static" || Math.abs(accel) < 0.005) return undefined;
  const k = ROLL_FACTOR[body.shape], text = ROLL_TEXT[body.shape], need = k * body.mass * Math.abs(accel);
  return {
    law: `f·r = I·α, α = a/r, so f = ${k === 1 ? "" : `${text}·`}m·a`,
    product: `${k === 1 ? "" : `${text} × `}${fmt(body.mass, 1)} × ${fmt(Math.abs(accel))} = ${fmt(need)} N`,
    friction: `f = ${fmt(friction.magnitude)} N`,
    balanced: Math.abs(friction.magnitude - need) <= Math.max(0.06, 0.02 * Math.max(friction.magnitude, need)),
  };
}

type FreeBodyState = { bodyId: string | null; open: (bodyId: string) => void; close: () => void };
export const useFreeBody = create<FreeBodyState>((set) => ({
  bodyId: null,
  open: (bodyId) => set({ bodyId }),
  close: () => set({ bodyId: null }),
}));
