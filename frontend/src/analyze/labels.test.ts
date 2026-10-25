import { describe, expect, it } from "vitest";
import { alignedForceLabel, placeLabel } from "./labels";

describe("analyze label placement", () => {
  it("right-aligns a force label to its segment end", () => {
    expect(alignedForceLabel({ x: 90, y: 40 }, 20, 12)).toEqual({ x: 70, y: 34, width: 20, height: 12 });
  });

  it("chooses the first unoccupied candidate", () => {
    expect(placeLabel([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 }], [{ x: 0, y: 0, width: 10, height: 10 }])).toEqual({ x: 20, y: 0, width: 10, height: 10 });
  });
});
