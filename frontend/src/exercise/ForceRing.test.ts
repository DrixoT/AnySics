import { describe, expect, it } from "vitest";
import { forceRingPoints } from "./ForceRing";

describe("force ring layout", () => {
  it("places eight evenly spaced points at radius 96", () => {
    const points = forceRingPoints();
    expect(points).toHaveLength(8);
    for (const point of points) expect(Math.hypot(point.x, point.y)).toBeCloseTo(96);
    const angles = points.map(({x,y}) => (Math.atan2(y,x) + Math.PI * 2) % (Math.PI * 2));
    const gaps = angles.map((angle,index) => { const next=angles[(index+1)%angles.length]; return (next-angle+Math.PI*2)%(Math.PI*2); }).sort((a,b)=>a-b);
    for (const gap of gaps) expect(gap).toBeCloseTo(Math.PI*2/8);
  });
});
