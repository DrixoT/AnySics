import { describe, expect, it } from "vitest";
import type { Analysis } from "./api";
import { beats } from "./beats";

describe("analyze beats", () => {
  it("derives shared timing from arrow groups and movement", () => {
    const answer = { forces: [{ bodyId: "a" }, { bodyId: "b" }], motion: [{}] } as Analysis;
    expect(beats(answer)).toEqual({ arrows: 400, stagger: 80, arrowsEnd: 480, bar: 500, barStart: 480, motion: 2000, motionStart: 980 });
    expect(beats(answer, 1.28).motion).toBe(1280); // the motion beat lasts the run, in real time
  });
});
