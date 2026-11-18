import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { BODY_SIZE, bodyPose, pulleyRadius, ropePath } from "../scene/geometry";
import type { Analysis } from "./api";
import { overlaps } from "./beats";
import { aiForceSegments, bodyBox, endSceneForAnswer, forceChipRect, gaugePlacement, hideCrowded, labelsNow, layoutAnalyzeLabels, sceneAt, placeLabel, rectDistance, rectSegmentDistance, GAUGE_SIZE, LABEL_CLEARANCE } from "./labels";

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

/** Preset 3 (block A on a 30° incline, block B hanging) as a correct AI answer. */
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
  hint: "The 19.6 N pull beats friction's 6.8 N limit, so the system accelerates at 2.90 m/s².",
};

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

  it("tries full label boxes against the occupied obstacles", () => {
    const blocked = { x: 0, y: 0, width: 10, height: 10 };
    expect(placeLabel([{ ...blocked }, { x: 20, y: 0, width: 10, height: 10 }], { segments: [], rects: [blocked] }, 4)).toEqual({ x: 20, y: 0, width: 10, height: 10 });
  });

  const scene = endSceneForAnswer(presets[2], incline), labels = layoutAnalyzeLabels(scene, incline, 1);
  const accelerations = labels.filter(({ kind }) => kind === "acceleration");

  it("points each preset 3 `a` marker along that body's displacement", () => {
    expect(accelerations).toHaveLength(2);
    for (const label of accelerations) {
      const before = bodyPose(presets[2], presets[2].bodies.find(({ id }) => id === label.bodyId)!), after = bodyPose(scene, scene.bodies.find(({ id }) => id === label.bodyId)!);
      const marker = label.marker!, length = Math.hypot(marker.x2 - marker.x1, marker.y2 - marker.y1), travel = Math.hypot(after.x - before.x, after.y - before.y);
      expect(length).toBeCloseTo(44);
      expect((marker.x2 - marker.x1) / length).toBeCloseTo((after.x - before.x) / travel);
      expect((marker.y2 - marker.y1) / length).toBeCloseTo((after.y - before.y) / travel);
    }
  });

  it("keeps each preset 3 `a` label 12px clear of force arrows, ropes and bodies", () => {
    const path = ropePath(scene, scene.ropes[0]), ropes = Array.from({ length: path.length / 2 - 1 }, (_, i) => ({ x1: path[i * 2], y1: path[i * 2 + 1], x2: path[i * 2 + 2], y2: path[i * 2 + 3] }));
    const arrows = aiForceSegments(scene, incline).map(({ start, end }) => ({ x1: start.x, y1: start.y, x2: end.x, y2: end.y }));
    for (const label of accelerations) {
      for (const line of [...arrows, ...ropes]) expect(rectSegmentDistance(label, line)).toBeGreaterThanOrEqual(LABEL_CLEARANCE);
      for (const body of scene.bodies) expect(rectDistance(label, bodyBox(scene, body))).toBeGreaterThanOrEqual(LABEL_CLEARANCE);
    }
  });

  it("keeps preset 4 force labels within 32 screen px of their tips and 16 screen px from the gauge", () => {
    const origin = presets[3], forces = answer(["b1", "b2"]), scale = 0.6;
    const gaugeKeepOut = { x: 340, y: 405, width: 280, height: 76 };
    const end = endSceneForAnswer(origin, forces, scale), labels = layoutAnalyzeLabels(end, forces, scale, [gaugeKeepOut]);
    const arrows = aiForceSegments(end, forces, scale);
    for (const label of labels.filter(({ kind }) => kind === "force" || kind === "tension")) {
      const tip = arrows.filter(({ force }) => force.bodyId === label.bodyId).map(({ end: point }) => point).sort((a, b) => rectDistance(label, { ...a, width: 0, height: 0 }) - rectDistance(label, { ...b, width: 0, height: 0 }))[0];
      expect(rectDistance(label, { ...tip, width: 0, height: 0 }) * scale).toBeLessThanOrEqual(32);
      expect(rectDistance(label, gaugeKeepOut)).toBeGreaterThan(0);
    }
  });
});

describe("gauge and hint placement", () => {
  const actionSlot = (canvas: { width: number; height: number }) => ({ x: canvas.width / 2 - 44, y: canvas.height - 96, width: 88, height: 88 });
  const inside = (rect: { x: number; y: number; width: number; height: number }, canvas: { width: number; height: number }) => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= canvas.width && rect.y + rect.height <= canvas.height;

  it.each([[{ width: 1280, height: 744 }], [{ width: 768, height: 968 }]])("never covers the primary action or leaves a %o canvas (preset 3 anchors)", (canvas) => {
    const hint = { width: 320, height: 60 };
    for (let x = 0; x <= canvas.width; x += 32) for (let y = 0; y <= canvas.height; y += 32) {
      const { gauge, hint: box } = gaugePlacement({ anchor: { x, y }, canvas, hint });
      for (const rect of [gauge, box]) {
        expect(overlaps(rect, actionSlot(canvas)), `anchor ${x},${y}`).toBe(false);
        expect(inside(rect, canvas), `anchor ${x},${y}`).toBe(true);
      }
      expect(overlaps(gauge, box)).toBe(false);
    }
  });

  it("moves the preset 3 hint beside the gauge rather than over the Play button", () => {
    const canvas = { width: 1280, height: 744 }, anchor = { x: 648, y: 600 };
    const { gauge, hint } = gaugePlacement({ anchor, canvas, hint: { width: 320, height: 60 }, avoid: [{ x: 880, y: 520, width: 90, height: 180 }] });
    expect(gauge).toEqual({ x: 648 - GAUGE_SIZE.width / 2, y: 600, ...GAUGE_SIZE });
    expect(hint.pointer).toBe("right");
    expect(hint.x + hint.width).toBeLessThanOrEqual(gauge.x);
  });

  it("keeps the hint under the gauge when there is room", () => {
    const { hint } = gaugePlacement({ anchor: { x: 300, y: 400 }, canvas: { width: 768, height: 968 }, hint: { width: 320, height: 60 } });
    expect(hint.pointer).toBe("up");
  });
});

describe("force value chip", () => {
  it.each([1, 0.8])("never covers a preset 3 label, body or arrow head at scale %f", (scale) => {
    const origin = presets[2], scene = endSceneForAnswer(origin, incline, scale), labels = labelsNow(scene, origin, incline, scale);
    for (const { index, end } of aiForceSegments(scene, incline, scale)) {
      const rect = forceChipRect(scene, origin, incline, scale, [], index, { width: 90 / scale, height: 28 / scale })!;
      for (const label of labels) expect(overlaps(rect, label), `chip ${index} covers ${label.text}`).toBe(false);
      for (const body of scene.bodies) expect(overlaps(rect, bodyBox(scene, body)), `chip ${index} covers a body`).toBe(false);
      for (const head of aiForceSegments(scene, incline, scale)) expect(rectDistance(rect, { ...head.end, width: 0, height: 0 }), `chip ${index} covers a head`).toBeGreaterThan(0);
      expect(rectDistance(rect, { ...end, width: 0, height: 0 })).toBeLessThan(60 / scale);
    }
  });

  it("keeps the chip inside the canvas when a candidate fits", () => {
    const origin = presets[2], scene = endSceneForAnswer(origin, incline), [first] = aiForceSegments(scene, incline);
    const canvas = { x: first.end.x - 20, y: first.end.y - 200, width: 400, height: 400 };
    const rect = forceChipRect(scene, origin, incline, 1, [], first.index, { width: 90, height: 28 }, canvas)!;
    expect(rect.x).toBeGreaterThanOrEqual(canvas.x);
    expect(rect.x + rect.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  });
});

describe("end pose pulley clearance", () => {
  it("stops the preset 3 incline block a block length short of the pulley, in every frame", () => {
    const origin = presets[2], pulley = origin.pulleys[0], surface = origin.surfaces[0], radius = pulleyRadius(origin, pulley);
    const slope = { x: Math.cos(surface.angleDeg * Math.PI / 180), y: -Math.sin(surface.angleDeg * Math.PI / 180) };
    for (const progress of [0.5, 1]) {
      const scene = sceneAt(origin, incline, progress), body = scene.bodies.find(({ id }) => id === "b1")!, pose = bodyPose(scene, body);
      expect((pulley.x - pose.x) * slope.x + (pulley.y - pose.y) * slope.y - radius - BODY_SIZE / 2).toBeGreaterThanOrEqual(BODY_SIZE - 0.1); // the pulley sits within 0.1 of the slope's end
    }
  });

  it("stops the rising Atwood block a block length below the pulley", () => {
    const origin = presets[3], pulley = origin.pulleys[0], scene = endSceneForAnswer(origin, answer(["b1", "b2"]));
    const rising = scene.bodies.find(({ id }) => id === "b1")!;
    expect(bodyPose(scene, rising).y - BODY_SIZE / 2 - (pulley.y + pulleyRadius(origin, pulley))).toBeGreaterThanOrEqual(BODY_SIZE - 0.01);
  });
});

describe("tension labels", () => {
  it("labels every tension arrow T and shows the value once, on the hanging block", () => {
    const scene = endSceneForAnswer(presets[2], incline), texts = layoutAnalyzeLabels(scene, incline, 1).map(({ text, bodyId }) => ({ text, bodyId }));
    expect(texts).toContainEqual({ text: "T", bodyId: "b1" });
    expect(texts.filter(({ text }) => text.startsWith("T "))).toEqual([{ text: "T = 20.7 N", bodyId: "b2" }]);
    const atwood = endSceneForAnswer(presets[3], answer(["b1", "b2"])), labels = layoutAnalyzeLabels(atwood, answer(["b1", "b2"]), 1);
    expect(labels.filter(({ text }) => text === "T")).toHaveLength(1);
    expect(labels.filter(({ text }) => text === "T = 23.5 N")).toHaveLength(1);
  });
});

describe("decluttered analyze labels", () => {
  it("shows one v and a badge for blocks tied by the rope, and keeps both blocks' arrows", () => {
    const scene = endSceneForAnswer(presets[2], incline), labels = layoutAnalyzeLabels(scene, incline, 1);
    const badges = labels.filter(({ kind, hidden }) => (kind === "velocity" || kind === "acceleration") && !hidden);
    expect(badges).toHaveLength(2);
    expect(new Set(badges.map(({ bodyId }) => bodyId)).size).toBe(1);
    for (const id of ["b1", "b2"]) {
      expect(labels.find(({ kind, bodyId }) => kind === "acceleration" && bodyId === id)?.marker).toBeDefined();
      expect(labels.find(({ kind, bodyId }) => kind === "velocity" && bodyId === id)?.vector).toBeDefined();
    }
  });

  it.each([[2, incline], [3, answer(["b1", "b2"])]] as const)("never draws two labels on top of each other while preset %i runs", (index, shown) => {
    const origin = presets[index];
    for (const progress of [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]) {
      const drawn = labelsNow(sceneAt(origin, shown, progress), origin, shown, 1).filter(({ hidden, width, height }) => !hidden && width > 0 && height > 0);
      for (const [i, label] of drawn.entries()) for (const other of drawn.slice(i + 1)) {
        if (label.bodyId !== undefined && label.bodyId === other.bodyId) continue;
        expect(overlaps(label, other), `${label.text} / ${other.text} at ${progress}`).toBe(false);
      }
    }
  });

  it("hides the lower-ranked of two labels that meet, and a badge's lines together", () => {
    const at = (x: number) => ({ x, y: 0, width: 20, height: 10 });
    const labels = hideCrowded([
      { ...at(0), kind: "force", text: "T", bodyId: "b2", color: "force-tension" },
      { ...at(5), kind: "velocity", text: "v", bodyId: "b1", color: "ink" },
      { ...at(100), kind: "acceleration", text: "a", bodyId: "b1", color: "ink" },
      { ...at(108), kind: "tension", text: "T = 20.7 N", color: "force-tension" },
    ]);
    expect(labels.map(({ hidden }) => !!hidden)).toEqual([true, false, false, true]);
  });
});
