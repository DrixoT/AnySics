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

test("shows one mark per arrow head, counts in the result chip, and keeps every mark clear", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 2", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();

  const block = page.getByRole("button", { name: "Block A", exact: true });
  const addForce = async (forceName: string, agentName: string, key?: "ArrowLeft" | "ArrowRight", steps = 0) => {
    await block.focus();
    await block.press("Enter");
    await page.getByRole("button", { name: forceName, exact: true }).click();
    await page.locator(`[data-agent-choice][aria-label="${agentName}"]`).click();
    if (key && steps > 0) {
      await page.getByRole("button", { name: new RegExp(`^${forceName}, `) }).focus();
      for (let i = 0; i < steps; i++) await page.keyboard.press(key);
    }
  };

  // Preset 2 (30° incline, block A): Weight (270°, Earth) is correct, Normal aimed straight up (90°) is misdirected (and Friction is missing), Applied push up-slope (30°) is optional.
  await addForce("Weight", "Earth", "ArrowRight", 27);
  await addForce("Normal force", "Surface", "ArrowLeft", 9);
  await addForce("Applied force", "Hand", "ArrowRight", 3);
  await page.getByRole("button", { name: "Check" }).click();

  // Result chip shows 1 correct, 2 wrong/missing (misdirected Normal + missing Friction), 1 optional.
  const chip = page.locator("[data-check-result]");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("aria-hidden", "true");
  await expect(chip.locator('[data-count="correct"]')).toHaveText("1");
  await expect(chip.locator('[data-count="wrong"]')).toHaveText("2");
  await expect(chip.locator('[data-count="optional"]')).toHaveText("1");

  // Wait for staggered marks to finish scaling in, then verify counts and non-overlap geometry.
  await expect(page.locator(".exercise-correct")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Flag: Normal force" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Optional: Applied force" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "1 force missing on this block" })).toHaveCount(1);

  // Coach line ("Tap a flag to see what to fix.") starts after the result chip when both show.
  const rowBoxes = await page.evaluate(() => {
    const chipRect = document.querySelector<HTMLElement>("[data-check-result]")?.getBoundingClientRect();
    const coachRect = document.querySelector<HTMLElement>("[data-feedback]")?.getBoundingClientRect();
    return { chipRect: chipRect ? { left: chipRect.left, right: chipRect.right } : null, coachRect: coachRect ? { left: coachRect.left, right: coachRect.right } : null };
  });
  if (rowBoxes.chipRect && rowBoxes.coachRect) expect(rowBoxes.coachRect.left).toBeGreaterThan(rowBoxes.chipRect.right);

  const geometry = await page.evaluate(() => {
    const rectCenter = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const marks = [
      ...[...document.querySelectorAll(".exercise-flag")].map((el) => ({ kind: "flag", ...rectCenter(el) })),
      ...[...document.querySelectorAll(".exercise-correct")].map((el) => ({ kind: "correct", ...rectCenter(el) })),
    ];
    const bodies = [...document.querySelectorAll('.canvas-element-button[data-body-id]')].map(rectCenter);
    const gizmos = [...document.querySelectorAll('button[aria-label^="Axes of"]')].map(rectCenter);
    return { marks, bodies, gizmos };
  });
  // 3 drawn arrows (1 correct, 1 wrong, 1 optional) + 1 missing-forces flag = 4 marks total.
  expect(geometry.marks).toHaveLength(4);
  for (let i = 0; i < geometry.marks.length; i++) {
    const mark = geometry.marks[i];
    for (let j = i + 1; j < geometry.marks.length; j++) {
      const other = geometry.marks[j];
      expect(mark.x < other.left || mark.x > other.right || mark.y < other.top || mark.y > other.bottom).toBe(true);
    }
    for (const body of geometry.bodies) {
      expect(mark.x < body.left || mark.x > body.right || mark.y < body.top || mark.y > body.bottom).toBe(true);
    }
    for (const gizmo of geometry.gizmos) {
      expect(mark.x < gizmo.left || mark.x > gizmo.right || mark.y < gizmo.top || mark.y > gizmo.bottom).toBe(true);
    }
  }

  // Tooltips on the result chip: hovering a count reveals its one-word tooltip.
  await chip.locator('[data-count="correct"]').hover();
  await expect(page.locator('[data-slot="tooltip-content"]').first()).toHaveText("Correct");

  // Fix Normal from 90° to 120° (6 × ArrowLeft), add Friction at 30° (3 × ArrowRight from 45°), remove optional push: only Cobalt check remains.
  await page.getByRole("button", { name: /^Normal force, / }).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await addForce("Friction", "Surface", "ArrowRight", 3);
  await page.getByRole("button", { name: /^Applied force, / }).focus();
  await page.keyboard.press("Backspace");
  await page.getByRole("button", { name: "Check" }).click();

  await expect(chip.locator('[data-count="correct"]')).toHaveText("3");
  await expect(chip.locator('[data-count="wrong"]')).toHaveCount(0);
  await expect(chip.locator('[data-count="optional"]')).toHaveCount(0);
  await expect(page.locator(".exercise-correct")).toHaveCount(3);
  await expect(page.locator(".exercise-flag")).toHaveCount(0);
});
