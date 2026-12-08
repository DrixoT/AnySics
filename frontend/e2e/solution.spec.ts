import { expect, test } from "@playwright/test";

test("solution: the solver's answer worked on the student's axes, shorter along the slope", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 768 });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 3", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();

  // One force on block A, played.
  const blockA = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await blockA.focus();
  await blockA.press("Enter");
  await page.getByRole("button", { name: "Weight", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Play my forces" }).click();

  // The working opens on the student's own rows; block A's panel switches to the solution.
  const panel = page.getByRole("region", { name: /^Working of block/ });
  await expect(panel).toContainText("ΣFx =", { timeout: 8000 });
  await panel.getByRole("button", { name: "Block A", exact: true }).click();
  const yours = panel.getByRole("button", { name: "Yours" }), solution = panel.getByRole("button", { name: "Solution" });
  await expect(yours).toHaveAttribute("aria-pressed", "true");
  await solution.click();
  await expect(solution).toHaveAttribute("aria-pressed", "true");

  // On level axes every equation carries several unknowns: they are solved together, then the rest follow.
  const steps = panel.getByRole("list", { name: "Solution steps" });
  await expect(panel.locator('[aria-label="balanced"]')).toHaveCount(2);
  await expect(steps).toContainText(/a = (.* = )?2\.90 m\/s²/);
  await expect(steps).toContainText(/T = (.* = )?20\.70 N/);
  const scroll = panel.locator(".working-scroll");
  const shortDock = await page.addStyleTag({ content: ".working-scroll { max-height: 360px !important; }" });
  const stepsButton = panel.getByRole("button", { name: "Steps" });
  await expect(stepsButton).toBeVisible();
  await stepsButton.click();
  await expect(steps).toBeInViewport();
  await expect(stepsButton).toHaveCount(0);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  // Let the smooth scroll to the steps land before switching blocks.
  await expect.poll(() => scroll.evaluate((element) => new Promise((done) => { const top = element.scrollTop; setTimeout(() => done(element.scrollTop === top), 150); }))).toBe(true);
  const level = (await steps.innerText()).length;

  await panel.getByRole("button", { name: "Block B", exact: true }).click();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);
  const results = panel.locator('dl[aria-label="Results"]');
  await expect(results.locator("dt")).toHaveText(["a", "T"]);
  await panel.getByRole("button", { name: "Block A", exact: true }).click();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);

  // Axes along the slope: N comes straight from ΣFy and T cancels between the two blocks, so the steps get shorter.
  await shortDock.evaluate((element) => element.remove());
  await page.setViewportSize({ width: 1280, height: 800 });
  await scroll.evaluate((element) => { element.scrollTop = 0; });
  const gizmo = page.getByRole("button", { name: /^Axes of block A/ });
  await gizmo.focus();
  await gizmo.press("Enter");
  await expect(gizmo).toHaveAccessibleName("Axes of block A, x at 30°");
  await expect(steps).toContainText("T cancels");
  await expect.poll(async () => (await steps.innerText()).length).toBeLessThan(level);
  await expect(steps).toContainText(/a = .* = 2\.90 m\/s²/);
  await expect(steps).toContainText(/T = .* = 20\.70 N/);
  await expect(steps.locator("li").nth(0)).toBeInViewport();
  await expect(steps.locator("li").nth(1)).toBeInViewport();

  // Back to the student's own working.
  await scroll.evaluate((element) => { element.scrollTop = 50; });
  await yours.click();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(steps).toHaveCount(0);
  await expect(panel).toContainText("m·ax");
});
