import { describe, expect, it } from "vitest";
import type { Analysis, Finding, Force, StudentForce } from "../analyze/api";
import { presets } from "../scene/presets";
import { frameOf } from "./frame";
import { ALL_RIGHT, ALL_RIGHT_WITH_A, CHECK_AGAIN, UNNAMED_AGENTS, allRight, judgeLive, liveAdvice, sizeAdvice, type CheckRecord } from "./live";

// Block A sliding down the 30° slope: its weight, the slope's push and friction up the slope.
const scene = structuredClone(presets[1]), a = scene.bodies[0].id;
const force = (type: Force["type"], angleDeg: number, exertedBy: string, magnitude: number): Force => ({ bodyId: a, type, angleDeg, exertedBy, magnitude, regime: null });
const reference: Analysis = { supported: true, forces: [force("gravity", 270, "earth", 19.6), force("normal", 120, "s1", 16.97), force("friction", 30, "s1", 3.39)], drive: 0, maxStaticFriction: 0, regime: "moving", acceleration: 3.2, motion: [], hint: "" };
const arrow = (id: string, type: StudentForce["type"], angleDeg: number, values: Partial<StudentForce> = {}): StudentForce => ({ id, bodyId: a, type, exertedBy: "", angleDeg, ...values });
const flag = (kind: Finding["kind"], forceType: Finding["forceType"], studentForceId: string | null, expectedAngleDeg: number | null): Finding =>
  ({ kind, bodyId: a, forceType, studentForceId, expectedAngleDeg, expectedMagnitude: null, question: `Which way does the ${forceType} point?`, explanation: `The checked words on the ${forceType}.` });

const weight = arrow("w", "gravity", 270), normal = arrow("n", "normal", 120), friction = arrow("f", "friction", 210);
const misdirected = flag("misdirected", "friction", "f", 30);
const record = (values: Partial<CheckRecord> = {}): CheckRecord => ({
  scene, step: "forces", reference, judge: "solver", sizes: false, frame: null, forces: [weight, normal, friction], findings: [misdirected], advice: "Picture block A with no friction and see which way it would slide.", ...values,
});
const swap = (forces: StudentForce[], next: StudentForce) => forces.map((item) => item.id === next.id ? next : item);

describe("judging an edit at once against the check that stands", () => {
  it("turns a fixed arrow's flag into a check mark", () => {
    const fixed = judgeLive(record(), swap([weight, normal, friction], { ...friction, angleDeg: 30 }));
    expect(fixed).toEqual({ findings: [], unjudged: [], open: 0 });
    expect(allRight(fixed)).toBe(true);
  });

  it("leaves an arrow changed into anything not right unjudged, and gives a checked one its flag and words back", () => {
    const turned = judgeLive(record(), swap([weight, normal, friction], { ...friction, angleDeg: 150 }));
    expect(turned).toEqual({ findings: [], unjudged: ["f"], open: 0 });
    expect(allRight(turned)).toBe(false);
    const back = judgeLive(record(), [weight, normal, friction]);
    expect(back.findings).toEqual([misdirected]);
    expect(back.findings[0]).toBe(misdirected);
    // A right arrow turned wrong loses its mark the same way: its flag's words would come from a check.
    expect(judgeLive(record(), swap([weight, normal, friction], { ...weight, angleDeg: 200 })).unjudged).toEqual(["w"]);
  });

  it("judges an agent only once one is named", () => {
    const checked = record({ forces: [weight, normal, { ...friction, angleDeg: 30 }], findings: [] });
    expect(judgeLive(checked, [weight, { ...normal, exertedBy: "s1" }, { ...friction, angleDeg: 30 }])).toEqual({ findings: [], unjudged: [], open: 0 });
    expect(judgeLive(checked, [weight, { ...normal, exertedBy: "earth" }, { ...friction, angleDeg: 30 }]).unjudged).toEqual(["n"]);
  });

  it("drops a missing flag once an arrow gives the force, and leaves a force taken out open", () => {
    const missing = flag("missing", "friction", null, 30);
    const checked = record({ forces: [weight, normal], findings: [missing] });
    expect(judgeLive(checked, [weight, normal]).findings).toEqual([missing]);
    expect(judgeLive(checked, [weight, normal, { ...friction, angleDeg: 30 }])).toEqual({ findings: [], unjudged: [], open: 0 });
    // A new arrow pointing the wrong way takes the flag's place but waits for the next check.
    expect(judgeLive(checked, [weight, normal, friction])).toEqual({ findings: [], unjudged: ["f"], open: 0 });
    // A right arrow taken out leaves its force open, with no words for a flag until the next check.
    expect(judgeLive(checked, [weight])).toEqual({ findings: [missing], unjudged: [], open: 1 });
  });

  it("judges a typed size only where the check did: the Sizes step, on the solver's answer", () => {
    const right = [weight, normal, { ...friction, angleDeg: 30 }], sized = swap(right, { ...weight, magnitude: 30 });
    expect(judgeLive(record({ forces: right, findings: [] }), sized).unjudged).toEqual([]);
    expect(judgeLive(record({ step: "sizes", sizes: true, forces: right, findings: [] }), sized).unjudged).toEqual(["w"]);
    expect(judgeLive(record({ step: "sizes", sizes: true, forces: right, findings: [] }), swap(right, { ...weight, magnitude: 19.5 })).unjudged).toEqual([]);
  });

  it("judges a moment mark about the check's origin in the Axes step", () => {
    // About the block's centre every force drawn from it has no moment.
    const right = [weight, normal, { ...friction, angleDeg: 30 }], frame = frameOf(scene, {});
    const checked = record({ step: "axes", frame, forces: right, findings: [] });
    expect(judgeLive(checked, swap(right, { ...weight, moment: "none" })).unjudged).toEqual([]);
    expect(judgeLive(checked, swap(right, { ...weight, moment: "out" })).unjudged).toEqual(["w"]);
  });
});

describe("the advice after an edit", () => {
  const forces = [weight, normal, friction];
  it("keeps the check's own while the verdicts are as it left them", () => {
    expect(liveAdvice(record(), forces, judgeLive(record(), forces))).toBe(record().advice);
  });
  it("asks for a new check while something changed waits to be judged", () => {
    const turned = swap(forces, { ...friction, angleDeg: 150 });
    expect(liveAdvice(record(), turned, judgeLive(record(), turned))).toBe(CHECK_AGAIN);
  });
  it("gives the next step once every arrow is right, asking first for the agents not named", () => {
    const fixed = swap(forces, { ...friction, angleDeg: 30 });
    expect(liveAdvice(record(), fixed, judgeLive(record(), fixed))).toBe(UNNAMED_AGENTS);
    const named = fixed.map((item) => ({ ...item, exertedBy: item.type === "gravity" ? "earth" : "s1" }));
    expect(liveAdvice(record(), named, judgeLive(record(), named))).toBe(ALL_RIGHT);
    expect(liveAdvice(record({ judge: "ai" }), fixed, judgeLive(record({ judge: "ai" }), fixed))).toBe("The AI checked this setup, since the solver doesn't cover it yet. Every arrow matches what the AI expects here, though sizes are not judged for this setup.");
  });
  it("points to the flags left once one is fixed", () => {
    const missing = flag("missing", "normal", null, 120), checked = record({ forces: [weight, friction], findings: [misdirected, missing] });
    const fixed = [weight, { ...friction, angleDeg: 30 }];
    expect(liveAdvice(checked, fixed, judgeLive(checked, fixed))).toBe("Tap a red flag to see what is left to fix.");
  });
});

describe("the acceleration arrow (a) after an edit", () => {
  // The block slides down the slope: its acceleration points down it, the way the net force does.
  const sliding: Analysis = { ...reference, motion: [{ bodyId: a, directionDeg: 210 }] };
  const right = [weight, normal, { ...friction, angleDeg: 30 }], accel = arrow("acc", "acceleration", 210);
  const checked = record({ reference: sliding, forces: right, findings: [flag("missing", "acceleration", null, 210)], advice: "Add up the forces on block A." });

  it("drops the missing flag once an `a` points the way the net force does, and waits for a check on one that does not", () => {
    const drawn = judgeLive(checked, [...right, accel]);
    expect(drawn).toEqual({ findings: [], unjudged: [], open: 0 });
    expect(allRight(drawn)).toBe(true);
    expect(judgeLive(checked, [...right, { ...accel, angleDeg: 30 }])).toEqual({ findings: [], unjudged: ["acc"], open: 0 });
  });

  it("never asks which object exerts the `a`, and says the acceleration is right too", () => {
    const named = right.map((item) => ({ ...item, exertedBy: item.type === "gravity" ? "earth" : "s1" }));
    expect(liveAdvice(checked, [...named, accel], judgeLive(checked, [...named, accel]))).toBe(ALL_RIGHT_WITH_A);
    expect(liveAdvice(checked, [...right, accel], judgeLive(checked, [...right, accel]))).toBe(UNNAMED_AGENTS);
  });

  it("asks for the size of `a` in m/s² in the Sizes step, apart from the forces' in newtons", () => {
    const sized = right.map((item) => ({ ...item, magnitude: 10 }));
    expect(sizeAdvice([...right, accel])).toBe("Every arrow points the right way. Give each force its size in newtons and a its size in m/s², then check again to test the numbers.");
    expect(sizeAdvice([...right, { ...accel, magnitude: 3.2 }])).toBe("Every arrow points the right way. Give each force its size in newtons, then check again to test the numbers.");
    expect(sizeAdvice([...sized, accel])).toBe("Every arrow points the right way. Give a its size in m/s², the net force over the mass, then check again to test it.");
    expect(sizeAdvice([...sized, { ...accel, magnitude: 3.2 }])).toBe("Every force is right, sizes included. Go on to Axes to choose your axes, or press Play my forces to see the motion.");
    expect(sizeAdvice(sized)).toBe(sizeAdvice([...sized, { ...accel, magnitude: 3.2 }]));
  });
});
