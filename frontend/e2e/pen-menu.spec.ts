import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1194, height: 834 } });

async function openFreshSketch(page: Page) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.waitForTimeout(450);
  await expect(page.getByRole("button", { name: "Describe" })).toBeVisible();
  await page.getByRole("button", { name: "Sketch" }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
}

test("pen options menu toggles finger drawing, closes on Escape without closing Sketch, and persists across reloads", async ({ page }) => {
  await openFreshSketch(page);

  // No standalone Finger button in the toolbar; Pen and Text stay as the only tool tabs.
  await expect(page.getByRole("button", { name: "Finger" })).toHaveCount(0);
  const penTab = page.getByRole("radio", { name: "Pen" });
  const textTab = page.getByRole("radio", { name: "Text" });
  await expect(penTab).toHaveAttribute("aria-checked", "true");
  await expect(textTab).toHaveAttribute("aria-checked", "false");

  const caret = page.getByRole("button", { name: "Pen options" });
  await expect(caret).toBeVisible();
  await expect(caret).toHaveAttribute("aria-haspopup", "dialog");
  await expect(caret).toHaveAttribute("aria-expanded", "false");
  await expect(caret.locator("[data-finger-dot]")).toHaveCount(0);

  // The caret keeps a 44px-tall touch target inside the Pen segment once the panel's open animation settles.
  await expect.poll(async () => (await caret.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  // Tapping the Pen label itself selects Pen without opening the options menu.
  await textTab.click();
  await expect(textTab).toHaveAttribute("aria-checked", "true");
  await penTab.click();
  await expect(penTab).toHaveAttribute("aria-checked", "true");
  await expect(caret).toHaveAttribute("aria-expanded", "false");

  // Open Pen options: popover anchors under the Pen tab with the switch off and its hint on one line.
  await caret.click();
  await expect(caret).toHaveAttribute("aria-expanded", "true");
  const popover = page.locator('[data-slot="popover-content"]');
  await expect(popover).toBeVisible();
  const penBox = await penTab.boundingBox();
  const popBox = await popover.boundingBox();
  expect(penBox).not.toBeNull();
  expect(popBox).not.toBeNull();
  expect(popBox!.y).toBeGreaterThanOrEqual(penBox!.y + penBox!.height);

  const toggle = page.getByRole("switch", { name: "Draw with finger" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  const hint = popover.getByText("Only the pencil draws; fingers move the board");
  await expect(hint).toBeVisible();
  const hintBox = await hint.boundingBox();
  expect(hintBox).not.toBeNull();
  expect(hintBox!.height).toBeLessThan(24);

  // Toggling the row turns finger drawing on, updates the hint, writes localStorage, and lights the caret dot.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(popover.getByText("Two fingers still move the board")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("anysics.sketch.finger"))).toBe("1");
  await expect(caret.locator("[data-finger-dot]")).toHaveCount(1);

  // Escape closes only the popover; Sketch stays open with the indicator dot visible on the caret.
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(caret).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
  await expect(caret.locator("[data-finger-dot]")).toHaveCount(1);

  // Outside touch tap on the canvas closes the popover without closing Sketch or leaving ink.
  await caret.click();
  await expect(popover).toBeVisible();
  await page.touchscreen.tap(900, 500);
  await expect(popover).toHaveCount(0);
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();

  // Toggling then immediately tapping outside on the canvas also closes the popover cleanly.
  await caret.click();
  await expect(popover).toBeVisible();
  await page.getByRole("switch", { name: "Draw with finger" }).click();
  await expect(page.getByRole("switch", { name: "Draw with finger" })).toHaveAttribute("aria-checked", "false");
  await page.getByRole("switch", { name: "Draw with finger" }).click();
  await expect(page.getByRole("switch", { name: "Draw with finger" })).toHaveAttribute("aria-checked", "true");
  await page.touchscreen.tap(900, 500);
  await expect(popover).toHaveCount(0);
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();

  // Reloading keeps finger drawing enabled in localStorage and UI.
  await page.reload();
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Sketch" }).click();
  await expect(page.locator('canvas[aria-label="Drawing area"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Pen options" }).locator("[data-finger-dot]")).toHaveCount(1);
  await page.getByRole("button", { name: "Pen options" }).click();
  await expect(page.getByRole("switch", { name: "Draw with finger" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Two fingers still move the board")).toBeVisible();
});

test("pen options caret stays hidden on non-touch devices", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: false, isMobile: false, viewport: { width: 1194, height: 834 } });
  const page = await context.newPage();
  await openFreshSketch(page);
  await expect(page.getByRole("button", { name: "Finger" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pen options" })).toHaveCount(0);
  await context.close();
});
