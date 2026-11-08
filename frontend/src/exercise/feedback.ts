import type { Finding, StudentForce } from "../analyze/api";

export function exerciseFindingKey(finding: Finding) {
  return `${finding.bodyId}:${finding.forceType}:${finding.kind}${finding.studentForceId ? `:${finding.studentForceId}` : ""}`;
}

export type FeedbackFlag = { key: string; findings: Finding[]; steps: number };

export function feedbackFlags(findings: Finding[]): FeedbackFlag[] {
  const flags: FeedbackFlag[] = [];
  for (const finding of findings) {
    const key = finding.kind === "missing" ? `${finding.bodyId}:missing` : exerciseFindingKey(finding);
    const existing = flags.find((flag) => flag.key === key);
    if (existing) existing.findings.push(finding);
    else flags.push({ key, findings: [finding], steps: 3 });
  }
  return flags.map((flag) => ({ ...flag, steps: flag.findings[0].kind === "missing" ? flag.findings.length + 2 : 3 }));
}

/** The line under the overlay step, where the dashed reference arrows appear. */
export const OVERLAY_LINE = "Dashed arrows show the expected forces.";

export function feedbackMessage(flag: FeedbackFlag, step: number) {
  if (step === 1) return flag.findings[0].question;
  if (step === flag.steps) return OVERLAY_LINE;
  if (step <= 1 || step > flag.steps) return null;
  return flag.findings[flag.findings[0].kind === "missing" ? step - 2 : 0].explanation;
}

export function correctForces(forces: StudentForce[], findings: Finding[]) {
  return forces.filter((force) => !findings.some((finding) => finding.studentForceId === force.id || (!finding.studentForceId && finding.bodyId === force.bodyId && finding.forceType === force.type)));
}

export function nextFeedbackStep(current: number, sameFlag: boolean, steps = 3) {
  if (!sameFlag) return { active: true, step: 1 };
  if (current >= steps) return { active: false, step: 0 };
  return { active: true, step: current + 1 };
}
