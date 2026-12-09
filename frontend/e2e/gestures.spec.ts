import { expect, test } from "@playwright/test";
import type { CDPSession, Page } from "@playwright/test";

test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true });

type KonvaNode = {
  x(): number;
  y(): number;
  scaleX(): number;
  opacity(): number;
  isListening(): boolean;
  draggable(): boolean;
  getClassName(): string;
  getParent(): KonvaNode | null;
  getClientRect(cfg?: { relativeTo?: unknown }): { x: number; y: number; width: number; height: number };
  text(): string;
};
type KonvaStage = {
  getLayers(): { getChildren(): KonvaNode[] }[];
  find(selector: string): KonvaNode[];
  getIntersection(pos: { x: number; y: number }): KonvaNode | null;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function openBoard(page: Page) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(450);
}

async function loadPreset(page: Page, n: number) {
  await page.getByRole("button", { name: "Presets", exact: true }).click();
  await page.getByRole("button", { name: `Preset ${n}`, exact: true }).click();
  await page.waitForTimeout(450);
}

async function camera(page: Page) {
  return page.evaluate(() => {
    const group = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0].getLayers()[0].getChildren()[0];
    return { x: group.x(), y: group.y(), scale: group.scaleX() };
  });
}

async function blockCenter(page: Page) {
  return page.evaluate(() => {
    const stage = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    const label = stage.find("Text").find((node) => /kg$/.test(node.text()))!;
    const rect = label.getParent()!.getClientRect({ relativeTo: stage });
    return { x: host.left + rect.x + rect.width / 2, y: host.top + rect.y + rect.height / 2 };
  });
}

async function touchDrag(cdp: CDPSession, x0: number, y0: number, x1: number, y1: number, steps = 10, id = 1) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id }] });
  await sleep(16);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, id }],
    });
    await sleep(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(50);
}

async function touchTap(cdp: CDPSession, x: number, y: number, id = 1) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id }] });
  await sleep(32);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(60);
}

test("pen drag released off the stage leaves no ghost pointer and 1-finger pan is exact", async ({ page }) => {
  await openBoard(page);
  await loadPreset(page, 1);
  const cdp = await page.context().newCDPSession(page);
  const block = await blockCenter(page);

  // Two off-stage pen drags in a row (releasing over the header) previously leaked ghost pointers that broke pan and pinch.
  for (const pointerId of [101, 102]) {
    await page.evaluate(({ bx, by, id }) => {
      const canvas = document.querySelector("#stage-host canvas")!;
      const header = document.querySelector("header")!;
      canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id, pointerType: "pen", isPrimary: true, button: 0, buttons: 1, clientX: bx, clientY: by }));
      canvas.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: id, pointerType: "pen", isPrimary: true, button: 0, buttons: 1, clientX: bx, clientY: by - 40 }));
      header.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: id, pointerType: "pen", isPrimary: true, button: 0, buttons: 0, clientX: bx, clientY: 20 }));
    }, { bx: block.x, by: block.y, id: pointerId });
  }
  await sleep(60);

  const before = await camera(page);
  await touchDrag(cdp, 250, 200, 400, 200);
  const after = await camera(page);
  expect(after.x - before.x).toBeCloseTo(150, 1);
  expect(after.y - before.y).toBeCloseTo(0, 1);
  expect(after.scale).toBeCloseTo(before.scale, 4);
});

test("lifting one finger mid-pinch continues panning and re-placing it does not jump", async ({ page }) => {
  await openBoard(page);
  const cdp = await page.context().newCDPSession(page);

  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 350, y: 250, id: 1 }, { x: 450, y: 250, id: 2 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 340, y: 250, id: 1 }, { x: 460, y: 250, id: 2 }] });
  await sleep(16);
  const afterPinch = await camera(page);

  // Lift finger 2, then keep sliding finger 1 by (+200, 0).
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [{ x: 460, y: 250, id: 2 }] });
  await sleep(16);
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 340 + 25 * i, y: 250, id: 1 }] });
    await sleep(16);
  }
  const afterContinue = await camera(page);
  expect(afterContinue.x - afterPinch.x).toBeCloseTo(200, 1);
  expect(afterContinue.y - afterPinch.y).toBeCloseTo(0, 1);
  expect(afterContinue.scale).toBeCloseTo(afterPinch.scale, 4);

  // Place finger 2 back down 100px away and nudge finger 1 by 2px: scale changes by 98/100 = 0.98 with no jump.
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 540, y: 250, id: 1 }, { x: 640, y: 250, id: 2 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 542, y: 250, id: 1 }, { x: 640, y: 250, id: 2 }] });
  await sleep(16);
  const afterRepinch = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(afterRepinch.scale / afterContinue.scale).toBeCloseTo(0.98, 2);
  expect(Math.abs(afterRepinch.x - afterContinue.x)).toBeLessThan(25);
});

test("lifting a third finger during a pinch re-anchors with no jump", async ({ page }) => {
  await openBoard(page);
  const cdp = await page.context().newCDPSession(page);

  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 350, y: 250, id: 1 }, { x: 450, y: 250, id: 2 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 340, y: 250, id: 1 }, { x: 460, y: 250, id: 2 }] });
  await sleep(16);
  const beforeThird = await camera(page);

  // A third finger holds the board still even while fingers 1 and 2 slide +120px right.
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 340, y: 250, id: 1 }, { x: 460, y: 250, id: 2 }, { x: 200, y: 400, id: 3 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 460, y: 250, id: 1 }, { x: 580, y: 250, id: 2 }, { x: 200, y: 400, id: 3 }] });
  await sleep(16);
  const duringThird = await camera(page);
  expect(duringThird.x - beforeThird.x).toBeCloseTo(0, 1);

  // Lifting finger 3 re-anchors at the current coordinates, so a +2px move shifts by +2px (not +122px).
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [{ x: 200, y: 400, id: 3 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 462, y: 250, id: 1 }, { x: 582, y: 250, id: 2 }] });
  await sleep(16);
  const afterThird = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(afterThird.x - duringThird.x).toBeCloseTo(2, 1);
  expect(afterThird.y - duringThird.y).toBeCloseTo(0, 1);
});

test("pinching over a block zooms without opening the ForceRing in Exercise or dragging in Build", async ({ page }) => {
  await openBoard(page);
  const cdp = await page.context().newCDPSession(page);

  // In Build: finger 1 starts dragging a block before finger 2 lands; the pinch cancels the drag with no Undo entry.
  const buildBlock = await blockCenter(page);
  const buildBefore = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: buildBlock.x, y: buildBlock.y, id: 1 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: buildBlock.x + 25, y: buildBlock.y - 15, id: 1 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: buildBlock.x + 25, y: buildBlock.y - 15, id: 1 }, { x: 250, y: 250, id: 2 }] });
  await sleep(16);
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: buildBlock.x + 25 + 60 * t, y: buildBlock.y - 15 - 40 * t, id: 1 },
        { x: 250 - 60 * t, y: 250 + 40 * t, id: 2 },
      ],
    });
    await sleep(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(80);
  const buildAfter = await camera(page);
  expect(buildAfter.scale / buildBefore.scale).toBeGreaterThan(1.1);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // In Exercise: pinching centered on a block zooms cleanly without opening the ForceRing.
  await loadPreset(page, 2);
  await page.getByRole("radio", { name: "Exercise", exact: true }).click();
  await page.waitForTimeout(450);
  const exBlock = await blockCenter(page);
  const exBefore = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: exBlock.x - 15, y: exBlock.y, id: 1 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: exBlock.x - 15, y: exBlock.y, id: 1 }, { x: exBlock.x + 15, y: exBlock.y, id: 2 }] });
  await sleep(16);
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: exBlock.x - 15 - i * 8, y: exBlock.y, id: 1 }, { x: exBlock.x + 15 + i * 8, y: exBlock.y, id: 2 }],
    });
    await sleep(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(120);
  const exAfter = await camera(page);
  expect(exAfter.scale / exBefore.scale).toBeGreaterThan(1.5);
  await expect(page.locator("[data-force-ring]")).toHaveCount(0);
});

test("1-finger pan works on non-draggable shapes and inactive handles while taps still select", async ({ page }) => {
  await openBoard(page);
  const cdp = await page.context().newCDPSession(page);

  // Preset 3: dragging on the rope or g label pans; tapping still selects them.
  const rope = await page.evaluate(() => {
    const stage = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    for (let x = 100; x < host.width - 50; x += 5) {
      for (let y = 100; y < host.height - 50; y += 5) {
        const hit = stage.getIntersection({ x, y });
        if (hit && hit.getClassName() === "Shape") return { x: host.left + x, y: host.top + y };
      }
    }
    return null;
  });
  expect(rope).not.toBeNull();
  let before = await camera(page);
  await touchDrag(cdp, rope!.x, rope!.y, rope!.x + 150, rope!.y);
  let after = await camera(page);
  expect(after.x - before.x).toBeCloseTo(150, 1);
  await expect(page.locator(".build-selection")).toHaveCount(0);
  await touchTap(cdp, rope!.x + 150, rope!.y);
  await expect(page.locator(".build-selection")).toHaveCount(1);

  before = await camera(page);
  await touchDrag(cdp, 150, 790, 300, 790);
  after = await camera(page);
  expect(after.x - before.x).toBeCloseTo(150, 1);
  await touchTap(cdp, 150, 790);
  await expect(page.locator('.build-scrubber[aria-label="Gravity"]')).toHaveCount(1);

  // Preset 1: invisible unselected surface end handle does not listen or intercept pans near the ground end.
  await loadPreset(page, 1);
  const invisibleListening = await page.evaluate(() =>
    (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0].find("Circle").filter((c) => c.isListening() && c.opacity() === 0).length,
  );
  expect(invisibleListening).toBe(0);
  const groundRight = await page.evaluate(() => {
    const stage = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0];
    const host = document.querySelector("#stage-host")!.getBoundingClientRect();
    const rect = stage.find("Line").find((line) => line.isListening())!.getClientRect();
    return { x: host.left + rect.x + rect.width, y: host.top + rect.y + rect.height / 2 };
  });
  before = await camera(page);
  await touchDrag(cdp, groundRight.x + 20, groundRight.y, groundRight.x + 120, groundRight.y - 80);
  after = await camera(page);
  expect(after.x - before.x).toBeCloseTo(100, 1);
  expect(after.y - before.y).toBeCloseTo(-80, 1);
});

test("HTML overlays block board gestures and Sketch Finger-on staggered pinch does not jump", async ({ page }) => {
  await openBoard(page);
  const cdp = await page.context().newCDPSession(page);

  // Sketch toolbar caption drag does not pan; Finger-on staggered 2-finger pan moves cleanly without jumping.
  await page.getByRole("button", { name: "Sketch" }).click();
  await page.locator('canvas[aria-label="Drawing area"]').waitFor();
  const caption = (await page.locator('input[aria-label="Anything to add"]').boundingBox())!;
  let before = await camera(page);
  await touchDrag(cdp, caption.x + 20, caption.y + caption.height / 2, caption.x + 140, caption.y + caption.height / 2 + 20);
  let after = await camera(page);
  expect(after.x - before.x).toBeCloseTo(0, 1);
  expect(after.y - before.y).toBeCloseTo(0, 1);

  await page.getByRole("button", { name: "Pen options" }).click();
  await page.getByRole("switch", { name: "Draw with finger" }).click();
  await page.keyboard.press("Escape");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 400, y: 450, id: 1 }] });
  await sleep(16);
  for (let i = 1; i <= 4; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 400 + i * 15, y: 450, id: 1 }] });
    await sleep(16);
  }
  before = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 460, y: 450, id: 1 }, { x: 660, y: 450, id: 2 }] });
  await sleep(16);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 470, y: 450, id: 1 }, { x: 670, y: 450, id: 2 }] });
  await sleep(16);
  after = await camera(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(after.x - before.x).toBeCloseTo(10, 1);
  expect(after.y - before.y).toBeCloseTo(0, 1);
  expect(after.scale / before.scale).toBeCloseTo(1, 3);
});
