import { acute, fmt, norm, rad, terms } from "../analyze/freeBody";
import type { Analysis, StudentForce } from "../analyze/api";
import { forceSymbol } from "../canvas/forces";
import { bodyNoun, supportSurface } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import { agrees, planPlay, playedSize, STILL } from "./playForces";

/** A direction the working's axes can lie along: level, or along the surface the body rests on. */
export type AxisChoice = { deg: number; kind: "level" | "slope" };

/** Returns level axes and, when appropriate, axes along the body's supporting surface. */
export function axisChoices(scene: Scene, body: Body): AxisChoice[] {
  const choices: AxisChoice[] = [{ deg: 0, kind: "level" }], surface = supportSurface(scene, body);
  if (surface && surface.pivot == null && Math.abs(surface.angleDeg % 90) > 1e-9) {
    let deg = ((Math.round(surface.angleDeg) % 360) + 360) % 360;
    if (Math.cos(deg * Math.PI / 180) < 0) deg = (deg + 180) % 360;
    choices.push({ deg, kind: "slope" });
  }
  return choices;
}

/**
 * The x axis the working is written on for a body, in degrees: along the slope the body rests on (x up the slope, y out
 * of it), as a textbook resolves an incline, else level (x to the right, y up).
 */
export function naturalAxis(scene: Scene, body: Body) {
  return axisChoices(scene, body).at(-1)!.deg;
}

/** Every body's natural x axis (see `naturalAxis`), by body id. */
export function naturalAxes(scene: Scene): Record<string, number> {
  return Object.fromEntries(scene.bodies.map((body) => [body.id, naturalAxis(scene, body)]));
}

/** One of a student's force arrows, resolved along the working's x and y axes. */
export type WorkingForce = { id: string; type: StudentForce["type"]; symbol: string; magnitude: number; angleDeg: number; x: number; y: number };
/** Newton's second law written on one of the working's axes. */
export type WorkingRow = {
  axis: "x" | "y"; terms: string; sum: string; accel: string; value: number; real: number; agrees: boolean;
};
/** The student's force calculation for one body, beside its real motion. */
export type Working = {
  bodyId: string; label: string; noun: string; mass: number; axisDeg: number; slopeDeg: number | null;
  forces: WorkingForce[]; rows: [WorkingRow, WorkingRow]; size: number; directionDeg: number | null;
  resultant: string; real: { x: number; y: number; size: number }; matches: boolean; aligned: boolean; note: string;
};

export { acute };

/** The slope a body rests on, in degrees, or null when it is level, turns on a pivot or has no surface. */
export function slopeOf(scene: Scene, body: Body) {
  const surface = supportSurface(scene, body), slope = surface && surface.pivot == null ? surface.angleDeg : null;
  return slope && Math.abs(slope % 180) !== 0 ? slope : null;
}

/** How a component reads in an equation: the bare symbol on an axis, sin θ or cos θ at the slope's angle, else its angle. */
export function forceTerm(force: { symbol: string }, angle: number, axis: "x" | "y", slopeDeg: number | null) {
  if (angle === 0 || angle === 90) return force.symbol;
  const line = slopeDeg === null ? null : norm(slopeDeg) % 180;
  const theta = line === null ? null : Math.round(Math.min(line, 180 - line));
  if (theta && theta > 0 && theta < 90) {
    if (angle === theta) return `${force.symbol} ${axis === "x" ? "cos" : "sin"} θ`;
    if (angle === 90 - theta) return `${force.symbol} ${axis === "x" ? "sin" : "cos"} θ`;
  }
  return `${force.symbol} ${axis === "x" ? "cos" : "sin"} ${angle}°`;
}

/** Writes the student's forces on the given axes and compares the result with the reference motion. */
export function workingOf(scene: Scene, forces: StudentForce[], reference: Analysis, bodyId: string, axisDeg: number): Working | null {
  const body = scene.bodies.find(({ id }) => id === bodyId);
  if (!body || !reference.supported) return null;
  axisDeg = norm(axisDeg);
  const surface = supportSurface(scene, body), slopeDeg = slopeOf(scene, body);
  const played = forces.filter((force) => force.bodyId === bodyId).map<WorkingForce>((force) => {
    // Whole degrees, as the arrow is labelled: the terms name the same angle the numbers are worked from.
    const magnitude = playedSize(force, body, reference, scene.g), angle = norm(Math.round(force.angleDeg)), difference = rad(angle - axisDeg);
    return { id: force.id, type: force.type, symbol: forceSymbol(force.type) ?? (force.type === "motion" ? "Fmot" : "Fair"), magnitude, angleDeg: angle, x: magnitude * Math.cos(difference), y: magnitude * Math.sin(difference) };
  });
  const sum = (axis: "x" | "y") => terms(played, (force) => {
    const value = axis === "x" ? force.x : force.y, angle = acute(force.angleDeg, axisDeg);
    return { value, term: forceTerm(force, angle, axis, slopeDeg) };
  });
  const plan = planPlay(scene, forces, reference), playedBody = plan.bodies.find(({ bodyId: id }) => id === bodyId)!;
  const realSize = Math.hypot(playedBody.real.x, playedBody.real.y);
  const c = Math.cos(rad(axisDeg)), s = Math.sin(rad(axisDeg));
  const realX = playedBody.real.x * c + playedBody.real.y * s, realY = -playedBody.real.x * s + playedBody.real.y * c;
  const xSum = sum("x"), ySum = sum("y"), mass = body.mass;
  const row = (axis: "x" | "y", data: ReturnType<typeof terms>, real: number): WorkingRow => {
    const value = mass > 0 ? data.total / mass : 0;
    return { axis, terms: `ΣF${axis} = ${data.text}`, sum: data.text === "0" ? "0.00 N" : `${data.sum} = ${fmt(data.total)} N`, accel: `${axis === "x" ? "ax" : "ay"} = ${fmt(data.total)} / ${fmt(mass, 1)} = ${fmt(value)} m/s²`, value, real, agrees: Math.abs(value - real) <= Math.max(0.3, 0.1 * realSize) };
  };
  const rows: [WorkingRow, WorkingRow] = [row("x", xSum, realX), row("y", ySum, realY)];
  const size = Math.hypot(playedBody.mine.x, playedBody.mine.y), directionDeg = size < STILL ? null : norm(Math.atan2(playedBody.mine.y, playedBody.mine.x) * 180 / Math.PI);
  const onePart = Math.abs(rows[0].value) < 0.005 || Math.abs(rows[1].value) < 0.005;
  const resultant = onePart ? `a = ${fmt(size)} m/s²` : `a = √(ax² + ay²) = ${fmt(size)} m/s²`;
  const realDirection = Math.atan2(playedBody.real.y, playedBody.real.x) * 180 / Math.PI;
  const lineDistance = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const closeToAxis = (deg: number) => [axisDeg, axisDeg + 90, axisDeg + 180, axisDeg + 270].some((axis) => lineDistance(deg, axis) <= 1);
  const aligned = realSize >= STILL ? closeToAxis(realDirection) : closeToAxis(surface ? surface.angleDeg : 90);
  const alongX = [axisDeg, axisDeg + 180].some((axis) => lineDistance(realDirection, axis) <= 1);
  const note = realSize >= STILL
    ? aligned ? `The real motion lies along ${alongX ? "x" : "y"}, so ΣF${alongX ? "y" : "x"} = 0: one equation gives a.` : "a has an x part and a y part."
    : "Nothing moves, so ΣFx = 0 and ΣFy = 0.";
  return { bodyId, label: body.label, noun: bodyNoun(body), mass, axisDeg, slopeDeg, forces: played, rows, size, directionDeg, resultant, real: { x: realX, y: realY, size: realSize }, matches: agrees(playedBody.mine, playedBody.real), aligned, note };
}
