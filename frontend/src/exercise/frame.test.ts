import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import type { StudentForce } from "../analyze/api";
import { BODY_SIZE } from "../scene/geometry";
import { defaultFrame, frameAxes, frameOf, frameTargets, momentOf, originName } from "./frame";

const preset = (file: number) => structuredClone(presets[file - 1]);
const arrow = (bodyId: string, angleDeg: number, at?: { x: number; y: number }): StudentForce => ({ id: "f", bodyId, type: "applied", exertedBy: "hand", angleDeg, ...(at ? { at } : {}) });

describe("where the app puts the axes", () => {
  it("lays x along the slope a block rests on, from its centre", () => {
    const scene = preset(2);
    expect(defaultFrame(scene)).toEqual({ deg: 30, bodyId: scene.bodies[0].id });
    // A hanging block casts no vote: the block on the slope decides.
    const hanging = preset(3);
    expect(defaultFrame(hanging)).toEqual({ deg: 30, bodyId: hanging.bodies[0].id });
    // Three bodies rolling down one 20° slope.
    expect(defaultFrame(preset(18)).deg).toBe(20);
  });

  it("points x right along a slope that falls to the right", () => {
    expect(defaultFrame(preset(21)).deg).toBe(330);
  });

  it("stays level on level ground, for hanging bodies, on a seesaw and when two slopes tie", () => {
    expect(defaultFrame(preset(1)).deg).toBe(0);
    expect(defaultFrame(preset(4))).toEqual({ deg: 0, bodyId: preset(4).bodies[0].id });
    expect(defaultFrame(preset(24)).deg).toBe(0);
    expect(defaultFrame(preset(11)).deg).toBe(0);
  });
});

describe("the student's axes", () => {
  it("take the student's turn and origin over the app's", () => {
    const scene = preset(3), [a, b] = scene.bodies;
    expect(frameOf(scene, {})).toMatchObject({ deg: 30, origin: { bodyId: a.id }, placed: { deg: true, origin: true } });
    const turned = frameOf(scene, { deg: 0, origin: { bodyId: b.id, at: { x: 0, y: -BODY_SIZE / 2 } } })!;
    expect(turned).toMatchObject({ deg: 0, origin: { bodyId: b.id }, placed: { deg: false, origin: false } });
    expect(originName(scene, turned)).toBe("where the rope is tied, on block B");
    expect(originName(scene, frameOf(scene, {})!)).toBe("at the centre of block A");
    expect(frameAxes(scene, { deg: 0 })).toEqual({ [a.id]: 0, [b.id]: 0 });
    // An origin on a body that is gone goes back to the app's.
    expect(frameOf(scene, { origin: { bodyId: "gone" } })!.origin.bodyId).toBe(a.id);
  });

  it("turn onto every line of the scene", () => {
    const targets = frameTargets(preset(3));
    for (const deg of [0, 30, 90, 120, 180, 210, 270, 300]) expect(targets.some((target) => Math.abs(target - deg) < 1e-6), `${deg}°`).toBe(true);
  });
});

describe("a force's moment about the origin", () => {
  const scene = preset(2), id = scene.bodies[0].id, frame = frameOf(scene, {})!, bottom = { x: 0, y: BODY_SIZE / 2 };

  it("is none for a force whose line passes through the origin", () => {
    expect(momentOf(scene, arrow(id, 270), frame)).toBe("none");
    // N from the middle of the face on the slope, straight out of it, runs through the centre.
    expect(momentOf(scene, arrow(id, 120, bottom), frame)).toBe("none");
    // Two degrees off still counts as through it.
    expect(momentOf(scene, arrow(id, 122, bottom), frame)).toBe("none");
  });

  it("turns the block clockwise (into the page) for friction down the slope at its base, counter-clockwise up it", () => {
    expect(momentOf(scene, arrow(id, 210, bottom), frame)).toBe("in");
    expect(momentOf(scene, arrow(id, 30, bottom), frame)).toBe("out");
  });

  it("is taken about the origin wherever it is", () => {
    const corner = frameOf(scene, { origin: { bodyId: id, at: bottom } })!;
    // About the middle of its base, the weight from the centre of a block on a 30° slope pulls its top down the slope.
    expect(momentOf(scene, arrow(id, 270), corner)).toBe("out");
    expect(momentOf(scene, arrow(id, 210, bottom), corner)).toBe("none");
  });
});
