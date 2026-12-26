import { expect, test, type CDPSession, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1194, height: 834 } });

const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number; id: number }[]) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: p.id })) });
const pen = (cdp: CDPSession, type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number) =>
  cdp.send("Input.dispatchMouseEvent", { type, x: Math.round(x), y: Math.round(y), button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen" });

async function openFreshSketch(page: Page) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Sketch" }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
}

async function inkStats(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Drawing area"]');
    if (!canvas || !canvas.width || !canvas.height) return { pixels: 0, height: 0, maxY: 0 };
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    const ratio = window.devicePixelRatio || 1;
    let pixels = 0, minY = Infinity, maxY = -Infinity;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4 + 3] > 20) { pixels++; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
    }
    return { pixels, height: pixels ? (maxY - minY) / ratio : 0, maxY: pixels ? maxY / ratio : 0 };
  });
}

async function cameraOf(page: Page) {
  return page.evaluate(() => {
    const group = (window as unknown as { Konva: { stages: { getLayers(): { getChildren(): { x(): number; y(): number; scaleX(): number }[] }[] }[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    return { x: group.x(), y: group.y(), scale: group.scaleX() };
  });
}

test("a palm touch while the pencil is drawing never cancels or joins the pen stroke", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await openFreshSketch(page);

  // Default (Finger off): resting a palm mid-stroke leaves the pen stroke intact.
  await pen(cdp, "mousePressed", 350, 400);
  await pen(cdp, "mouseMoved", 550, 400);
  await page.waitForTimeout(30);
  const mid = await inkStats(page);
  expect(mid.pixels).toBeGreaterThan(200);
  await touch(cdp, "touchStart", [{ x: 700, y: 600, id: 1 }]);
  await touch(cdp, "touchMove", [{ x: 760, y: 630, id: 1 }]);
  await pen(cdp, "mouseMoved", 750, 400);
  await pen(cdp, "mouseReleased", 750, 400);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(60);
  const offResult = await inkStats(page);
  expect(offResult.pixels).toBeGreaterThan(mid.pixels);
  expect(offResult.height).toBeLessThan(12);
  await expect(page.getByRole("button", { name: "Make the board" })).toBeEnabled();

  // Finger on: a palm touching while the pencil draws is still ignored, while a second finger still cancels a finger stroke.
  await page.getByRole("button", { name: "Clear the drawing" }).click();
  await page.getByRole("button", { name: "Pen options" }).click();
  const finger = page.getByRole("switch", { name: "Draw with finger" });
  await finger.click();
  await expect(finger).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await pen(cdp, "mousePressed", 350, 350);
  await pen(cdp, "mouseMoved", 500, 350);
  await touch(cdp, "touchStart", [{ x: 800, y: 650, id: 1 }]);
  await touch(cdp, "touchMove", [{ x: 860, y: 680, id: 1 }]);
  await pen(cdp, "mouseMoved", 650, 350);
  await pen(cdp, "mouseReleased", 650, 350);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(60);
  const onResult = await inkStats(page);
  expect(onResult.pixels).toBeGreaterThan(400);
  expect(onResult.height).toBeLessThan(12);

  // Finger on, palm resting before the pen lands: the pen takes over cleanly without merging the palm's point.
  await page.getByRole("button", { name: "Clear the drawing" }).click();
  await touch(cdp, "touchStart", [{ x: 850, y: 650, id: 1 }]);
  await pen(cdp, "mousePressed", 400, 350);
  await pen(cdp, "mouseMoved", 550, 350);
  await touch(cdp, "touchMove", [{ x: 880, y: 660, id: 1 }]);
  await pen(cdp, "mouseReleased", 550, 350);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(60);
  const palmFirst = await inkStats(page);
  expect(palmFirst.pixels).toBeGreaterThan(200);
  expect(palmFirst.height).toBeLessThan(12);

  // A touch-started stroke is still cancelled when a second finger lands for a pinch.
  await page.getByRole("button", { name: "Clear the drawing" }).click();
  await touch(cdp, "touchStart", [{ x: 400, y: 450, id: 1 }]);
  await touch(cdp, "touchMove", [{ x: 460, y: 450, id: 1 }]);
  await touch(cdp, "touchStart", [{ x: 460, y: 450, id: 1 }, { x: 660, y: 450, id: 2 }]);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(60);
  expect((await inkStats(page)).pixels).toBe(0);
});

test("the board is immediately touchable during the ink fade after Make the board", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await openFreshSketch(page);

  // Draw a surface and a box on it, then turn it into the board.
  for (const stroke of [
    [[490, 490], [630, 490], [770, 490]],
    [[595, 488], [595, 420], [665, 420], [665, 488], [595, 488]],
  ]) {
    await pen(cdp, "mousePressed", stroke[0][0], stroke[0][1]);
    for (const [x, y] of stroke.slice(1)) { await page.waitForTimeout(10); await pen(cdp, "mouseMoved", x, y); }
    await pen(cdp, "mouseReleased", stroke.at(-1)![0], stroke.at(-1)![1]);
  }
  const done = page.waitForResponse((response) => response.url().includes("/api/describe"));
  await page.getByRole("button", { name: "Make the board" }).click();
  await done;
  await page.waitForTimeout(80);

  // During the 900 ms fade, the SketchLayer wrapper is still mounted over the board but lets every touch pass through.
  const fade = await page.evaluate(() => {
    const canvas = document.querySelector('canvas[aria-label="Drawing area"]');
    const wrapper = canvas?.parentElement;
    return {
      present: !!canvas,
      pointerEvents: wrapper ? getComputedStyle(wrapper).pointerEvents : null,
      blockedCenter: document.elementFromPoint(600, 450) === wrapper,
    };
  });
  expect(fade).toEqual({ present: true, pointerEvents: "none", blockedCenter: false });

  const before = await cameraOf(page);
  await touch(cdp, "touchStart", [{ x: 350, y: 350, id: 1 }]);
  for (let step = 1; step <= 6; step++) { await page.waitForTimeout(12); await touch(cdp, "touchMove", [{ x: 350 + step * 16, y: 350, id: 1 }]); }
  await touch(cdp, "touchEnd", []);
  const after = await cameraOf(page);
  expect(Math.round(after.x - before.x)).toBeGreaterThanOrEqual(80);

  // Once the fade finishes, Make the board's own drawing is still kept when reopening Sketch.
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toHaveCount(0, { timeout: 2000 });
  await page.getByRole("button", { name: "Sketch" }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
  expect((await inkStats(page)).pixels).toBeGreaterThan(400);
});

test("loading a preset while Sketch is open closes Sketch and clears its ink", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await openFreshSketch(page);

  await pen(cdp, "mousePressed", 400, 400);
  await pen(cdp, "mouseMoved", 600, 400);
  await pen(cdp, "mouseReleased", 600, 400);
  await page.waitForTimeout(50);
  expect((await inkStats(page)).pixels).toBeGreaterThan(200);

  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 1", exact: true }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toHaveCount(0);

  await page.getByRole("button", { name: "Sketch" }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
  expect((await inkStats(page)).pixels).toBe(0);
});

test("the Sketch text draft stays visible when a short viewport shrinks over it", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 834, height: 1194 });
  await openFreshSketch(page);

  await page.getByRole("radio", { name: "Text" }).click();
  await pen(cdp, "mousePressed", 400, 1050);
  await pen(cdp, "mouseReleased", 400, 1050);
  const input = page.locator("input[data-label]");
  await expect(input).toBeVisible();

  await page.setViewportSize({ width: 834, height: 500 });
  await expect.poll(async () => {
    const box = await input.boundingBox();
    return box !== null && box.y >= 0 && box.y + box.height <= 500;
  }).toBe(true);
});
