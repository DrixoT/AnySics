import { describe, expect, it } from "vitest";
import type { Analysis, Force, StudentForce } from "../analyze/api";
import { angleDifference, judgeAccelerations, judgeForces } from "./judge";

// The backend's compare tests (backend/tests/test_compare.py), case for case: the app judges an edit by the same rules.
const analysis = (forces: Force[]): Analysis => ({ supported: true, forces, drive: 0, maxStaticFriction: 0, regime: "static", acceleration: 0, motion: [], hint: "" });
const weight: Force = { bodyId: "a", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null };
const normal: Force = { bodyId: "a", type: "normal", magnitude: 16.9744, angleDeg: 120, exertedBy: "s1", regime: null };
const reference = analysis([weight, normal]);
const arrow = (values: Partial<StudentForce> = {}): StudentForce => ({ id: "sf1", bodyId: "a", type: "gravity", exertedBy: "earth", angleDeg: 270, magnitude: 19.6, ...values });
const verdicts = (found: ReturnType<typeof judgeForces>) => found.map(({ kind, forceType, studentForceId }) => [kind, forceType, studentForceId]);

describe("judging the student's arrows as the backend does", () => {
  it("measures directions the short way round", () => {
    expect(angleDifference(359, 1)).toBe(2);
    expect(angleDifference(-90, 270)).toBe(0);
    expect(angleDifference(10, 190)).toBe(180);
  });

  it("finds a force no arrow gives missing, and an arrow with no force of its kind extra", () => {
    expect(verdicts(judgeForces(reference, [], true))).toEqual([["missing", "gravity", null], ["missing", "normal", null]]);
    expect(judgeForces(reference, [], true).map(({ expectedAngleDeg }) => expectedAngleDeg)).toEqual([270, 120]);
    const [extra] = judgeForces(reference, [arrow({ type: "tension" })], true);
    expect([extra.kind, extra.expectedMagnitude]).toEqual(["extra", null]);
    expect(verdicts(judgeForces(reference, [arrow({ type: "motion", exertedBy: "" })], true))[0]).toEqual(["extra", "motion", "sf1"]);
  });

  it("leaves a push the scene does not give, and a force the laws leave open, optional", () => {
    expect(judgeForces(reference, [arrow({ type: "applied", exertedBy: "hand", angleDeg: 30 })], true)[0].kind).toBe("optional");
    const open = analysis([{ bodyId: "a", type: "friction", magnitude: 3, angleDeg: 0, exertedBy: "s1", regime: "static", optional: true }]);
    expect(judgeForces(open, [arrow({ type: "friction", angleDeg: 30, exertedBy: "s1" })], true)[0].kind).toBe("misdirected");
    expect(judgeForces(open, [arrow({ type: "friction", angleDeg: 0, exertedBy: "s2" })], true)[0].kind).toBe("wrong_agent");
    expect(judgeForces(open, [arrow({ type: "friction", angleDeg: 0, exertedBy: "s1" })], true)[0].kind).toBe("optional");
    expect(verdicts(judgeForces(open, [], true))).toEqual([["optional", "friction", null]]);
  });

  it("flags an arrow more than 10° off, and an agent named wrong but not one left unnamed", () => {
    const [misdirected] = judgeForces(reference, [arrow({ angleDeg: 250 })], true);
    expect([misdirected.kind, misdirected.expectedAngleDeg]).toEqual(["misdirected", 270]);
    expect(judgeForces(reference, [arrow({ angleDeg: 261 }), arrow({ id: "sf2", type: "normal", exertedBy: "s1", angleDeg: 120, magnitude: undefined })], true)).toEqual([]);
    expect(judgeForces(reference, [arrow({ exertedBy: "moon" })], true)[0].kind).toBe("wrong_agent");
    expect(judgeForces(reference, [arrow({ exertedBy: "" }), arrow({ id: "sf2", type: "normal", exertedBy: "", angleDeg: 120, magnitude: undefined })], true)).toEqual([]);
  });

  it("judges a typed size only with sizes, within 5%", () => {
    const both = (magnitude?: number) => [arrow({ magnitude }), arrow({ id: "sf2", type: "normal", exertedBy: "s1", angleDeg: 120, magnitude: undefined })];
    expect(verdicts(judgeForces(reference, both(25), true))).toEqual([["wrong_magnitude", "gravity", "sf1"]]);
    expect(judgeForces(reference, both(25), false)).toEqual([]);
    expect(judgeForces(reference, both(20), true)).toEqual([]);
    expect(judgeForces(reference, both(undefined), true)).toEqual([]);
    const still = analysis([{ ...weight, type: "friction", magnitude: 0, exertedBy: "s1" }]);
    expect(judgeForces(still, [arrow({ type: "friction", exertedBy: "s1", magnitude: 1 })], true)[0].kind).toBe("wrong_magnitude");
  });

  it("matches an arrow to the force of its kind with its agent, else to the one closest in direction", () => {
    // Block B under block A: the floor pushes it up, A pushes it down.
    const under = analysis([
      { bodyId: "b", type: "normal", magnitude: 40, angleDeg: 90, exertedBy: "s1", regime: null },
      { bodyId: "b", type: "normal", magnitude: 20, angleDeg: 270, exertedBy: "a", regime: null },
    ]);
    const down = arrow({ bodyId: "b", type: "normal", exertedBy: "", angleDeg: 265, magnitude: undefined });
    expect(verdicts(judgeForces(under, [down], true))).toEqual([["missing", "normal", null]]);
    expect(judgeForces(under, [down], true)[0].expectedAngleDeg).toBe(90);
    // Named the floor, it is matched to the floor's push and points the wrong way.
    expect(verdicts(judgeForces(under, [{ ...down, exertedBy: "s1" }], true))).toEqual([["misdirected", "normal", "sf1"], ["missing", "normal", null]]);
  });
});

// The backend's acceleration tests (backend/tests/test_acceleration.py): the student's `a` arrow, judged after the forces.
describe("judging the student's acceleration arrow (a)", () => {
  const sliding: Analysis = { ...reference, regime: "moving", acceleration: 3.2, motion: [{ bodyId: "a", directionDeg: 210 }] };
  const forces = [arrow(), arrow({ id: "sf2", type: "normal", exertedBy: "s1", angleDeg: 120, magnitude: undefined })];
  const a = (values: Partial<StudentForce> = {}) => arrow({ id: "sfa", type: "acceleration", exertedBy: "", angleDeg: 210, magnitude: undefined, ...values });

  it("finds a body that speeds up with no `a` missing it, after its forces, and one that keeps still with none needs none", () => {
    const [missing] = judgeForces(sliding, forces, true);
    expect([missing.kind, missing.forceType, missing.studentForceId, missing.expectedAngleDeg, missing.expectedMagnitude]).toEqual(["missing", "acceleration", null, 210, 3.2]);
    expect(verdicts(judgeForces(sliding, [], true))).toEqual([["missing", "gravity", null], ["missing", "normal", null], ["missing", "acceleration", null]]);
    expect(judgeForces(reference, forces, true)).toEqual([]);
  });

  it("takes an `a` within 10° of the net force's way, and flags one further off with the way it points", () => {
    expect(judgeForces(sliding, [...forces, a({ angleDeg: 219 })], true)).toEqual([]);
    const [turned] = judgeForces(sliding, [...forces, a({ angleDeg: 30 })], true);
    expect([turned.kind, turned.studentForceId, turned.expectedAngleDeg]).toEqual(["misdirected", "sfa", 210]);
  });

  it("judges its size in m/s² only with sizes, within 5%", () => {
    expect(verdicts(judgeForces(sliding, [...forces, a({ magnitude: 5 })], true))).toEqual([["wrong_magnitude", "acceleration", "sfa"]]);
    expect(judgeForces(sliding, [...forces, a({ magnitude: 5 })], false)).toEqual([]);
    expect(judgeForces(sliding, [...forces, a({ magnitude: 3.3 })], true)).toEqual([]);
    expect(judgeForces(sliding, [...forces, a()], true)).toEqual([]);
  });

  it("finds an `a` on a body whose forces cancel, or a second one, extra", () => {
    const [still] = judgeForces(reference, [...forces, a()], true);
    expect([still.kind, still.forceType, still.studentForceId, still.expectedAngleDeg]).toEqual(["extra", "acceleration", "sfa", null]);
    expect(verdicts(judgeAccelerations(sliding, [a(), a({ id: "sfb" })], true))).toEqual([["extra", "acceleration", "sfb"]]);
    // A motion entry with no size of its own takes the scene's; one with none at all leaves the body still.
    expect(verdicts(judgeAccelerations({ ...sliding, acceleration: 0 }, [a()], true))).toEqual([["extra", "acceleration", "sfa"]]);
  });

  it("never takes an `a` for a force, or a force for an `a`", () => {
    expect(verdicts(judgeForces(sliding, [a(), a({ id: "sfb", type: "gravity", angleDeg: 270 })], true)))
      .toEqual([["missing", "normal", null]]);
  });
});
