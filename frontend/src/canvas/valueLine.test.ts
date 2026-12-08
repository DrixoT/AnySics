import { describe, expect, it } from "vitest";
import { MOST_MASS, MOST_PIECE_MASS, chipText, lineAt, lineValue, spec } from "./Scrubber";
import { clusterHeight, selectionCluster } from "./BuildOverlay";
import { VOLUME_RANGE } from "../scene/fluids";

describe("the masses' limits", () => {
  it("let a body, a pulley and a seesaw's plank weigh up to 100 t, and each domino or brick up to 1 t", () => {
    expect(MOST_MASS).toBe(100000);
    expect([spec.mass.max, spec.pulleyMass.max, spec.plankMass.max]).toEqual([MOST_MASS, MOST_MASS, MOST_MASS]);
    expect(spec.pieceMass.max).toBe(MOST_PIECE_MASS);
    expect(MOST_PIECE_MASS).toBe(1000);
    // A body that heavy may be as big as it needs: up to 100 m³.
    expect(VOLUME_RANGE.max).toBe(100000);
  });

  it("show a big value whole, so it still fits its chip", () => {
    expect(chipText("mass", 25000)).toBe("25000");
    expect(chipText("mass", 2)).toBe("2.0");
    expect(chipText("volume", 0.5)).toBe("0.50");
    expect(chipText("force", 12.5)).toBe("12.5");
  });
});

describe("a value's line", () => {
  it("runs evenly from its min to its max for an angle, a friction or a speed", () => {
    expect(lineAt("angle", 0, -75, 75)).toBeCloseTo(.5, 9);
    expect(lineAt("muS", 1.5, 0, 1.5)).toBe(1);
    expect(lineValue("angle", .25, -75, 75)).toBeCloseTo(-37.5, 9);
    // Past either end it stays at that end.
    expect(lineAt("angle", 90, -75, 75)).toBe(1);
    expect(lineValue("angle", -1, -75, 75)).toBe(-75);
  });

  it("gives each power of ten of a mass as much room, from 0.1 kg to 100 t", () => {
    const { min, max } = spec.mass, step = (from: number) => lineAt("mass", from * 10, min, max) - lineAt("mass", from, min, max);
    expect(lineAt("mass", min, min, max)).toBe(0);
    expect(lineAt("mass", max, min, max)).toBe(1);
    expect(step(10)).toBeCloseTo(step(1000), 2);
    // 2 kg sits in the first fifth of the line, 100 kg near its middle.
    expect(lineAt("mass", 2, min, max)).toBeLessThan(.25);
    expect(lineAt("mass", 100, min, max)).toBeCloseTo(.5, 1);
  });

  it("lands a drag on round values, two figures, that read back to where they sit", () => {
    const { min, max } = spec.mass;
    for (let t = 0; t <= 1; t += .05) {
      const value = lineValue("mass", t, min, max);
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
      const digits = String(value).replace(/^0\.0*|\./g, "").replace(/0+$/, "");
      expect(digits.length).toBeLessThanOrEqual(2);
      expect(Math.abs(lineAt("mass", value, min, max) - t)).toBeLessThan(.03);
    }
    // A pulley's mass starts from 0 and a push from 0 N: the line still reaches them.
    expect(lineValue("pulleyMass", 0, 0, MOST_MASS)).toBe(0);
    expect(lineValue("force", 0, 0, 1000)).toBe(0);
    expect(lineValue("force", 1, 0, 1000)).toBe(1000);
  });

  it("has nowhere to go when its range is a single value", () => {
    expect(lineAt("tilt", 0, 0, 0)).toBe(0);
  });
});

describe("the selection cluster", () => {
  it("stands taller for each value chip's line, and still keeps inside the canvas", () => {
    expect(clusterHeight(3, 2)).toBe(3 * 48 - 4 + 2 * 16);
    const size = { width: 696, height: 600 };
    const low = selectionCluster({ minX: 600, maxX: 656, minY: 550, maxY: 606 }, size, 6, undefined, 5);
    expect(low.top + clusterHeight(6, 5)).toBeLessThanOrEqual(size.height - 8);
  });
});
