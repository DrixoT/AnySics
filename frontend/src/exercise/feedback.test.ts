import { describe, expect, it } from "vitest";
import type { Finding, StudentForce } from "../analyze/api";
import { arrowOpacity, blockingFindings, checkCounts, correctForces, exerciseFindingKey, feedbackFlags, feedbackMessage, nextFeedbackStep, optionalForces, OVERLAY_LINE } from "./feedback";

describe("feedback flag steps", () => {
  it("opens at the question and advances through explanation and reference before closing", () => {
    expect(nextFeedbackStep(0, false)).toEqual({ active: true, step: 1 });
    expect(nextFeedbackStep(1, true)).toEqual({ active: true, step: 2 });
    expect(nextFeedbackStep(2, true)).toEqual({ active: true, step: 3 });
    expect(nextFeedbackStep(3, true)).toEqual({ active: false, step: 0 });
  });
});


const missing = (forceType: Finding["forceType"], bodyId = "A"): Finding => ({ kind: "missing", bodyId, forceType, studentForceId: null, expectedAngleDeg: null, expectedMagnitude: null, question: "Is anything else pushing or pulling on this block?", explanation: `Add ${forceType}.` });

it("collapses missing forces per body into one question, each explanation, and an overlay", () => {
  const findings = [missing("gravity"), missing("normal"), missing("tension"), missing("gravity", "B")];
  const flags = feedbackFlags(findings);
  expect(flags).toHaveLength(2);
  const flag = flags[0];
  expect(flag.steps).toBe(5);
  expect([1, 2, 3, 4, 5].map((step) => feedbackMessage(flag, step))).toEqual([findings[0].question, "Add gravity.", "Add normal.", "Add tension.", OVERLAY_LINE]);
  expect(nextFeedbackStep(3, true, flag.steps)).toEqual({ active: true, step: 4 });
  expect(nextFeedbackStep(4, true, flag.steps)).toEqual({ active: true, step: 5 });
  expect(nextFeedbackStep(5, true, flag.steps)).toEqual({ active: false, step: 0 });
  expect(nextFeedbackStep(4, false, flag.steps)).toEqual({ active: true, step: 1 });
  expect(feedbackFlags(findings.slice().reverse()).find(({ key }) => key === flag.key)?.key).toBe(flag.key);
});

it("keeps arrow flags distinct and stable when check results reorder", () => {
  const finding = { ...missing("gravity"), kind: "wrong_agent" as const, studentForceId: "one" };
  const flags = feedbackFlags([finding, { ...finding, studentForceId: "two" }]);
  expect(flags).toHaveLength(2);
  expect(flags[0].key).toBe(exerciseFindingKey(finding));
  expect(flags[0].steps).toBe(3);
  expect(feedbackMessage(flags[0], 2)).toBe(finding.explanation);
});

it("only rewards arrows without a finding, including unlinked findings of the same body and type", () => {
  const forces: StudentForce[] = [
    { id: "gravity", bodyId: "A", type: "gravity", angleDeg: 270, exertedBy: "earth" },
    { id: "normal", bodyId: "A", type: "normal", angleDeg: 90, exertedBy: "surface" },
    { id: "gravity-B", bodyId: "B", type: "gravity", angleDeg: 270, exertedBy: "earth" },
  ];
  expect(correctForces(forces, [missing("normal"), { ...missing("gravity"), kind: "wrong_agent", studentForceId: "gravity" }])).toEqual([forces[2]]);
});

it("treats optional findings as nonblocking and gives them only a question and explanation", () => {
  const push: StudentForce = { id: "push", bodyId: "A", type: "applied", angleDeg: 30, exertedBy: "hand" };
  const finding: Finding = { ...missing("applied"), kind: "optional", studentForceId: "push", question: "Must a push (F) act here?", explanation: "This push is optional." };
  const [flag] = feedbackFlags([finding]);
  expect(blockingFindings([finding])).toEqual([]);
  expect(flag.steps).toBe(2);
  expect([1, 2, 3].map((step) => feedbackMessage(flag, step))).toEqual([finding.question, finding.explanation, null]);
  expect(nextFeedbackStep(2, true, flag.steps)).toEqual({ active: false, step: 0 });
  expect(correctForces([push], [finding])).toEqual([]);
  expect(optionalForces([push], [finding])).toEqual([push]);
});

it("flags a drawn optional non-applied force instead of counting it correct", () => {
  const friction: StudentForce = { id: "friction", bodyId: "A", type: "friction", angleDeg: 0, exertedBy: "surface" };
  const finding: Finding = { ...missing("friction"), kind: "optional", studentForceId: friction.id, question: "Must this friction (f) act here?", explanation: "It may act here, but Newton's laws leave its size open, so it is optional." };
  expect(correctForces([friction], [finding])).toEqual([]);
  expect(optionalForces([friction], [finding])).toEqual([friction]);
  expect(checkCounts([friction], [finding])).toEqual({ correct: 0, wrong: 0, missing: 0, optional: 1 });
});

describe("checkCounts", () => {
  const gravity: StudentForce = { id: "g", bodyId: "A", type: "gravity", angleDeg: 270, exertedBy: "earth" };
  const normal: StudentForce = { id: "n", bodyId: "A", type: "normal", angleDeg: 45, exertedBy: "surface" };
  const push: StudentForce = { id: "p", bodyId: "A", type: "applied", angleDeg: 30, exertedBy: "hand" };

  it("counts correct, wrong drawn, missing, and optional findings separately", () => {
    const findings: Finding[] = [
      { ...missing("normal"), kind: "misdirected", studentForceId: "n" },
      missing("friction"),
      missing("tension", "B"),
      missing("gravity", "B"),
      { ...missing("applied"), kind: "optional", studentForceId: "p" },
    ];
    expect(checkCounts([gravity, normal, push], findings)).toEqual({ correct: 1, wrong: 1, missing: 3, optional: 1 });
  });

  it("returns only correct when nothing is wrong, missing, or optional", () => {
    expect(checkCounts([gravity, normal], [])).toEqual({ correct: 2, wrong: 0, missing: 0, optional: 0 });
    // An arrow changed since the check into something not right is not counted until the next check.
    expect(checkCounts([gravity, normal], [], [normal.id])).toEqual({ correct: 1, wrong: 0, missing: 0, optional: 0 });
    expect(correctForces([gravity, normal], [], [normal.id])).toEqual([gravity]);
  });

  it("counts optional findings alongside all-correct required forces with zero wrong and missing", () => {
    const optional: Finding = { ...missing("applied"), kind: "optional", studentForceId: "p" };
    expect(checkCounts([gravity, push], [optional])).toEqual({ correct: 1, wrong: 0, missing: 0, optional: 1 });
  });

  it("returns zeros when nothing was drawn or found", () => {
    expect(checkCounts([], [])).toEqual({ correct: 0, wrong: 0, missing: 0, optional: 0 });
  });
});

describe("arrow opacity", () => {
  const gravity: StudentForce = { id: "g", bodyId: "A", type: "gravity", angleDeg: 270, exertedBy: "earth" };
  const normal: StudentForce = { id: "n", bodyId: "A", type: "normal", angleDeg: 90, exertedBy: "surface" };
  const finding: Finding = { kind: "misdirected", bodyId: "A", forceType: "normal", studentForceId: "n", expectedAngleDeg: 120, expectedMagnitude: null, question: "q", explanation: "e" };
  const [flag] = feedbackFlags([finding]);

  it("keeps every arrow at full strength after a check, even with a focused arrow", () => {
    expect(arrowOpacity(gravity, { focusId: "n", checked: true, step: 0 })).toBe(1);
    expect(arrowOpacity(gravity, { focusId: "n", checked: false, step: 0 })).toBe(.4);
  });

  it("dims only the arrows an open flag is not about, and fades its block's arrows at the overlay step", () => {
    expect(arrowOpacity(gravity, { focusId: null, checked: true, flag, step: 1 })).toBe(.4);
    expect(arrowOpacity(normal, { focusId: null, checked: true, flag, step: 1 })).toBe(1);
    expect(arrowOpacity(gravity, { focusId: null, checked: true, flag, step: flag.steps })).toBe(.25);
  });
});
