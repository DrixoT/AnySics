import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import type { Analysis } from "./api";
import { overlaps } from "./beats";
import { endSceneForAnswer, layoutAnalyzeLabels, placeLabel } from "./labels";

const answer = (bodyIds: string[]): Analysis => ({
  supported: true,
  forces: bodyIds.flatMap((bodyId) => [
    { bodyId, type: "gravity" as const, magnitude: 20, angleDeg: 270, exertedBy: "Earth", regime: "kinetic" as const },
    { bodyId, type: "tension" as const, magnitude: 23.5, angleDeg: 90, exertedBy: "rope", regime: "kinetic" as const },
  ]),
  drive: 23.5, maxStaticFriction: 0, regime: "moving", acceleration: 1.96, tension: 23.5,
  motion: bodyIds.map((bodyId, index) => ({ bodyId, directionDeg: index === 0 ? 90 : 270 })),
  hint: "The heavier mass wins, so the system accelerates.",
});

describe("analyze label placement", () => {
  it.each([[3, 2, ["b1", "b2"]], [4, 3, ["b1", "b2"]]] as const)("keeps preset %i labels in non-overlapping boxes", (presetNumber, presetIndex, bodyIds) => {
    expect(presetNumber).toBeGreaterThan(0);
    const scene = endSceneForAnswer(presets[presetIndex], answer([...bodyIds]));
    const labels = layoutAnalyzeLabels(scene, answer([...bodyIds]), 1);
    expect(labels.length).toBeGreaterThan(4);
    for (let first = 0; first < labels.length; first++) {
      for (let second = first + 1; second < labels.length; second++) {
        expect(overlaps(labels[first], labels[second]), `${labels[first].text} overlaps ${labels[second].text}`).toBe(false);
      }
    }
  });

  it("tries full label boxes against the occupied overlay", () => {
    const blocked = { x: 0, y: 0, width: 10, height: 10 };
    expect(placeLabel([{ ...blocked }, { x: 20, y: 0, width: 10, height: 10 }], [blocked])).toEqual({ x: 20, y: 0, width: 10, height: 10 });
  });
});

describe("overlay placement on a narrow canvas", () => {
  it("goes above the scene when neither below nor left fits", async () => {
    const { overlayPlacement } = await import("./labels");
    const place = overlayPlacement({ minX: 120, minY: 300, maxX: 600, maxY: 820 }, { width: 696, height: 968 }, { width: 320, height: 110 });
    expect(place.top + 110).toBeLessThanOrEqual(300 - 24);
    expect(place.side).toBe(false);
  });
});
