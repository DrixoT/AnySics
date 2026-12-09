import { describe, expect, it } from "vitest";
import type { Finding, StudentForce } from "../analyze/api";
import { presets } from "../scene/presets";
import { BODY_SIZE } from "../scene/geometry";
import { frameOf } from "./frame";
import { feedbackFlags, feedbackMessage } from "./feedback";
import { momentAdvice, momentFindings, nextMoment } from "./moments";

const scene = structuredClone(presets[1]), id = scene.bodies[0].id, frame = frameOf(scene, {})!, bottom = { x: 0, y: BODY_SIZE / 2 };
const force = (forceId: string, type: StudentForce["type"], angleDeg: number, moment?: StudentForce["moment"], at?: { x: number; y: number }): StudentForce =>
  ({ id: forceId, bodyId: id, type, exertedBy: type === "gravity" ? "earth" : "s1", angleDeg, ...(moment ? { moment } : {}), ...(at ? { at } : {}) });

describe("moments in the Axes step", () => {
  it("step out, in, none and back to no mark with M, the other way with Shift+M", () => {
    expect([undefined, "out", "in", "none"].map((moment) => nextMoment(moment as StudentForce["moment"]))).toEqual(["out", "in", "none", undefined]);
    expect(nextMoment(undefined, true)).toBe("none");
    expect(nextMoment("out", true)).toBeUndefined();
  });

  it("flag only a marked moment that is wrong, on an arrow otherwise right", () => {
    const weight = force("w", "gravity", 270, "none"), friction = force("f", "friction", 30, "in", bottom), normal = force("n", "normal", 120, "out", bottom), unmarked = force("u", "friction", 30, undefined, bottom);
    const found = momentFindings(scene, [weight, friction, normal, unmarked], [], frame);
    expect(found.map(({ studentForceId, kind }) => [studentForceId, kind])).toEqual([["f", "wrong_moment"], ["n", "wrong_moment"]]);
    expect(found[0].question).toBe("Which way would the friction alone turn block A about your origin?");
    expect(found[0].explanation).toContain("counter-clockwise, so its moment r × F points out of the page");
    expect(found[1].question).toBe("Where does the line of the normal force pass, compared with your origin?");
    expect(found[1].explanation).toContain("no moment there");
    // An arrow already flagged keeps that one flag.
    const misdirected: Finding = { kind: "misdirected", bodyId: id, forceType: "friction", studentForceId: "f", expectedAngleDeg: 30, expectedMagnitude: null, question: "", explanation: "" };
    expect(momentFindings(scene, [friction], [misdirected], frame)).toEqual([]);
    // About the middle of the base, the friction there has none, and a mark of none says so.
    expect(momentFindings(scene, [force("f", "friction", 30, "none", bottom)], [], frameOf(scene, { origin: { bodyId: id, at: bottom } }))).toEqual([]);
  });

  it("open on their question, then their explanation, with no dashed arrows", () => {
    // About the middle of its base, the weight turns the block: a mark of none is wrong there.
    const base = frameOf(scene, { origin: { bodyId: id, at: bottom } }), [finding] = momentFindings(scene, [force("w", "gravity", 270, "none")], [], base), [flag] = feedbackFlags([finding]);
    expect(finding.question).toBe("Does the line of the weight really pass through your origin?");
    expect(flag.steps).toBe(2);
    expect([1, 2, 3].map((step) => feedbackMessage(flag, step))).toEqual([finding.question, finding.explanation, null]);
  });

  it("advise the next step once every force is right", () => {
    const marked = [force("w", "gravity", 270, "none")], [wrong] = momentFindings(scene, [force("w", "gravity", 270, "in")], [], frame);
    expect(momentAdvice(marked, [], true)).toBe("Every force and every moment is right. Press Play my forces to see ΣF = m·a written on your axes.");
    expect(momentAdvice(marked, [], false)).toBe("Every force and every moment is right.");
    // The acceleration (a) is no force: it takes no moment mark, and none is asked for.
    const accel: StudentForce = { id: "acc", bodyId: id, type: "acceleration", exertedBy: "", angleDeg: 210 };
    expect(momentAdvice([...marked, accel], [], false)).toBe("Every force and every moment is right.");
    expect(momentFindings(scene, [...marked, { ...accel, moment: "out" }], [], frame)).toEqual([]);
    expect(momentAdvice([force("w", "gravity", 270)], [], true)).toContain("Tap each arrow and mark its moment about your origin");
    expect(momentAdvice(marked, [wrong], true)).toContain("a flagged moment is not");
    // A force still wrong: the check's own advice stands.
    expect(momentAdvice(marked, [{ ...wrong, kind: "missing", studentForceId: null }], true)).toBeNull();
  });
});
