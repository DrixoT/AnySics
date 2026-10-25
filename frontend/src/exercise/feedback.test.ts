import { describe, expect, it } from "vitest";
import { nextFeedbackStep } from "./feedback";

describe("feedback flag steps", () => {
  it("opens at the question and advances through explanation and reference before closing", () => {
    expect(nextFeedbackStep(0, false)).toEqual({ active: true, step: 1 });
    expect(nextFeedbackStep(1, true)).toEqual({ active: true, step: 2 });
    expect(nextFeedbackStep(2, true)).toEqual({ active: true, step: 3 });
    expect(nextFeedbackStep(3, true)).toEqual({ active: false, step: 0 });
  });
});
