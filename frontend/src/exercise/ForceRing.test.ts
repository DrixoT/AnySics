import { describe, expect, it } from "vitest";
import { forceRingPoints } from "./ForceRing";

describe("force ring layout", () => {
  it("places nine evenly spaced points at radius 96: the forces, motion and air, and the acceleration", () => {
    const points = forceRingPoints();
    expect(points).toHaveLength(9);
    for (const point of points) expect(Math.hypot(point.x, point.y)).toBeCloseTo(96);
    const angles = points.map(({x,y}) => (Math.atan2(y,x) + Math.PI * 2) % (Math.PI * 2));
    const gaps = angles.map((angle,index) => { const next=angles[(index+1)%angles.length]; return (next-angle+Math.PI*2)%(Math.PI*2); }).sort((a,b)=>a-b);
    for (const gap of gaps) expect(gap).toBeCloseTo(Math.PI*2/9);
  });
  it("keeps ten buttons apart in a fluid, the 44px targets clear of each other", () => {
    const points = forceRingPoints(96, 10);
    expect(Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)).toBeGreaterThan(44 + 8);
  });
});
