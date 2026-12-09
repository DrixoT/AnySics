import type { Analysis, Finding, Force, StudentForce } from "../analyze/api";
import { ACCELERATION, bodyAcceleration, isAcceleration } from "./acceleration";
import { CHECK_ANGLE_DEG } from "./aim";

/** Glyphs the force ring offers that are not forces: motion streaks and wind. Drawn, they are always extra. */
export const NOT_FORCES: StudentForce["type"][] = ["motion", "air"];

const turn = (deg: number) => ((deg % 360) + 360) % 360;
/** How far apart two directions are, in degrees, from 0 to 180. */
export const angleDifference = (first: number, second: number) => Math.abs(turn(first - second + 180) - 180);

function finding(kind: Finding["kind"], student: StudentForce | null, ref: Force | null, bodyId: string, forceType: StudentForce["type"]): Finding {
  return { kind, bodyId, forceType, studentForceId: student?.id ?? null, expectedAngleDeg: ref?.angleDeg ?? null, expectedMagnitude: ref?.magnitude ?? null, question: "", explanation: "" };
}

/** A typed size more than 5% off the real one (any size where the real one is zero); no size typed is not judged. */
const wrongSize = (size: number | undefined, real: number) => size != null && ((real === 0 && size !== 0) || (real !== 0 && Math.abs(size - real) / real > 0.05));

/**
 * The backend's compare (backend/app/solver/compare.py), rule for rule, so an edit made after a check can be judged at
 * once against that check's correct forces: block by block and kind by kind, each arrow matched to the force of its
 * kind with the same agent, else to the one closest in direction; more than 10° off is misdirected, an agent named but
 * not the force's is wrong (one not named yet is not judged), and with `sizes` a typed size more than 5% off is wrong.
 * Then each body's `a` against its real acceleration (see `judgeAccelerations`). The findings carry no words: the
 * check's hints are the backend's.
 */
export function judgeForces(reference: Analysis, forces: StudentForce[], sizes: boolean): Finding[] {
  const unmatched = [...reference.forces], findings: Finding[] = [];
  for (const student of forces) {
    if (isAcceleration(student)) continue;
    const candidates = unmatched.filter((ref) => ref.bodyId === student.bodyId && ref.type === student.type);
    if (NOT_FORCES.includes(student.type) || !candidates.length) {
      const appliedThere = reference.forces.some((ref) => ref.bodyId === student.bodyId && ref.type === "applied");
      findings.push(finding(student.type === "applied" && !appliedThere ? "optional" : "extra", student, null, student.bodyId, student.type));
      continue;
    }
    const ref = candidates.find((item) => item.exertedBy === student.exertedBy)
      ?? candidates.reduce((best, item) => angleDifference(student.angleDeg, item.angleDeg) < angleDifference(student.angleDeg, best.angleDeg) ? item : best);
    unmatched.splice(unmatched.indexOf(ref), 1);
    const kind: Finding["kind"] | null = angleDifference(student.angleDeg, ref.angleDeg) > CHECK_ANGLE_DEG ? "misdirected"
      : student.exertedBy && student.exertedBy !== ref.exertedBy ? "wrong_agent"
      : ref.optional ? "optional"
      : sizes && wrongSize(student.magnitude, ref.magnitude) ? "wrong_magnitude"
      : null;
    if (kind) findings.push(finding(kind, student, ref, student.bodyId, student.type));
  }
  for (const ref of unmatched) findings.push(finding(ref.optional ? "optional" : "missing", null, ref, ref.bodyId, ref.type));
  return [...findings, ...judgeAccelerations(reference, forces, sizes)];
}

/**
 * The `a` arrows against each body's real acceleration (compare.py's `_accelerations`): one per accelerating body,
 * within CHECK_ANGLE_DEG of its direction and, with `sizes`, a typed size within 5%. An accelerating body with no `a`
 * misses it; an `a` on a body whose forces cancel, or a second one, is extra.
 */
export function judgeAccelerations(reference: Analysis, forces: StudentForce[], sizes: boolean): Finding[] {
  const findings: Finding[] = [], drawn = new Set<string>();
  const accelerationFinding = (kind: Finding["kind"], bodyId: string, studentForceId: string | null, real: ReturnType<typeof bodyAcceleration>): Finding =>
    ({ kind, bodyId, forceType: ACCELERATION, studentForceId, expectedAngleDeg: real?.angleDeg ?? null, expectedMagnitude: real?.size ?? null, question: "", explanation: "" });
  for (const student of forces.filter(isAcceleration)) {
    const real = bodyAcceleration(reference, student.bodyId);
    if (!real || drawn.has(student.bodyId)) { findings.push(accelerationFinding("extra", student.bodyId, student.id, null)); continue; }
    drawn.add(student.bodyId);
    const kind = angleDifference(student.angleDeg, real.angleDeg) > CHECK_ANGLE_DEG ? "misdirected" : sizes && wrongSize(student.magnitude, real.size) ? "wrong_magnitude" : null;
    if (kind) findings.push(accelerationFinding(kind, student.bodyId, student.id, real));
  }
  for (const { bodyId } of reference.motion) {
    const real = bodyAcceleration(reference, bodyId);
    if (real && !drawn.has(bodyId)) { drawn.add(bodyId); findings.push(accelerationFinding("missing", bodyId, null, real)); }
  }
  return findings;
}
