import type { Finding, StudentForce } from "../analyze/api";
import { forceNames } from "../glyphs/forces";
import { bodyNoun } from "../scene/geometry";
import type { Scene } from "../scene/types";
import { blockingFindings, correctForces } from "./feedback";
import { momentOf, type Frame, type Moment } from "./frame";
import { forcesOnly } from "./acceleration";

/** The marks a force's moment can take, in the order its chip shows them and the M key steps through them. */
export const MOMENTS: Moment[] = ["out", "in", "none"];

/** A mark's name, as its button says it: out of the page (⊙), into it (⊗), or none. */
export const MOMENT_NAMES: Record<Moment, string> = { out: "Out of the page", in: "Into the page", none: "No moment" };
/** What each mark means, as its button's tooltip says it. */
export const MOMENT_TIPS: Record<Moment, string> = {
  out: "Out of the page: it turns the body counter-clockwise about the origin",
  in: "Into the page: it turns the body clockwise about the origin",
  none: "No moment: its line passes through the origin",
};

/** The mark the M key gives next (Shift+M the one before): out, in, none, then no mark again. */
export function nextMoment(moment: Moment | undefined, back = false): Moment | undefined {
  const ring: (Moment | undefined)[] = [undefined, ...MOMENTS], index = Math.max(0, ring.indexOf(moment));
  return ring[(index + (back ? ring.length - 1 : 1)) % ring.length];
}

/**
 * The check's verdicts on the moments marked in the Axes step: a wrong_moment finding on every arrow that is otherwise
 * right and whose mark is not its moment about the origin, taken as drawn (from where it acts, the way it points). An
 * arrow with no mark gets none, and an arrow already flagged keeps its one flag.
 */
export function momentFindings(scene: Scene, forces: StudentForce[], findings: Finding[], frame: Frame | null): Finding[] {
  if (!frame) return [];
  // The `a` arrow is no force: it has no moment to mark.
  return forcesOnly(correctForces(forces, findings)).flatMap((force) => {
    const real = momentOf(scene, force, frame), body = scene.bodies.find(({ id }) => id === force.bodyId);
    if (!force.moment || !real || !body || real === force.moment) return [];
    const name = `${bodyNoun(body)} ${body.label}`, what = `the ${forceNames[force.type].toLowerCase()}`;
    const question = force.moment === "none" ? `Does the line of ${what} really pass through your origin?`
      : real === "none" ? `Where does the line of ${what} pass, compared with your origin?`
      : `Which way would ${what} alone turn ${name} about your origin?`;
    const explanation = real === "none" ? `Its line passes through your origin, so its lever arm is zero and it has no moment there.`
      : real === "out" ? `About your origin it turns ${name} counter-clockwise, so its moment r × F points out of the page.`
      : `About your origin it turns ${name} clockwise, so its moment r × F points into the page.`;
    return [{ kind: "wrong_moment" as const, bodyId: force.bodyId, forceType: force.type, studentForceId: force.id, expectedAngleDeg: null, expectedMagnitude: null, question, explanation }];
  });
}

/**
 * The advice beside Check in the Axes step once no force is wrong (`findings` holds the moments' verdicts too): fix a
 * flagged moment, mark the ones left, or play the forces on the axes. Null while a force is still wrong, so the check's
 * own advice stands.
 */
export function momentAdvice(forces: StudentForce[], findings: Finding[], canPlay: boolean): string | null {
  const blocking = blockingFindings(findings);
  if (blocking.some(({ kind }) => kind !== "wrong_moment")) return null;
  if (blocking.length) return "Every force is right, but a flagged moment is not: about your origin, does that force turn the body counter-clockwise, clockwise or not at all?";
  if (forcesOnly(forces).some((force) => !force.moment)) return "Every force is right. Tap each arrow and mark its moment about your origin: out of the page, into it or none. Then press the check again.";
  return canPlay ? "Every force and every moment is right. Press Play my forces to see ΣF = m·a written on your axes." : "Every force and every moment is right.";
}
