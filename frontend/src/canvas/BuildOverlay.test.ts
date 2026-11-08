import { expect, it } from "vitest";
import { selectionCluster } from "./BuildOverlay";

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
