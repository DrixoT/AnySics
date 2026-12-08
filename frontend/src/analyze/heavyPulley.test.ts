import { describe, expect, it } from "vitest";
import { PX_PER_METRE, isHeavy, pulleyRadius } from "../scene/geometry";
import { validScene, validate } from "../scene/validate";
import type { Scene } from "../scene/types";
import { scrubberSpecs } from "../canvas/Scrubber";
import { pulleyLabel } from "../canvas/elements/Pulley";
import type { Analysis } from "./api";
import { movesOf, runEnd, runSceneAt } from "./displacement";
import { layoutAnalyzeLabels, ropeTensions } from "./labels";
import { analyzeLiveText } from "./AnalyzeLayer";

/** An Atwood machine: A (2 kg) on the left rises, B (3 kg) on the right falls, over a 2 kg disc pulley. */
const atwood: Scene = {
  version: 2, g: 9.8, surfaces: [],
  bodies: [
    { id: "b1", label: "A", mass: 2, surfaceId: null, s: 0, x: 568, y: 340 },
    { id: "b2", label: "B", mass: 3, surfaceId: null, s: 0, x: 632, y: 340 },
  ],
  pulleys: [{ id: "p1", x: 600, y: 160, mass: 2 }],
  ropes: [{ id: "r1", fromBodyId: "b1", toBodyId: "b2", pulleyId: "p1" }], appliedForces: [], springs: [], tethers: [],
};
const a = 9.8 / 6;
/** The solver's answer: the rope pulls the falling side harder, by M·a/2. */
const answer = (tensions: [number, number]): Analysis => ({
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null },
    ...(tensions[0] ? [{ bodyId: "b1", type: "tension" as const, magnitude: tensions[0], angleDeg: 90, exertedBy: "r1", regime: null }] : []),
    { bodyId: "b2", type: "gravity", magnitude: 29.4, angleDeg: 270, exertedBy: "earth", regime: null },
    ...(tensions[1] ? [{ bodyId: "b2", type: "tension" as const, magnitude: tensions[1], angleDeg: 90, exertedBy: "r1", regime: null }] : []),
  ],
  drive: 9.8, maxStaticFriction: 0, regime: "moving", acceleration: a, tension: tensions[0],
  motion: [{ bodyId: "b1", directionDeg: 90, acceleration: a }, { bodyId: "b2", directionDeg: 270, acceleration: a }], hint: "",
});
const turning = answer([2 * (9.8 + a), 3 * (9.8 - a)]);
const pulleyAt = (scene: Scene, result: Analysis, t: number) => { const moves = movesOf(scene, result), end = runEnd(scene, moves); return runSceneAt(scene, moves, Math.min(t, end), end, result).pulleys[0]; };

describe("a pulley with mass", () => {
  it("is massless at 0 kg or without a mass, and never below 0 kg", () => {
    expect(isHeavy(atwood.pulleys[0])).toBe(true);
    expect(isHeavy({ id: "p", x: 0, y: 0 })).toBe(false);
    expect(isHeavy({ id: "p", x: 0, y: 0, mass: 0 })).toBe(false);
    expect(validate(atwood)).toEqual([]);
    expect(validate({ ...atwood, pulleys: [{ ...atwood.pulleys[0], mass: -1 }] })).toEqual([{ code: "pulley_mass", message: "Give the pulley a mass of zero or more.", elementId: "p1" }]);
    expect(validScene(atwood)).toBe(true);
    expect(validScene({ ...atwood, pulleys: [{ id: "p1", x: 600, y: 160, mass: "2" }] })).toBe(false);
  });

  it("offers its mass to scrub when selected, 0 for a pulley saved without one", () => {
    expect(scrubberSpecs(atwood, "p1")).toEqual([{ kind: "pulleyMass", id: "p1", value: 2 }]);
    expect(scrubberSpecs({ ...atwood, pulleys: [{ id: "p1", x: 600, y: 160 }] }, "p1")).toEqual([{ kind: "pulleyMass", id: "p1", value: 0 }]);
  });

  it("writes its mass inside the wheel, small enough to clear the tick on its rim", () => {
    const radius = pulleyRadius(atwood, atwood.pulleys[0]), label = pulleyLabel(atwood.pulleys[0], radius);
    expect(label.text).toBe("2.0 kg");
    expect(label.text.length * label.fontSize * .62 / 2).toBeLessThanOrEqual(radius - 5 + 1e-9);
    expect(pulleyLabel({ id: "p", x: 0, y: 0 }, 20)).toEqual({ text: "", fontSize: 0 });
  });

  it("turns with the rope by its run over its radius, clockwise as its left side rises", () => {
    const radius = pulleyRadius(atwood, atwood.pulleys[0]), run = 0.5 * a * PX_PER_METRE;
    expect(pulleyAt(atwood, turning, 1).turnDeg).toBeCloseTo(run / radius * 180 / Math.PI, 6);
    // Run the other way round (the rope's first block on the right), it turns the same way.
    const swapped = { ...atwood, ropes: [{ id: "r1", fromBodyId: "b2", toBodyId: "b1", pulleyId: "p1" }] };
    expect(pulleyAt(swapped, turning, 1).turnDeg).toBeCloseTo(run / radius * 180 / Math.PI, 6);
    // A massless pulley is drawn without a tick, so it is left as it is.
    const light = { ...atwood, pulleys: [{ id: "p1", x: 600, y: 160 }] };
    expect(pulleyAt(light, turning, 1).turnDeg).toBeUndefined();
  });

  it("follows the side that stays taut when the other goes slack", () => {
    const slack = { ...answer([0, 9.8]), motion: [{ bodyId: "b1", directionDeg: 90, acceleration: 30 }, { bodyId: "b2", directionDeg: 270, acceleration: 4.9 }] };
    const radius = pulleyRadius(atwood, atwood.pulleys[0]), moves = movesOf(atwood, slack), end = runEnd(atwood, moves), t = Math.min(.5, end);
    expect(runSceneAt(atwood, moves, t, end, slack).pulleys[0].turnDeg).toBeCloseTo(0.5 * 4.9 * t * t * PX_PER_METRE / radius * 180 / Math.PI, 6);
  });

  it("puts each side's tension on its own block's arrow, and says both", () => {
    expect(ropeTensions(atwood, turning).map(({ tension, bodyId }) => [bodyId, Number(tension.toFixed(1))])).toEqual([["b1", 22.9], ["b2", 24.5]]);
    const values = layoutAnalyzeLabels(atwood, turning, 1).filter(({ kind }) => kind === "tension").map(({ text, bodyId }) => [bodyId, text]);
    expect(values).toEqual([["b1", "T = 22.9 N"], ["b2", "T = 24.5 N"]]);
    expect(analyzeLiveText(turning, atwood)).toBe("a 1.63 m/s² T 22.9 N, 24.5 N");
    // At rest the two sides pull alike, so the rope's value shows once.
    expect(ropeTensions(atwood, answer([19.6, 19.6]))).toHaveLength(1);
  });
});
