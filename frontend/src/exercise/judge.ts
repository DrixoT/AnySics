import type { Analysis, Finding, Force, StudentForce } from "../analyze/api";

/** Glyphs the force ring offers that are not forces: motion streaks and wind. Drawn, they are always extra. */
export const NOT_FORCES: StudentForce["type"][] = ["motion", "air"];

const turn = (deg: number) => ((deg % 360) + 360) % 360;
/** How far apart two directions are, in degrees, from 0 to 180. */
export const angleDifference = (first: number, second: number) => Math.abs(turn(first - second + 180) - 180);

function finding(kind: Finding["kind"], student: StudentForce | null, ref: Force | null, bodyId: string, forceType: StudentForce["type"]): Finding {
  return { kind, bodyId, forceType, studentForceId: student?.id ?? null, expectedAngleDeg: ref?.angleDeg ?? null, expectedMagnitude: ref?.magnitude ?? null, question: "", explanation: "" };
}

/**
 * The backend's compare (backend/app/solver/compare.py), rule for rule, so an edit made after a check can be judged at
 * once against that check's correct forces: block by block and kind by kind, each arrow matched to the force of its
 * kind with the same agent, else to the one closest in direction; more than 10° off is misdirected, an agent named but
 * not the force's is wrong (one not named yet is not judged), and with `sizes` a typed size more than 5% off is wrong.
 * The findings carry no words: the check's hints are the backend's.
 */
export function judgeForces(reference: Analysis, forces: StudentForce[], sizes: boolean): Finding[] {
  const unmatched = [...reference.forces], findings: Finding[] = [];
  for (const student of forces) {
    const candidates = unmatched.filter((ref) => ref.bodyId === student.bodyId && ref.type === student.type);
    if (NOT_FORCES.includes(student.type) || !candidates.length) {
      const appliedThere = reference.forces.some((ref) => ref.bodyId === student.bodyId && ref.type === "applied");
      findings.push(finding(student.type === "applied" && !appliedThere ? "optional" : "extra", student, null, student.bodyId, student.type));
      continue;
    }
    const ref = candidates.find((item) => item.exertedBy === student.exertedBy)
      ?? candidates.reduce((best, item) => angleDifference(student.angleDeg, item.angleDeg) < angleDifference(student.angleDeg, best.angleDeg) ? item : best);
    unmatched.splice(unmatched.indexOf(ref), 1);
    const size = student.magnitude;
    const kind: Finding["kind"] | null = angleDifference(student.angleDeg, ref.angleDeg) > 10 ? "misdirected"
      : student.exertedBy && student.exertedBy !== ref.exertedBy ? "wrong_agent"
      : ref.optional ? "optional"
      : sizes && size != null && ((ref.magnitude === 0 && size !== 0) || (ref.magnitude !== 0 && Math.abs(size - ref.magnitude) / ref.magnitude > 0.05)) ? "wrong_magnitude"
      : null;
    if (kind) findings.push(finding(kind, student, ref, student.bodyId, student.type));
  }
  for (const ref of unmatched) findings.push(finding(ref.optional ? "optional" : "missing", null, ref, ref.bodyId, ref.type));
  return findings;
}
