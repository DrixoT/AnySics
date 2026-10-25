import { describe, expect, it } from "vitest";
import { presets } from "./presets";
import { restoreScene, useSceneStore, validScene } from "./store";

describe("scene store", () => {
  it("rejects an invalid saved scene during restore validation", () => {
    const invalid = { ...presets[0], bodies: [{ ...presets[0].bodies[0], mass: -1 }] };
    expect(validScene(invalid)).toBe(false);
    expect(restoreScene(JSON.stringify(invalid))).toEqual(presets[2]);
    expect(validScene({ version: 1, g: 9.8, surfaces: [{}], bodies: [], pulleys: [], ropes: [], appliedForces: [] })).toBe(false);
  });

  it("removes a body's ropes and applied forces with it", () => {
    const scene = structuredClone(presets[3]);
    scene.appliedForces.push({ id: "f", bodyId: scene.bodies[0].id, magnitude: 10, angleDeg: 0 });
    useSceneStore.getState().loadScene(scene);
    useSceneStore.getState().remove(scene.bodies[0].id);
    const current = useSceneStore.getState().scene;
    expect(current.bodies).toHaveLength(1);
    expect(current.ropes).toHaveLength(0);
    expect(current.appliedForces).toHaveLength(0);
  });
});
