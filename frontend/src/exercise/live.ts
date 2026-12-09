import type { Analysis, Finding, Judge, StudentForce } from "../analyze/api";
import type { ExerciseStep } from "../scene/store";
import type { Scene } from "../scene/types";
import { blockingFindings } from "./feedback";
import type { Frame } from "./frame";
import { NOT_FORCES, judgeForces } from "./judge";
import { isAcceleration } from "./acceleration";
import { momentAdvice, momentFindings } from "./moments";
import { atCentre } from "./points";

/** A check as it was made, which every edit after it is judged against at once until the check is set aside. */
export type CheckRecord = {
  /** The scene, the step and the correct forces checked against, and who gave them. */
  scene: Scene; step: ExerciseStep; reference: Analysis; judge: Judge;
  /** Whether sizes are judged: in the Sizes step, on the solver's answer. */
  sizes: boolean;
  /** The axes the moments were judged about (the Axes step), else null. */
  frame: Frame | null;
  /** The arrows as checked, and the check's findings (with their words) and advice. */
  forces: StudentForce[]; findings: Finding[]; advice: string;
};
/**
 * The check that stands, and how the arrows stand against it now: `unjudged`, the arrows changed since into something
 * not right, which carry no mark until the next check; `open`, the forces of the check's answer that no arrow gives any
 * more and no flag marks yet.
 */
export type LiveCheck = { record: CheckRecord; unjudged: string[]; open: number };
export type LiveVerdict = { findings: Finding[]; unjudged: string[]; open: number };

/** The advice's first words after a check the AI made (the backend's AI_CHECKED). */
export const AI_CHECKED = "The AI checked this setup, since the solver doesn't cover it yet.";
/** The advice in Forces when every arrow is right but some name no agent yet (the backend's UNNAMED_AGENTS). */
export const UNNAMED_AGENTS = "Every arrow points the right way. Tap any arrow with no object named and pick what exerts it, then go on to Sizes.";
/** The advice while an arrow changed since the check (or a force taken out) waits to be judged. */
export const CHECK_AGAIN = "Check again to judge what you changed.";
/** The advice in Forces once every arrow is right, without an `a` drawn and with one (the backend's ALL_RIGHT and ALL_RIGHT_WITH_A). */
export const ALL_RIGHT = "Every arrow is right: the right forces, each the right way. Go on to Sizes to give each one its size in newtons.";
export const ALL_RIGHT_WITH_A = "Every arrow is right: the right forces and the acceleration, each the right way. Go on to Sizes to give each one its size.";

/** The advice in Sizes once every arrow points the right way: the backend's `size_advice`. */
export function sizeAdvice(forces: StudentForce[]) {
  const drawn = forces.filter(({ type }) => !NOT_FORCES.includes(type));
  const unsized = drawn.filter((force) => !isAcceleration(force)).some(({ magnitude }) => magnitude == null), unsizedA = drawn.filter(isAcceleration).some(({ magnitude }) => magnitude == null);
  if (unsized && unsizedA) return "Every arrow points the right way. Give each force its size in newtons and a its size in m/s², then check again to test the numbers.";
  if (unsized) return "Every arrow points the right way. Give each force its size in newtons, then check again to test the numbers.";
  if (unsizedA) return "Every arrow points the right way. Give a its size in m/s², the net force over the mass, then check again to test it.";
  return "Every force is right, sizes included. Go on to Axes to choose your axes, or press Play my forces to see the motion.";
}

const samePoint = (first: StudentForce["at"], second: StudentForce["at"]) =>
  atCentre(first) ? atCentre(second) : !atCentre(second) && Math.hypot(first!.x - second!.x, first!.y - second!.y) < 1e-6;
/** Whether an arrow is as it was: the same force, agent, direction, size, point and moment mark. */
export const sameForce = (first: StudentForce, second: StudentForce) => first.bodyId === second.bodyId && first.type === second.type
  && first.exertedBy === second.exertedBy && first.angleDeg === second.angleDeg && (first.magnitude ?? null) === (second.magnitude ?? null)
  && (first.moment ?? null) === (second.moment ?? null) && samePoint(first.at, second.at);

const kinds = (findings: Finding[]) => findings.map(({ kind }) => kind).sort().join(" ");

/**
 * The arrows as they are now, judged at once against a check's correct forces with the backend's own rules (and, in
 * the Axes step, the moments about the check's origin), so a fixed arrow trades its flag for a check mark without a new
 * check. A verdict carries over only where its words still hold: an arrow left as checked keeps the check's flag, and
 * an optional force stays optional; an arrow changed into a right one gets its mark, and one changed into anything
 * else is left unjudged, since the check's words describe the arrow it was. A missing flag stays until an arrow gives
 * that force; a force an edit leaves without its arrow is `open`, unflagged until the next check.
 */
export function judgeLive(record: CheckRecord, forces: StudentForce[]): LiveVerdict {
  const base = judgeForces(record.reference, forces, record.sizes);
  const now = record.step === "axes" ? [...base, ...momentFindings(record.scene, forces, base, record.frame)] : base;
  const findings: Finding[] = [], unjudged: string[] = [];
  for (const force of forces) {
    const mine = now.filter(({ studentForceId }) => studentForceId === force.id), checked = record.findings.filter(({ studentForceId }) => studentForceId === force.id);
    const before = record.forces.find(({ id }) => id === force.id), same = kinds(mine) === kinds(checked);
    if (same && before && sameForce(before, force)) findings.push(...checked);
    else if (!mine.length) continue;
    else if (same && mine.every(({ kind }) => kind === "optional")) findings.push(...checked);
    else unjudged.push(force.id);
  }
  let open = 0;
  const loose = record.findings.filter(({ studentForceId }) => !studentForceId);
  for (const item of now.filter(({ studentForceId }) => !studentForceId)) {
    const flagged = loose.find((old) => old.kind === item.kind && old.bodyId === item.bodyId && old.forceType === item.forceType && old.expectedAngleDeg === item.expectedAngleDeg && !findings.includes(old));
    if (flagged) findings.push(flagged);
    else if (item.kind === "missing") open += 1;
  }
  return { findings, unjudged, open };
}

/** Whether nothing is left to fix or to judge: no flag but optional ones, no arrow unjudged and no force left open. */
export const allRight = (verdict: LiveVerdict) => !verdict.unjudged.length && !verdict.open && !blockingFindings(verdict.findings).length;

/**
 * The advice line after an edit: the check's own while the verdicts are as it left them; the next step once every
 * arrow is right (as the backend words it); a nudge to check again while something changed waits to be judged; else
 * what is left to fix.
 */
export function liveAdvice(record: CheckRecord, forces: StudentForce[], verdict: LiveVerdict): string {
  if (verdict.unjudged.length || verdict.open) return CHECK_AGAIN;
  if (verdict.findings.length === record.findings.length && verdict.findings.every((finding) => record.findings.includes(finding))) return record.advice;
  const ai = record.judge === "ai", prefix = ai ? `${AI_CHECKED} ` : "";
  const moments = record.step === "axes" ? momentAdvice(forces, verdict.findings, !ai) : null;
  if (moments) return prefix + moments;
  if (blockingFindings(verdict.findings).length) return "Tap a red flag to see what is left to fix.";
  if (ai) return `${prefix}Every arrow matches what the AI expects here, though sizes are not judged for this setup.`;
  // The `a` arrow has no object behind it, so it never asks for one.
  const named = forces.filter(({ type }) => !NOT_FORCES.includes(type) && type !== "acceleration");
  if (record.step === "forces") return named.some(({ exertedBy }) => !exertedBy) ? UNNAMED_AGENTS : forces.some(isAcceleration) ? ALL_RIGHT_WITH_A : ALL_RIGHT;
  return sizeAdvice(forces);
}
