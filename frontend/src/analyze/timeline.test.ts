import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { bodyPose } from "../scene/geometry";
import type { Analysis } from "./api";
import { overlaps } from "./beats";
import { arrowBelowByBody, gaugePlacement, labelsNow, sceneAt } from "./labels";
import { FALL_ROOM } from "./displacement";
import { GRAPH_SIZE, PX_PER_METRE, THUMB_WIDTH, actionBand, RUN_SECONDS, graphPlacement, kinematics, progressAt, roundTime, trackPlacement, travelTime } from "./timeline";

/** Preset 3 (block A on a 30° incline, block B hanging over the pulley) as the stub answers it. */
const incline: Analysis = {
  supported: true,
  forces: [
    { bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "Earth", regime: null },
    { bodyId: "b1", type: "normal", magnitude: 17.0, angleDeg: 120, exertedBy: "incline", regime: null },
    { bodyId: "b1", type: "friction", magnitude: 5.1, angleDeg: 210, exertedBy: "incline", regime: "kinetic" },
    { bodyId: "b1", type: "tension", magnitude: 20.7, angleDeg: 30, exertedBy: "rope", regime: null },
    { bodyId: "b2", type: "gravity", magnitude: 29.4, angleDeg: 270, exertedBy: "Earth", regime: null },
    { bodyId: "b2", type: "tension", magnitude: 20.7, angleDeg: 90, exertedBy: "rope", regime: null },
  ],
  drive: 19.6, maxStaticFriction: 6.8, regime: "moving", acceleration: 2.9, tension: 20.7,
  motion: [{ bodyId: "b1", directionDeg: 30 }, { bodyId: "b2", directionDeg: 270 }],
  hint: "",
};
const scene = presets[2];
const travelled = (at: typeof scene, id: string, origin: typeof scene = scene) => {
  const from = bodyPose(origin, origin.bodies.find((body) => body.id === id)!), to = bodyPose(at, at.bodies.find((body) => body.id === id)!);
  return Math.hypot(to.x - from.x, to.y - from.y) / PX_PER_METRE;
};

describe("uniformly accelerated motion from the AI's answer", () => {
  it("gives x = ½·a·t² and v = a·t", () => {
    expect(kinematics(2.9, 0.64)).toEqual({ x: 0.5 * 2.9 * 0.64 * 0.64, v: 2.9 * 0.64 });
    expect(kinematics(2.9, 0)).toEqual({ x: 0, v: 0 });
  });

  it("puts both linked bodies at x = ½·a·t² at any scrubbed t, up to the end of the run", () => {
    const end = travelTime(scene, incline);
    expect(end).toBeGreaterThan(0.5);
    expect(end).toBeLessThan(RUN_SECONDS); // preset 3's rope stops block A short of the pulley before 2 s
    for (const t of [end / 4, end / 2, end]) {
      const at = sceneAt(scene, incline, progressAt(t));
      for (const id of ["b1", "b2"]) expect(travelled(at, id)).toBeCloseTo(kinematics(incline.acceleration, t).x, 6);
    }
  });

  it("follows a wrong AI acceleration, not the physics", () => {
    const wrong = { ...incline, acceleration: 1.2 }, t = travelTime(scene, wrong) / 2;
    expect(travelled(sceneAt(scene, wrong, progressAt(t)), "b2")).toBeCloseTo(kinematics(1.2, t).x, 6);
  });

  it("ends the run when the clamped travel is used up, at most 2 s, to the 0.01 s the thumb shows", () => {
    const end = travelTime(scene, incline), full = sceneAt(scene, incline, 1);
    expect(roundTime(end)).toBe(end);
    expect(kinematics(incline.acceleration, end).x).toBeLessThanOrEqual(travelled(full, "b2") + 1e-9);
    expect(kinematics(incline.acceleration, end + 0.01).x).toBeGreaterThan(travelled(full, "b2"));
    expect(travelTime(scene, { ...incline, acceleration: 0.5 })).toBe(RUN_SECONDS);
  });

  it("keeps each preset's run in world units at every camera scale", () => {
    const answers = [
      { ...incline, acceleration: 2, motion: [{ bodyId: "b1", directionDeg: 0 }] },
      { ...incline, acceleration: 2, motion: [{ bodyId: "b1", directionDeg: 210 }] },
      incline,
      { ...incline, forces: incline.forces.filter(({ bodyId }) => bodyId === "b2"), acceleration: 1.96, motion: [{ bodyId: "b1", directionDeg: 90 }, { bodyId: "b2", directionDeg: 270 }] },
    ] satisfies Analysis[];
    for (const [index, answer] of answers.entries()) {
      const scene = presets[index];
      const runs = [0.6, 1, 1.6].map((scale) => travelTime(scene, answer, scale));
      expect(runs[0]).toBe(runs[1]);
      expect(runs[1]).toBe(runs[2]);
      const end = sceneAt(scene, answer, progressAt(runs[0]), 0.6);
      const distance = Math.max(...answer.motion.map(({ bodyId }) => travelled(end, bodyId, scene)));
      expect(distance.toFixed(2)).toBe(kinematics(answer.acceleration, runs[0]).x.toFixed(2));
    }
  });

  it("reserves the shared world fall room independently of the canvas", () => {
    const atwood = presets[3], answer: Analysis = { ...incline, forces: [{ bodyId: "b2", type: "gravity", magnitude: 29.4, angleDeg: 270, exertedBy: "Earth", regime: null }], acceleration: 1.96, motion: [{ bodyId: "b1", directionDeg: 90 }, { bodyId: "b2", directionDeg: 270 }] };
    const fall = arrowBelowByBody(atwood, answer).b2;
    const b2 = sceneAt(atwood, answer, 1).bodies.find(({ id }) => id === "b2")!;
    expect(b2.y + 28 + fall).toBeLessThanOrEqual(atwood.bodies[1].y + 28 + FALL_ROOM);
  });

  it("has no run for a static answer", () => {
    expect(travelTime(presets[5], { ...incline, regime: "static", acceleration: 0, motion: [] })).toBe(0);
    expect(travelTime(scene, { ...incline, acceleration: 0 })).toBe(0);
  });
});

describe("v on the body", () => {
  it("puts a v label and a v lane on each moving body, parallel to its a marker", () => {
    const labels = labelsNow(scene, scene, incline, 1);
    for (const id of ["b1", "b2"]) {
      const v = labels.find((label) => label.kind === "velocity" && label.bodyId === id)!, a = labels.find((label) => label.kind === "acceleration" && label.bodyId === id)!;
      expect(v.vector).toBeDefined();
      const cross = (v.vector!.x2 - v.vector!.x1) * (a.marker!.y2 - a.marker!.y1) - (v.vector!.y2 - v.vector!.y1) * (a.marker!.x2 - a.marker!.x1);
      expect(Math.abs(cross)).toBeLessThan(1e-6);
    }
    for (const [index, label] of labels.entries()) for (const other of labels.slice(index + 1)) expect(overlaps(label, other), `${label.text} / ${other.text}`).toBe(false);
  });

  it("puts no v on a static answer", () => {
    expect(labelsNow(scene, scene, { ...incline, regime: "static", acceleration: 0 }, 1).some((label) => label.kind === "velocity")).toBe(false);
  });
});

describe("time track and graph placement", () => {
  const canvas = { width: 1280, height: 744 };
  it("sits the track inside the action band, right of the primary action, with over three thumbs of travel at 1280", () => {
    const track = trackPlacement({ canvas }), band = actionBand(canvas);
    expect(track.x).toBe(canvas.width / 2 + 28 + 12);
    expect(track.y + track.height).toBe(canvas.height - 24);
    expect(track.height).toBeGreaterThanOrEqual(44);
    expect(track.y).toBeGreaterThanOrEqual(band.y);
    expect(track.width - THUMB_WIDTH).toBeGreaterThanOrEqual(3 * THUMB_WIDTH);
    const narrow = trackPlacement({ canvas: { width: 768, height: 968 } });
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(768 - 16); // the row's whole right half, less the edge margin
  });

  it("puts the graphs in the first free corner, top right first", () => {
    const first = graphPlacement({ canvas });
    expect(first).toEqual({ x: canvas.width - 16 - GRAPH_SIZE.width, y: 16, ...GRAPH_SIZE });
    const second = graphPlacement({ canvas, avoid: [first!] });
    expect(second).toMatchObject({ x: 16, y: 16 });
  });

  // A crowded 768x600 canvas: everything below is taken by the scene.
  const small = { width: 768, height: 600 }, scene = { x: 0, y: 0, width: 768, height: 480 };
  it("hides the graphs rather than cover the scene when no corner is free", () => {
    expect(graphPlacement({ canvas: small, avoid: [scene] })).toBeNull();
  });

  it("keeps a crowded gauge and hint inside the canvas and out of the action band", () => {
    const band = actionBand(small);
    const { gauge, hint } = gaugePlacement({ anchor: { x: 384, y: 450 }, canvas: small, hint: { width: 320, height: 60 }, avoid: [scene], reserve: band.height });
    for (const rect of [gauge, hint]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(small.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(band.y);
    }
    expect(overlaps(gauge, hint)).toBe(false);
  });
});
