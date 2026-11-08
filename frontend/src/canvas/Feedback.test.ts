import { expect, it } from "vitest";
import { GUTTER, placeBubble } from "./Feedback";

const canvas = { width: 1208, height: 744 }, bubble = { width: 380, height: 38 };
const inside = ({ left, top }: { left: number; top: number }) => left >= GUTTER && top >= GUTTER && left + bubble.width <= canvas.width - GUTTER && top + bubble.height <= canvas.height - GUTTER;

it("sits right of its anchor when there is room", () => {
  expect(placeBubble({ x: 300, y: 300 }, bubble, canvas)).toEqual({ left: 306, top: 278, pointer: "left" });
});

it("flips left of an anchor near the right edge, with the tail on the right", () => {
  const placed = placeBubble({ x: 1100, y: 300 }, bubble, canvas);
  expect(placed.pointer).toBe("right");
  expect(placed.left + bubble.width).toBeLessThanOrEqual(1100);
  expect(inside(placed)).toBe(true);
});

it("drops below when neither side fits, and always stays inside the 16px gutter", () => {
  const narrow = { width: 420, height: 744 }, placed = placeBubble({ x: 210, y: 300 }, bubble, narrow);
  expect(placed.pointer).toBe("up");
  expect(placed.top).toBeGreaterThan(300);
  for (let x = 0; x <= canvas.width; x += 50) for (let y = 0; y <= canvas.height; y += 50) expect(inside(placeBubble({ x, y }, bubble, canvas)), `${x},${y}`).toBe(true);
});
