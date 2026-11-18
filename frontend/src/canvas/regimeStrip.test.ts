import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { stripKey, stripPosition, stripRange, stripSentence, stripStates } from "./regimeStrip";

const band = [
  { start: 0.1, end: 0.31, regime: "moving" as const, way: "up" },
  { start: 0.31, end: 1.69, regime: "static" as const, way: null },
  { start: 1.69, end: 10, regime: "moving" as const, way: "down" },
];

describe("regime strip", () => {
  it("covers the whole range of an angle or μs, and doubles a mass's range past the value", () => {
    expect(stripRange("angle", 30)).toMatchObject({ low: 0, high: 75, scale: "linear" });
    expect(stripRange("muS", 0.4)).toMatchObject({ low: 0, high: 1.5 });
    expect(stripRange("mass", 3)).toMatchObject({ low: 0.1, high: 10, scale: "log" });
    expect(stripRange("mass", 9)).toMatchObject({ high: 20 });
    expect(stripRange("muK", 0.3)).toBeNull();
  });

  it("places values on a log scale for a mass", () => {
    const range = stripRange("mass", 3)!;
    expect(stripPosition(range, 0.1)).toBe(0);
    expect(stripPosition(range, 1)).toBeCloseTo(0.5);
    expect(stripPosition(range, 10)).toBe(1);
    expect(stripPosition(range, 50)).toBe(1);
  });

  it("gives each state its colour in order of appearance, rest hatched", () => {
    const states = stripStates(band);
    expect(states.map(({ words }) => words)).toEqual(["moves up", "at rest", "moves down"]);
    expect(states.map(({ hatched }) => hatched)).toEqual([false, true, false]);
    expect(states[0].colour).toBe("var(--ink)");
    expect(states[2].colour).toBe("var(--accent)");
  });

  it("reads as one sentence", () => {
    expect(stripSentence("m", "kg", 1, band)).toBe("m: moves up from 0.1 kg to 0.3 kg, then at rest up to 1.7 kg, then moves down up to 10.0 kg.");
  });

  it("does not depend on the value being swept, so dragging it never asks the solver again", () => {
    const scene = presets[2], hanging = scene.bodies.find((body) => body.surfaceId === null)!;
    const heavier = { ...scene, bodies: scene.bodies.map((body) => body.id === hanging.id ? { ...body, mass: body.mass + 1 } : body) };
    expect(stripKey(heavier, hanging.id, "mass", 0.1, 10)).toBe(stripKey(scene, hanging.id, "mass", 0.1, 10));
    const steeper = { ...scene, surfaces: scene.surfaces.map((surface) => ({ ...surface, angleDeg: surface.angleDeg + 5 })) };
    expect(stripKey(steeper, hanging.id, "mass", 0.1, 10)).not.toBe(stripKey(scene, hanging.id, "mass", 0.1, 10));
  });
});
