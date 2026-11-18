import { describe, expect, it } from "vitest";
import { BAR_WIDTH, barWidths } from "./barWidths";

describe("pull gauge widths", () => {
  it("draws the pull beyond friction when a block slides down a slope (preset 2, drive -9.8 N)", () => {
    const widths = barWidths(-9.8, 5.09, 1);
    expect(widths.pull).toBe(9.8);
    expect(widths.driveWidth).toBeCloseTo(BAR_WIDTH);
    expect(widths.frictionWidth).toBeCloseTo(BAR_WIDTH * 5.09 / 9.8);
    expect(widths.excessWidth).toBeGreaterThan(0);
    expect(widths.insideWidth).toBeCloseTo(widths.frictionWidth);
  });

  it("is the same whichever way the solver signs the pull", () => {
    for (const [drive, friction, progress] of [[9.8, 5.09, 1], [19.6, 6.79, 0.4], [7.84, 8.49, 1], [15, 9.8, 0.75]]) {
      expect(barWidths(-drive, friction, progress)).toEqual(barWidths(drive, friction, progress));
    }
  });

  it("never returns a negative width", () => {
    for (const drive of [-20, -0.1, 0, 0.1, 20]) {
      for (const friction of [0, 3, 30]) {
        for (const progress of [-1, 0, 0.5, 1, 2]) {
          const { frictionWidth, driveWidth, insideWidth, excessWidth } = barWidths(drive, friction, progress);
          expect(Math.min(frictionWidth, driveWidth, insideWidth, excessWidth)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it("keeps a static case inside the friction capacity", () => {
    const widths = barWidths(7.84, 8.49, 1);
    expect(widths.excessWidth).toBe(0);
    expect(widths.frictionWidth).toBeCloseTo(BAR_WIDTH);
    expect(widths.driveWidth).toBeLessThan(widths.frictionWidth);
  });

  it("grows the pull with progress and starts empty", () => {
    expect(barWidths(-9.8, 5.09, 0).driveWidth).toBe(0);
    expect(barWidths(-9.8, 5.09, 0.5).driveWidth).toBeCloseTo(BAR_WIDTH / 2);
  });

  it("shows a frictionless pull on the full bar with no friction mark", () => {
    const widths = barWidths(9.8, 0, 1);
    expect(widths.frictionWidth).toBe(0);
    expect(widths.excessWidth).toBeCloseTo(BAR_WIDTH);
  });

  it("holds the track's scale at `full` over a live run, so friction's capacity never jumps", () => {
    const early = barWidths(10, 1.5, 1, 10), late = barWidths(2, 1.5, 1, 10);
    expect(late.frictionWidth).toBeCloseTo(early.frictionWidth);
    expect(late.driveWidth).toBeCloseTo(BAR_WIDTH * 2 / 10);
    expect(barWidths(-2, 1.5, 1, -10)).toEqual(late);
  });
});
