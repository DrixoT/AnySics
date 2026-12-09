import { expect, test } from "@playwright/test";
import type { CDPSession, Page } from "@playwright/test";

test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true });

async function touchTap(cdp: CDPSession, x: number, y: number, id = 1) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id }] });
  await new Promise((resolve) => setTimeout(resolve, 30));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 50));
}

async function touchPan(cdp: CDPSession, x0: number, y0: number, dx: number, dy: number, steps = 12, id = 1) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id }] });
  await new Promise((resolve) => setTimeout(resolve, 16));
  for (let step = 1; step <= steps; step++) {
    const f = step / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + dx * f, y: y0 + dy * f, id }] });
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 50));
}

async function touchPinch(cdp: CDPSession, cx: number, cy: number, half0: number, half1: number, steps = 14) {
  const pair = (f: number) => {
    const half = half0 + (half1 - half0) * f;
    return [{ x: cx - half, y: cy, id: 1 }, { x: cx + half, y: cy, id: 2 }];
  };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pair(0)[0]] });
  await new Promise((resolve) => setTimeout(resolve, 16));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(0) });
  await new Promise((resolve) => setTimeout(resolve, 16));
  for (let step = 1; step <= steps; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pair(step / steps) });
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [pair(1)[1]] });
  await new Promise((resolve) => setTimeout(resolve, 16));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 60));
}

async function openPreset(page: Page, preset: number) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Presets", exact: true }).click();
  await page.getByRole("button", { name: `Preset ${preset}`, exact: true }).click();
  await page.waitForTimeout(450);
}

async function addWeightArrow(page: Page, cdp: CDPSession) {
  await page.getByRole("radio", { name: "Exercise", exact: true }).click();
  await page.waitForTimeout(450);
  await page.locator('.canvas-element-button[aria-label^="Block"]').first().evaluate((el) => (el as HTMLElement).click());
  const weight = page.locator('.exercise-ring-button[aria-label*="Weight"]');
  await expect(weight).toBeVisible();
  await page.waitForTimeout(250);
  const box = (await weight.boundingBox())!;
  await touchTap(cdp, box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.canvas-element-button[aria-label^="Weight"]')).toHaveCount(1);
}

async function arrowHandles(page: Page) {
  return page.evaluate(() => {
    type Node = {
      name: () => string; draggable: () => boolean; radius?: () => number; fontSize?: () => number;
      getAbsolutePosition: () => { x: number; y: number }; getAbsoluteScale: () => { x: number; y: number };
      getParent: () => { find: (selector: string) => Node[] };
    };
    type Stage = {
      getLayers: () => { getChildren: () => { x: () => number; y: () => number; scaleX: () => number; find: (selector: string) => Node[] }[] }[];
      getIntersection: (pos: { x: number; y: number }) => Node | null;
    };
    const stage = (window as unknown as { Konva: { stages: Stage[] } }).Konva.stages[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    const group = stage.getLayers()[0].getChildren()[0], scale = group.scaleX();
    const tip = group.find("Circle").find((node) => node.draggable() && node.radius?.() === 22);
    const tail = group.find("Circle").find((node) => node.name() === "point-handle");
    if (!tip || !tail) return null;
    const tipPos = tip.getAbsolutePosition(), tailPos = tail.getAbsolutePosition();
    const tipRadius = tip.radius!() * tip.getAbsoluteScale().x, tailRadius = tail.radius!() * tail.getAbsoluteScale().x;
    const label = tip.getParent().find("Text")[0];
    const fontScreen = label ? label.fontSize!() * label.getAbsoluteScale().x : 0;
    const midHit = stage.getIntersection({ x: (tipPos.x + tailPos.x) / 2, y: (tipPos.y + tailPos.y) / 2 });
    return {
      scale,
      tipClient: { x: host.left + tipPos.x, y: host.top + tipPos.y },
      tipRadius,
      tailRadius,
      shaftLength: Math.hypot(tipPos.x - tailPos.x, tipPos.y - tailPos.y),
      fontScreen,
      midHit: midHit ? midHit.name() || "shape" : null,
      camera: { x: group.x(), y: group.y() },
    };
  });
}

test("force arrow handles keep their fitted size and stay apart at zoom 0.4 and 3", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await openPreset(page, 2);
  await addWeightArrow(page, cdp);

  // Handles keep the size they have at the fit whatever the pinch zoom: at least 44 px across, and tip and tail never overlap.
  const fitted = (await arrowHandles(page))!;
  expect(fitted.tipRadius).toBeGreaterThanOrEqual(22);
  await touchPinch(cdp, 600, 420, 55, 130, 14);
  await page.locator('.canvas-element-button[aria-label^="Weight"]').evaluate((el) => (el as HTMLElement).click());
  await expect.poll(async () => (await arrowHandles(page))?.scale ?? 0).toBeGreaterThan(2.5);
  const zoomedIn = (await arrowHandles(page))!;
  expect(zoomedIn.tipRadius).toBeCloseTo(fitted.tipRadius, 0);
  expect(zoomedIn.tailRadius).toBeCloseTo(fitted.tailRadius, 0);
  expect(zoomedIn.tipRadius + zoomedIn.tailRadius).toBeLessThan(zoomedIn.shaftLength - 10);
  expect(zoomedIn.midHit).toBeNull();
  expect(zoomedIn.fontScreen).toBeCloseTo(fitted.fontScreen, 0);

  // Zoom out to ~0.4x and verify targets stay >= 22px radius and dragging 12px off the tip aims without panning.
  await touchPinch(cdp, 600, 420, 220, 50, 14);
  await touchPinch(cdp, 600, 420, 220, 55, 14);
  await page.locator('.canvas-element-button[aria-label^="Weight"]').evaluate((el) => (el as HTMLElement).click());
  await expect.poll(async () => (await arrowHandles(page))?.scale ?? 9).toBeLessThan(0.5);
  const zoomedOut = (await arrowHandles(page))!;
  expect(zoomedOut.tipRadius).toBeCloseTo(fitted.tipRadius, 0);
  expect(zoomedOut.tailRadius).toBeCloseTo(fitted.tailRadius, 0);
  expect(zoomedOut.tipRadius + zoomedOut.tailRadius).toBeLessThan(zoomedOut.shaftLength - 10);
  expect(zoomedOut.fontScreen).toBeCloseTo(fitted.fontScreen, 0);

  const labelBefore = await page.locator('.canvas-element-button[aria-label^="Weight"]').getAttribute("aria-label");
  await touchPan(cdp, zoomedOut.tipClient.x + 12, zoomedOut.tipClient.y, 0, 80, 10);
  const after = (await arrowHandles(page))!;
  const labelAfter = await page.locator('.canvas-element-button[aria-label^="Weight"]').getAttribute("aria-label");
  expect(labelAfter).not.toBe(labelBefore);
  expect(Math.hypot(after.camera.x - zoomedOut.camera.x, after.camera.y - zoomedOut.camera.y)).toBeLessThan(1);
});

test("deselecting a force arrow on empty board closes the agent choices", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await openPreset(page, 2);
  await addWeightArrow(page, cdp);

  const choices = page.locator("[data-agent-choice]");
  await expect(choices).toHaveCount(3);

  // Panning empty space deselects the arrow and closes the agent picker.
  await touchPan(cdp, 180, 200, 100, -40, 10);
  await expect(choices).toHaveCount(0);

  // Re-selecting the arrow reopens the agent picker, and tapping empty space closes it again.
  await page.locator('.canvas-element-button[aria-label^="Weight"]').evaluate((el) => (el as HTMLElement).click());
  await expect(choices).toHaveCount(3);
  await touchTap(cdp, 180, 200);
  await expect(choices).toHaveCount(0);
});
