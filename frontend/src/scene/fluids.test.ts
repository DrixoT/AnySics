import { describe, expect, it } from "vitest";
import { DEFAULT_VOLUME, buoyancy, dragAt, dragTerms, inFluid, litres, mediumOf, terminalSpeed } from "./fluids";
import { useHistory, undo } from "./history";
import { useSceneStore } from "./store";
import type { Body, Scene } from "./types";
import { upgradeScene, validScene, validate } from "./validate";
import { scrubberSpecs, writeValue } from "../canvas/Scrubber";

const box = (id: string, mass: number, extra: Partial<Body> = {}): Body => ({ id, label: "A", mass, surfaceId: null, s: 0, x: 300, y: 200, ...extra });
const scene = (extra: Partial<Scene> = {}): Scene => ({ version: 2, g: 9.8, surfaces: [], bodies: [box("b1", 1)], pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [], pieces: [], ...extra });

describe("the fluid a scene is in", () => {
  it("is a vacuum unless it says otherwise, and pushes nothing then", () => {
    expect(mediumOf(scene())).toBe("vacuum");
    expect(inFluid(scene())).toBe(false);
    expect(buoyancy(scene(), box("b1", 1))).toBe(0);
    expect(dragTerms(scene(), box("b1", 1))).toEqual({ b: 0, c: 0 });
    expect(inFluid(scene({ medium: "water" }))).toBe(true);
  });

  it("buoys a body up by the weight of the fluid it takes the room of, as the backend does", () => {
    const water = scene({ medium: "water" }), block = box("b1", 1);
    expect(litres(block)).toBe(DEFAULT_VOLUME);
    // 998 kg/m³ × 0.5 L × 9.8 m/s² = 4.89 N, so 1 kg sinks at first at 4.91 m/s².
    expect(buoyancy(water, block)).toBeCloseTo(4.890, 3);
    expect(9.8 - buoyancy(water, block)).toBeCloseTo(4.91, 2);
    expect(buoyancy(scene({ medium: "air" }), { volume: 10 })).toBeCloseTo(1.204 * 0.01 * 9.8, 6);
  });

  it("drags a body back with b v + c v², so heavy and light boxes reach different top speeds", () => {
    const water = scene({ medium: "water" }), terms = dragTerms(water, box("b1", 1));
    // A 0.5 L cube: c = ½ ρ Cd A with A = V^(2/3); b = 3πμd for the ball of its volume.
    expect(terms.c).toBeCloseTo(0.5 * 998 * 1.05 * 0.0005 ** (2 / 3), 6);
    expect(terms.b).toBeCloseTo(3 * Math.PI * 1e-3 * Math.cbrt(6 * 0.0005 / Math.PI), 9);
    expect(dragAt(terms, 2)).toBeCloseTo(terms.b * 2 + terms.c * 4, 9);
    // The backend's numbers for preset 23 in water: A (1 kg) tops out at 1.22 m/s, B (5 kg) at 3.66 m/s.
    expect(terminalSpeed(9.8 - buoyancy(water, box("b1", 1)), terms)).toBeCloseTo(1.22, 2);
    expect(terminalSpeed(5 * 9.8 - buoyancy(water, box("b2", 5)), terms)).toBeCloseTo(3.66, 2);
    // A ball slips through more easily than a block of the same volume.
    expect(dragTerms(water, box("b1", 1, { shape: "ball" })).c).toBeLessThan(terms.c);
    expect(terminalSpeed(0, terms)).toBeNull();
  });

  it("is checked: a known fluid, and every body's volume from 0.01 L to 100000 L", () => {
    expect(validScene(scene({ medium: "honey" }))).toBe(true);
    expect(validScene({ ...scene(), medium: "mercury" })).toBe(false);
    expect(validScene(scene({ bodies: [box("b1", 1, { volume: 2 })] }))).toBe(true);
    expect(upgradeScene({ ...scene({ medium: "oil" }) })?.medium).toBe("oil");
    expect(validate(scene({ medium: "water", bodies: [box("b1", 1, { volume: 0.5 })] }))).toEqual([]);
    expect(validate(scene({ bodies: [box("b1", 1, { volume: 0.001 })] })).map(({ code }) => code)).toEqual(["volume_range"]);
    expect(validate(scene({ bodies: [box("b1", 1, { volume: 50000 })] }))).toEqual([]);
    expect(validate(scene({ bodies: [box("b1", 1, { volume: 200000 })] })).map(({ code }) => code)).toEqual(["volume_range"]);
  });

  it("is set from the rail as one undo step, a vacuum leaving no medium in the scene", () => {
    const store = useSceneStore.getState();
    store.loadScene(scene());
    useHistory.setState({ build: [], buildFuture: [] });
    store.setMedium("water");
    expect(useSceneStore.getState().scene.medium).toBe("water");
    expect(useHistory.getState().build).toHaveLength(1);
    useSceneStore.getState().setMedium("water");
    expect(useHistory.getState().build).toHaveLength(1);
    useSceneStore.getState().setMedium("vacuum");
    expect("medium" in useSceneStore.getState().scene).toBe(false);
    undo("build");
    expect(useSceneStore.getState().scene.medium).toBe("water");
  });

  it("gives each body a volume chip only in a fluid", () => {
    const store = useSceneStore.getState();
    store.loadScene(scene());
    expect(scrubberSpecs(useSceneStore.getState().scene, "b1").map(({ kind }) => kind)).not.toContain("volume");
    store.setMedium("water");
    expect(scrubberSpecs(useSceneStore.getState().scene, "b1")).toContainEqual({ kind: "volume", id: "b1", value: DEFAULT_VOLUME });
    writeValue("volume", "b1", 2.5);
    expect(useSceneStore.getState().scene.bodies[0].volume).toBe(2.5);
  });
});
