import { expect, test, type CDPSession, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1194, height: 834 } });

type Cam = { x: number; y: number; scale: number; stageW: number; stageH: number; hostLeft: number; hostTop: number };
type BlockBox = { centerClientX: number; centerClientY: number; clientBottom: number; width: number; height: number };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function resetApp(page: Page) {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(500);
}

async function loadPreset(page: Page, n: number) {
  await page.getByRole("button", { name: "Presets" }).click();
  await page.locator('[role="dialog"] button').nth(n - 1).click();
  await page.waitForTimeout(500);
}

async function getCamera(page: Page): Promise<Cam> {
  return page.evaluate(() => {
    const group = (window as unknown as { Konva: { stages: { getLayers(): { getChildren(): { x(): number; y(): number; scaleX(): number }[] }[] }[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    return { x: group.x(), y: group.y(), scale: group.scaleX(), stageW: host.width, stageH: host.height, hostLeft: host.left, hostTop: host.top };
  });
}

async function firstBlockBox(page: Page): Promise<BlockBox> {
  return page.evaluate(() => {
    type KonvaRect = { width(): number; height(): number; getAbsoluteTransform(): { point(p: { x: number; y: number }): { x: number; y: number } } };
    const group = (window as unknown as { Konva: { stages: { getLayers(): { getChildren(): { find(selector: string): KonvaRect[] }[] }[] }[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    const rect = group.find("Rect").find((node) => Math.abs(node.width() - 56) < 1 && Math.abs(node.height() - 56) < 1)!;
    const transform = rect.getAbsoluteTransform();
    const a = transform.point({ x: 0, y: 0 }), b = transform.point({ x: 56, y: 56 });
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    return { centerClientX: host.left + (minX + maxX) / 2, centerClientY: host.top + (minY + maxY) / 2, clientBottom: host.top + maxY, width: maxX - minX, height: maxY - minY };
  });
}

async function touchPan(cdp: CDPSession, x0: number, y0: number, dx: number, dy: number, steps = 12) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await pause(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + dx * i / steps, y: y0 + dy * i / steps, id: 1 }] });
  }
  await pause(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function touchPinch(cdp: CDPSession, cx: number, cy: number, half0: number, half1: number, steps = 12) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx - half0, y: cy, id: 1 }, { x: cx + half0, y: cy, id: 2 }] });
  for (let i = 1; i <= steps; i++) {
    await pause(16);
    const half = half0 + (half1 - half0) * i / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx - half, y: cy, id: 1 }, { x: cx + half, y: cy, id: 2 }] });
  }
  await pause(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function drawSurfaceAndBox(page: Page, cx: number, cy: number) {
  const lineY = cy + 36;
  await page.mouse.move(cx - 140, lineY);
  await page.mouse.down();
  await page.mouse.move(cx + 140, lineY, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(40);
  const left = cx - 35, right = cx + 35, top = cy - 34, bottom = lineY - 2;
  await page.mouse.move(left, bottom);
  await page.mouse.down();
  await page.mouse.move(left, top, { steps: 4 });
  await page.mouse.move(right, top, { steps: 4 });
  await page.mouse.move(right, bottom, { steps: 4 });
  await page.mouse.move(left, bottom, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(60);
  return { cx, lineY };
}

test("pan and zoom hold across Build → Exercise → Analyze and rotation", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  for (const preset of [1, 4]) {
    await resetApp(page);
    await loadPreset(page, preset);
    await touchPan(cdp, 250, 220, 140, -90);
    await touchPinch(cdp, 640, 420, 70, 125);
    await page.waitForTimeout(150);
    const camBuild = await getCamera(page), blockBuild = await firstBlockBox(page);

    await page.getByRole("radio", { name: "Exercise" }).click();
    await page.waitForTimeout(550);
    const camEx = await getCamera(page), blockEx = await firstBlockBox(page);
    // The left tool rail collapses, widening the stage; keeping the stage centre shifts clientX by half the rail width.
    const railHalf = (camEx.stageW - camBuild.stageW) / 2;
    expect(Math.abs(camEx.scale - camBuild.scale)).toBeLessThan(1e-3);
    expect(Math.abs((blockEx.centerClientX - blockBuild.centerClientX) + railHalf)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockEx.centerClientY - blockBuild.centerClientY)).toBeLessThanOrEqual(2);

    await page.getByRole("radio", { name: "Analyze" }).click();
    await page.waitForTimeout(550);
    const camAn = await getCamera(page), blockAn = await firstBlockBox(page);
    expect(Math.abs(camAn.scale - camEx.scale)).toBeLessThan(1e-3);
    expect(Math.abs(blockAn.centerClientX - blockEx.centerClientX)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockAn.centerClientY - blockEx.centerClientY)).toBeLessThanOrEqual(2);

    await page.getByRole("radio", { name: "Build" }).click();
    await page.waitForTimeout(550);
    const camBack = await getCamera(page), blockBack = await firstBlockBox(page);
    expect(Math.abs(camBack.scale - camBuild.scale)).toBeLessThan(1e-3);
    expect(Math.abs(blockBack.centerClientX - blockBuild.centerClientX)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockBack.centerClientY - blockBuild.centerClientY)).toBeLessThanOrEqual(2);
  }

  // Rotation keeps the world point at the stage centre centred and preserves scale.
  const camLand = await getCamera(page);
  const worldCenter = { x: (camLand.stageW / 2 - camLand.x) / camLand.scale, y: (camLand.stageH / 2 - camLand.y) / camLand.scale };
  await page.setViewportSize({ width: 834, height: 1194 });
  await page.waitForTimeout(550);
  const camPort = await getCamera(page);
  expect(Math.abs(camPort.scale - camLand.scale)).toBeLessThan(1e-3);
  expect(Math.abs((camPort.x + worldCenter.x * camPort.scale) - camPort.stageW / 2)).toBeLessThanOrEqual(2);
  expect(Math.abs((camPort.y + worldCenter.y * camPort.scale) - camPort.stageH / 2)).toBeLessThanOrEqual(2);
});

test("panning during a camera ease settles the ease and follows the finger exactly", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);

  // Unowned Exercise → Analyze on Preset 4 starts a large 320 ms refit ease; engaging a pan mid-ease settles it at once.
  await resetApp(page);
  await loadPreset(page, 4);
  await page.getByRole("radio", { name: "Exercise" }).click();
  await page.waitForTimeout(500);
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.waitForTimeout(40);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 250, y: 220, id: 1 }] });
  await pause(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 262, y: 220, id: 1 }] });
  await page.waitForTimeout(20);
  const engagedAn = await getCamera(page);
  for (let i = 1; i <= 10; i++) {
    await pause(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 262 + 12 * i, y: 220, id: 1 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(450);
  const settledAn = await getCamera(page);
  expect(Math.abs((settledAn.x - engagedAn.x) - 120)).toBeLessThanOrEqual(1);
  expect(Math.abs(settledAn.y - engagedAn.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(settledAn.scale - engagedAn.scale)).toBeLessThan(1e-3);

  // Unowned Build auto-fit ease after placing a block near the edge also settles the moment the finger pans.
  await resetApp(page);
  await loadPreset(page, 1);
  await page.getByRole("button", { name: "Block" }).first().click();
  await page.mouse.click(1120, 120);
  await page.waitForTimeout(40);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 250, y: 220, id: 1 }] });
  await pause(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 265, y: 220, id: 1 }] });
  await page.waitForTimeout(20);
  const engagedBuild = await getCamera(page);
  for (let i = 1; i <= 10; i++) {
    await pause(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 265 + 15 * i, y: 220, id: 1 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(450);
  const settledBuild = await getCamera(page);
  expect(Math.abs((settledBuild.x - engagedBuild.x) - 150)).toBeLessThanOrEqual(1);
  expect(Math.abs(settledBuild.y - engagedBuild.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(settledBuild.scale - engagedBuild.scale)).toBeLessThan(1e-3);
});

test("sketch after pan or zoom lands under the ink and holds after the fade", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  const cases: [string, () => Promise<void>][] = [
    ["pan (+280, -140)", () => touchPan(cdp, 400, 500, 280, -140, 14)],
    ["zoom 1.8x", () => touchPinch(cdp, 600, 450, 100, 180, 14)],
    ["zoom 0.5x", () => touchPinch(cdp, 600, 450, 250, 125, 14)],
  ];

  for (const [, move] of cases) {
    await resetApp(page);
    await page.click('button[aria-label="Sketch"]');
    await page.waitForSelector('canvas[aria-label="Drawing area"]');
    await page.waitForTimeout(100);
    await move();
    await page.waitForTimeout(100);
    const camBefore = await getCamera(page);
    const drawn = await drawSurfaceAndBox(page, 630, 450);

    const response = page.waitForResponse((res) => res.url().includes("/api/describe"));
    await page.click('button[aria-label="Make the board"]');
    await response;
    await page.waitForTimeout(150);
    const camDuring = await getCamera(page), blockDuring = await firstBlockBox(page);
    expect(Math.abs(camDuring.x - camBefore.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(camDuring.y - camBefore.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(camDuring.scale - camBefore.scale)).toBeLessThan(1e-3);
    expect(Math.abs(blockDuring.centerClientX - drawn.cx)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockDuring.clientBottom - drawn.lineY)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockDuring.width - 56 * camBefore.scale)).toBeLessThanOrEqual(2);

    // Wait past the 900 ms ink fade and releaseFrame(): nothing should move.
    await page.waitForTimeout(1200);
    const camAfter = await getCamera(page), blockAfter = await firstBlockBox(page);
    expect(Math.abs(camAfter.x - camBefore.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(camAfter.y - camBefore.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(camAfter.scale - camBefore.scale)).toBeLessThan(1e-3);
    expect(Math.abs(blockAfter.centerClientX - drawn.cx)).toBeLessThanOrEqual(2);
    expect(Math.abs(blockAfter.clientBottom - drawn.lineY)).toBeLessThanOrEqual(2);
  }
});
