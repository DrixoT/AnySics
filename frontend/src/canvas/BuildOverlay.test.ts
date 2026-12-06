import { expect, it } from "vitest";
import { clusterAvoid, pulleyChipSpot, selectionCluster } from "./BuildOverlay";
import { presets } from "../scene/presets";
import { bodyPose, elementBounds } from "../scene/geometry";
import type { Scene } from "../scene/types";
import { rectSegmentDistance } from "../analyze/labels";
import { overlaps } from "../analyze/beats";

it("flips the selection cluster left and clamps it vertically without covering the element", () => {
  const size = { width: 696, height: 600 };
  const right = selectionCluster({ minX: 100, maxX: 156, minY: 200, maxY: 256 }, size, 2);
  expect(right.left).toBeGreaterThan(156);
  const left = selectionCluster({ minX: 600, maxX: 656, minY: 550, maxY: 606 }, size, 4);
  expect(left.left + 144).toBeLessThan(600);
  expect(left.top + 188).toBeLessThanOrEqual(size.height - 8);
  const above = selectionCluster({ minX: 100, maxX: 600, minY: 300, maxY: 540 }, size, 4);
  expect(above.top + 188).toBeLessThan(300);
});


it("uses a row when a tall selected surface leaves no room for a vertical cluster", () => {
  const bounds = { minX: 80, maxX: 620, minY: 140, maxY: 500 }, size = { width: 696, height: 600 };
  const cluster = selectionCluster(bounds, size, 4);
  expect(cluster.flexDirection).toBe("row");
  expect(cluster.left + cluster.width).toBeLessThanOrEqual(size.width - 8);
  expect(cluster.top + 44).toBeLessThan(bounds.minY);
});

it("puts a sloped block's cluster on the side away from the slope, clear of the rope and pulley", () => {
  const scene = presets[2], body = scene.bodies.find(({ surfaceId }) => surfaceId)!, size = { width: 1280, height: 744 };
  const avoid = clusterAvoid(scene, body.id, (x, y) => ({ x, y }))!, b = elementBounds(scene, body.id)!;
  const cluster = selectionCluster(b, size, 2, avoid), rect = { x: cluster.left, y: cluster.top, width: cluster.width, height: 92 };
  const pose = bodyPose(scene, body), center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  expect((center.x - pose.x) * avoid.normal!.x + (center.y - pose.y) * avoid.normal!.y).toBeGreaterThan(0);
  for (const line of avoid.segments) expect(rectSegmentDistance(rect, line)).toBeGreaterThanOrEqual(8);
  for (const other of avoid.rects) expect(overlaps(rect, other)).toBe(false);
  expect(rect.x).toBeGreaterThanOrEqual(8);
  expect(rect.y).toBeGreaterThanOrEqual(8);
  // A hanging block has no surface, so it keeps the beside/above layout.
  expect(clusterAvoid(scene, scene.bodies.find(({ surfaceId }) => !surfaceId)!.id, (x, y) => ({ x, y }))).toBeUndefined();
});

it("keeps a selected spring's k chip and delete off the block it stretches, on both spring presets", () => {
  for (const scene of [presets[6], presets[7]]) {
    const spring = scene.springs[0], size = { width: 1280, height: 744 }, avoid = clusterAvoid(scene, spring.id, (x, y) => ({ x, y }))!;
    const cluster = selectionCluster(elementBounds(scene, spring.id)!, size, 2, avoid), rect = { x: cluster.left, y: cluster.top, width: cluster.width, height: 92 };
    const block = elementBounds(scene, spring.bodyId)!;
    expect(overlaps(rect, { x: block.minX, y: block.minY, width: block.maxX - block.minX, height: block.maxY - block.minY })).toBe(false);
  }
});

/** The selected pulley's cluster (scrubber M plus delete) as a screen rect, with the world as the screen. */
function pulleyCluster(scene: Scene, id: string) {
  const size = { width: 1280, height: 744 }, avoid = clusterAvoid(scene, id, (x, y) => ({ x, y }))!;
  const cluster = selectionCluster(elementBounds(scene, id)!, size, 2, avoid);
  return { avoid, rect: { x: cluster.left, y: cluster.top, width: cluster.width, height: 92 } };
}

it("puts a selected pulley's mass chip and delete beside it, on the side its ropes leave clear", () => {
  const table = presets.find((scene) => scene.pulleys.length === 2)!, atwood = presets.find((scene) => scene.pulleys.some(({ mass }) => (mass ?? 0) > 0))!;
  for (const scene of [table, atwood]) for (const pulley of scene.pulleys) {
    const { avoid, rect } = pulleyCluster(scene, pulley.id);
    expect(avoid.normal).toBeUndefined();
    for (const line of avoid.segments) expect(rectSegmentDistance(rect, line)).toBeGreaterThanOrEqual(8);
    for (const other of avoid.rects) expect(overlaps(rect, other)).toBe(false);
  }
  // The table's left pulley has the rope to the table on its right, so its cluster goes left; the Atwood's stays right.
  const left = table.pulleys.reduce((a, b) => (a.x < b.x ? a : b));
  expect(pulleyCluster(table, left.id).rect.x + 144).toBeLessThan(left.x);
  expect(pulleyCluster(atwood, atwood.pulleys[0].id).rect.x).toBeGreaterThan(atwood.pulleys[0].x);
});

it("keeps a pulley's μ 0 chip off its ropes and its cluster", () => {
  const toScreen = (x: number, y: number) => ({ x, y });
  for (const scene of presets) for (const pulley of scene.pulleys) {
    const { avoid, rect: cluster } = pulleyCluster(scene, pulley.id);
    // Hovered (no cluster of its own) and selected.
    for (const spot of [pulleyChipSpot(scene, pulley, toScreen), pulleyChipSpot(scene, pulley, toScreen, cluster)]) {
      for (const line of avoid.segments) expect(rectSegmentDistance(spot, line)).toBeGreaterThanOrEqual(4);
    }
    expect(overlaps(pulleyChipSpot(scene, pulley, toScreen, cluster), cluster)).toBe(false);
  }
});
