import { expect, test } from "@playwright/test";

// Once the board is panned it stays where the student put it: placing a block does not refit it under their hand.
test("a panned board holds still when a block is placed", async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(800);
  const where = () => page.evaluate(() => {
    const group = (window as unknown as { Konva: { stages: { getLayers(): { getChildren(): { x(): number; y(): number; scaleX(): number }[] }[] }[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    return { x: Math.round(group.x()), y: Math.round(group.y()), scale: +group.scaleX().toFixed(3) };
  });
  const start = await where();
  await page.mouse.move(300, 250); await page.mouse.down(); await page.mouse.move(100, 250, { steps: 10 }); await page.mouse.up();
  const panned = await where();
  expect(panned).toEqual({ ...start, x: start.x - 200 });
  await page.getByRole("button", { name: "Block" }).first().click();
  await page.mouse.click(1050, 300);
  await page.waitForTimeout(900);
  expect(await where()).toEqual(panned);
});

test("dragging empty board with a placing tool armed pans instead of placing", async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(800);
  const where = () => page.evaluate(() => {
    const group = (window as unknown as { Konva: { stages: { getLayers(): { getChildren(): { x(): number; y(): number; scaleX(): number }[] }[] }[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    return { x: Math.round(group.x()), y: Math.round(group.y()), scale: +group.scaleX().toFixed(3) };
  });
  const blocks = page.locator('#stage-host .canvas-element-button[aria-label^="Block"]');
  const start = await where();
  const countBefore = await blocks.count();
  await page.getByRole("button", { name: "Block" }).first().click();
  await page.mouse.move(300, 250); await page.mouse.down(); await page.mouse.move(100, 250, { steps: 10 }); await page.mouse.up();
  expect(await where()).toEqual({ ...start, x: start.x - 200 });
  await expect(blocks).toHaveCount(countBefore);
  await page.mouse.click(1050, 300);
  await expect(blocks).toHaveCount(countBefore + 1);
});
