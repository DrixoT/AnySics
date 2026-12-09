import type { Finding, StudentForce } from "../analyze/api";

export function exerciseFindingKey(finding: Finding) {
  return `${finding.bodyId}:${finding.forceType}:${finding.kind}${finding.studentForceId ? `:${finding.studentForceId}` : ""}`;
}

export type FeedbackFlag = { key: string; findings: Finding[]; steps: number };

export const blockingFindings = (findings: Finding[]) => findings.filter((finding) => finding.kind !== "optional");

/**
 * Whether a flag ends on the overlay step, the dashed reference arrows over its body: every flag on a force, except an
 * optional one and a moment's (the right forces would not say which way one turns the body).
 */
export const overlaid = (flag: FeedbackFlag) => flag.findings[0].kind !== "optional" && flag.findings[0].kind !== "wrong_moment";

/** Whether a finding is about the body's acceleration (the student's `a` arrow), not one of its forces. */
export const aboutAcceleration = (finding: Finding) => finding.forceType === "acceleration";

/**
 * The flags for a check's findings: one per finding on an arrow, and one per body for its missing forces, with a step
 * for each one's explanation. A missing acceleration has its own flag: it is no force, and its overlay is its own.
 */
export function feedbackFlags(findings: Finding[]): FeedbackFlag[] {
  const flags: FeedbackFlag[] = [];
  for (const finding of findings) {
    const key = finding.kind === "missing" && !aboutAcceleration(finding) ? `${finding.bodyId}:missing` : exerciseFindingKey(finding);
    const existing = flags.find((flag) => flag.key === key);
    if (existing) existing.findings.push(finding);
    else flags.push({ key, findings: [finding], steps: 3 });
  }
  return flags.map((flag) => ({ ...flag, steps: flag.findings[0].kind === "missing" ? flag.findings.length + 2 : overlaid(flag) ? 3 : 2 }));
}

/** The line under the overlay step, where the dashed reference arrows appear. */
export const OVERLAY_LINE = "Dashed arrows show the expected forces.";
/** Its line for a flag on the acceleration, whose overlay is the expected `a` alone. */
export const ACCELERATION_OVERLAY_LINE = "The dashed a shows the expected acceleration.";

/**
 * Whether a flag's overlay is the body's expected acceleration (a missing, turned or missized `a`) rather than its
 * forces: an `a` drawn on a body whose forces cancel has none to show, so its overlay shows those forces instead.
 */
export const accelerationOverlay = (flag: FeedbackFlag) => aboutAcceleration(flag.findings[0]) && flag.findings[0].expectedAngleDeg !== null;

export function feedbackMessage(flag: FeedbackFlag, step: number) {
  if (step === 1) return flag.findings[0].question;
  if (!overlaid(flag)) return step === 2 ? flag.findings[0].explanation : null;
  if (step === flag.steps) return accelerationOverlay(flag) ? ACCELERATION_OVERLAY_LINE : OVERLAY_LINE;
  if (step <= 1 || step > flag.steps) return null;
  return flag.findings[flag.findings[0].kind === "missing" ? step - 2 : 0].explanation;
}

/** The arrows a check found right: no finding on them or on their kind of force on their body, and none `unjudged` since. */
export function correctForces(forces: StudentForce[], findings: Finding[], unjudged: string[] = []) {
  return forces.filter((force) => !unjudged.includes(force.id) && !findings.some((finding) => finding.studentForceId === force.id || (!finding.studentForceId && finding.kind !== "optional" && finding.bodyId === force.bodyId && finding.forceType === force.type)));
}

export function optionalForces(forces: StudentForce[], findings: Finding[]) {
  return forces.filter((force) => findings.some((finding) => finding.kind === "optional" && finding.studentForceId === force.id));
}

export type CheckCounts = { correct: number; wrong: number; missing: number; optional: number };

/** Counts shown beside the Check button: correct drawn forces, wrong drawn forces, missing forces, and optional findings. */
export function checkCounts(forces: StudentForce[], findings: Finding[], unjudged: string[] = []): CheckCounts {
  return {
    correct: correctForces(forces, findings, unjudged).length,
    wrong: findings.filter((finding) => finding.kind !== "optional" && finding.kind !== "missing").length,
    missing: findings.filter((finding) => finding.kind === "missing").length,
    optional: findings.filter((finding) => finding.kind === "optional").length,
  };
}

export function nextFeedbackStep(current: number, sameFlag: boolean, steps = 3) {
  if (!sameFlag) return { active: true, step: 1 };
  if (current >= steps) return { active: false, step: 0 };
  return { active: true, step: current + 1 };
}

/**
 * How strongly a student arrow draws. With a flag open, arrows it is not about dim to .4 and, at its overlay step,
 * its block's arrows fade to .25 under the dashed reference. After a check nothing else dims, so ✓ arrows read as
 * active; before one, a focused arrow dims the rest.
 */
export function arrowOpacity(force: StudentForce, { focusId, checked, flag, step }: { focusId: string | null; checked: boolean; flag?: FeedbackFlag; step: number }) {
  if (flag && step >= 1) {
    if (overlaid(flag) && step === flag.steps && flag.findings[0].bodyId === force.bodyId) return .25;
    return flag.findings.some((finding) => finding.studentForceId === force.id || (!finding.studentForceId && finding.bodyId === force.bodyId)) ? 1 : .4;
  }
  return !checked && focusId && focusId !== force.id ? .4 : 1;
}
