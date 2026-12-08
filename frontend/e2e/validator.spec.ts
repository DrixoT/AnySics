import { expect, test } from "@playwright/test";

test("marks an optional applied force and keeps its flag clear of axes", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 2", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();

  const block = page.getByRole("button", { name: "Block A", exact: true });
  await block.focus();
  await block.press("Enter");
  await page.getByRole("button", { name: "Applied force" }).click();
  await page.getByRole("button", { name: "Hand", exact: true }).click();
  await page.getByRole("button", { name: "Check" }).click();

  const optional = page.getByRole("button", { name: "Optional: Applied force" });
  await expect(optional).toBeVisible();
  await expect(page.getByRole("button", { name: "Flag: Applied force" })).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Check result" })).toContainText("0 of 1 forces correct, 1 optional");

  const centres = await page.evaluate(() => {
    const flags = [...document.querySelectorAll<HTMLButtonElement>(".exercise-flag")].map((button) => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    const gizmos = [...document.querySelectorAll<HTMLButtonElement>('button[aria-label^="Axes of"]')].map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    return { flags, gizmos };
  });
  expect(centres.flags.length).toBeGreaterThan(0);
  for (const flag of centres.flags) for (const gizmo of centres.gizmos) {
    expect(flag.x < gizmo.left || flag.x > gizmo.right || flag.y < gizmo.top || flag.y > gizmo.bottom).toBe(true);
  }

  await optional.click();
  await expect(page.locator("[data-feedback]")).toContainText("Does anything push this block here?");
  await expect(page.locator('[data-feedback] [role="img"]')).toHaveAccessibleName("Step 1 of 2");
  await optional.click();
  await expect(page.locator("[data-feedback]")).toContainText("Nothing pushes this block in this scene, so this push (F) is optional.");
  await expect(page.locator('[data-feedback] [role="img"]')).toHaveAccessibleName("Step 2 of 2");
});
