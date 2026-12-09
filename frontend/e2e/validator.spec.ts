import { expect, test, type Page } from "@playwright/test";

/** Draws a block's acceleration (a) from its force ring: it takes no object, and is aimed from 45° by `steps` presses of `key`. */
async function addAcceleration(page: Page, blockLabel: string, steps: number, key: "ArrowLeft" | "ArrowRight") {
  const block = page.getByRole("button", { name: `Block ${blockLabel}`, exact: true });
  await block.focus();
  await block.press("Enter");
  await page.locator("[data-force-ring]").getByRole("button", { name: "Acceleration", exact: true }).click();
  const acceleration = page.getByRole("button", { name: /^Acceleration, / }).last();
  await expect(acceleration).toBeFocused();
  for (let i = 0; i < steps; i++) await page.keyboard.press(key);
}

test("marks an optional applied force and steps through its hint", async ({ page }) => {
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
  await expect(page.getByRole("status", { name: "Check result" })).toContainText("0 of 1 arrows correct, 4 missing, 1 optional");

  await optional.click();
  await expect(page.locator("[data-feedback]")).toContainText("Must a push (F) act here?");
  await expect(page.locator('[data-feedback] [role="group"]')).toHaveAccessibleName("Step 1 of 2");
  await optional.click();
  await expect(page.locator("[data-feedback]")).toContainText("No push is given in this scene, so F is your choice: keep it to add a push, or remove it.");
  await expect(page.locator('[data-feedback] [role="group"]')).toHaveAccessibleName("Step 2 of 2");
  // The step dots move between the steps directly.
  // A real pointer lands on the dot itself (the bubble around it lets taps through).
  const dot = await page.locator("[data-feedback]").getByRole("button", { name: "Step 1" }).boundingBox();
  if (!dot) throw new Error("no step dot");
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), [dot.x + dot.width / 2, dot.y + dot.height / 2])).toBe("Step 1");
  await page.mouse.click(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await expect(page.locator("[data-feedback]")).toContainText("Must a push (F) act here?");
  await expect(page.locator('[data-feedback] [role="group"]')).toHaveAccessibleName("Step 1 of 2");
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

  // Result chip shows 1 correct, 1 wrong (misdirected Normal), 2 missing (Friction, and the sliding block's a), 1 optional.
  const chip = page.locator("[data-check-result]");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("aria-hidden", "true");
  await expect(chip.locator('[data-count="correct"]')).toHaveText("1");
  await expect(chip.locator('[data-count="wrong"]')).toHaveText("1");
  await expect(chip.locator('[data-count="missing"]')).toHaveText("2");
  await expect(chip.locator('[data-count="optional"]')).toHaveText("1");

  // Wait for staggered marks to finish scaling in, then verify counts and non-overlap geometry.
  await expect(page.locator(".exercise-correct")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Flag: Normal force" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Optional: Applied force" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "1 force missing on this block" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Acceleration missing on this block" })).toHaveCount(1);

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
    return { marks, bodies };
  });
  // 3 drawn arrows (1 correct, 1 wrong, 1 optional) + 1 missing-forces flag + 1 missing-acceleration flag = 5 marks total.
  expect(geometry.marks).toHaveLength(5);
  for (let i = 0; i < geometry.marks.length; i++) {
    const mark = geometry.marks[i];
    for (let j = i + 1; j < geometry.marks.length; j++) {
      const other = geometry.marks[j];
      expect(mark.x < other.left || mark.x > other.right || mark.y < other.top || mark.y > other.bottom).toBe(true);
    }
    for (const body of geometry.bodies) {
      expect(mark.x < body.left || mark.x > body.right || mark.y < body.top || mark.y > body.bottom).toBe(true);
    }
  }

  // Tooltips on the result chip: hovering a count reveals its one-word tooltip.
  await chip.locator('[data-count="correct"]').hover();
  await expect(page.locator('[data-slot="tooltip-content"]').first()).toHaveText("Correct");

  // Fix Normal from 90° to 120° (6 × ArrowLeft), add Friction at 30° (3 × ArrowRight from 45°) and a down the slope at 210°
  // (33 × ArrowLeft from 45°), remove optional push: only check marks remain.
  await page.getByRole("button", { name: /^Normal force, / }).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await addForce("Friction", "Surface", "ArrowRight", 3);
  await addAcceleration(page, "A", 33, "ArrowLeft");
  await page.getByRole("button", { name: /^Applied force, / }).focus();
  await page.keyboard.press("Backspace");
  await page.getByRole("button", { name: "Check" }).click();

  await expect(chip.locator('[data-count="correct"]')).toHaveText("4");
  await expect(chip.locator('[data-count="wrong"]')).toHaveCount(0);
  await expect(chip.locator('[data-count="missing"]')).toHaveCount(0);
  await expect(chip.locator('[data-count="optional"]')).toHaveCount(0);
  await expect(chip).toHaveAttribute("data-all-correct", "true");
  await expect(page.locator(".exercise-correct")).toHaveCount(4);
  await expect(page.locator(".exercise-flag")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Play my forces" })).toHaveAttribute("data-primary", "true");
});

test("preset 3: marks tie to their block or arrow, hint stays nearby at 768, and all-correct promotes Play", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 3", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();

  const addForce = async (blockLabel: string, forceName: string, agentName: string, key?: "ArrowLeft" | "ArrowRight", steps = 0) => {
    const block = page.getByRole("button", { name: `Block ${blockLabel}`, exact: true });
    await block.focus();
    await block.press("Enter");
    await page.getByRole("button", { name: forceName, exact: true }).click();
    await page.locator(`[data-agent-choice][aria-label="${agentName}"]`).click();
    if (key && steps > 0) {
      await page.getByRole("button", { name: new RegExp(`^${forceName}, `) }).last().focus();
      for (let i = 0; i < steps; i++) await page.keyboard.press(key);
    }
  };

  // Mixed check on Preset 3: on slope block A, Weight (270°) and Normal (120°) are correct, Friction (30°) is wrong,
  // Applied (0°) is optional, and Tension is missing (+1); on hanging block B, Weight and Tension are missing (+2).
  await addForce("A", "Weight", "Earth", "ArrowRight", 27);
  await addForce("A", "Normal force", "Surface", "ArrowLeft", 15);
  await addForce("A", "Friction", "Surface", "ArrowRight", 3);
  await addForce("A", "Applied force", "Hand", "ArrowRight", 9);
  await page.getByRole("button", { name: "Check" }).click();

  const chip = page.locator("[data-check-result]");
  await expect(chip).toBeVisible();
  await expect(chip.locator('[data-count="correct"]')).toHaveText("2");
  await expect(chip.locator('[data-count="wrong"]')).toHaveText("1");
  await expect(chip.locator('[data-count="missing"]')).toHaveText("5");
  await expect(chip.locator('[data-count="optional"]')).toHaveText("1");
  await expect(page.getByRole("status", { name: "Check result" })).toContainText("2 of 4 arrows correct, 1 wrong, 5 missing, 1 optional");

  // Chip's four counts match what the canvas shows.
  await expect(page.locator(".exercise-correct")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Flag: / })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Optional: / })).toHaveCount(1);
  const slopeMissing = page.getByRole("button", { name: "1 force missing on this block" });
  const hangingMissing = page.getByRole("button", { name: "2 forces missing on this block" });
  await expect(slopeMissing).toBeVisible();
  await expect(hangingMissing).toBeVisible();
  await expect(slopeMissing).toHaveText("+1");
  await expect(hangingMissing).toHaveText("+2");
  // Both blocks speed up: each one's acceleration is missing, under a flag of its own.
  await expect(page.getByRole("button", { name: "Acceleration missing on this block" })).toHaveCount(2);

  // Wrong flag (and optional flag) have 1px leaders from arrowhead tip to mark.
  await expect(page.locator("[data-flag-leader]")).toHaveCount(2);

  // Missing pennant of the slope block sits at least 40px from the normal force's arrowhead.
  const missingDistance = await page.evaluate(() => {
    type KonvaNode = { text?: () => string; closed?: () => boolean; points?: () => number[]; getParent?: () => { find: (s: string) => KonvaNode[] }; getAbsoluteTransform: () => { point: (p: { x: number; y: number }) => { x: number; y: number } } };
    const stage = (window as unknown as { Konva: { stages: { find: (s: string) => KonvaNode[]; container: () => HTMLElement }[] } }).Konva.stages[0];
    const rect = stage.container().getBoundingClientRect();
    const label = stage.find("Text").find((node) => node.text?.() === "N");
    const head = label?.getParent?.().find("Line").find((line) => line.closed?.());
    const pts = head?.points?.();
    if (!head || !pts) return null;
    const tip = head.getAbsoluteTransform().point({ x: pts[0], y: pts[1] });
    const tipPage = { x: rect.left + tip.x, y: rect.top + tip.y };
    const btn = document.querySelector<HTMLElement>('button[aria-label="1 force missing on this block"]');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return Math.hypot(r.left + r.width / 2 - tipPage.x, r.top + r.height / 2 - tipPage.y);
  });
  expect(missingDistance).not.toBeNull();
  expect(missingDistance!).toBeGreaterThanOrEqual(40);

  // Tooltip for Missing count.
  await chip.locator('[data-count="missing"]').hover();
  await expect(page.locator('[data-slot="tooltip-content"]').first()).toHaveText("Missing");

  // At 768 wide, opening the optional hint bubble places it within 120px of its mark.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(400);
  const optional = page.getByRole("button", { name: "Optional: Applied force" });
  await optional.click();
  const bubble = page.locator("[data-feedback]");
  await expect(bubble).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const flag = document.querySelector<HTMLElement>('button[aria-label="Optional: Applied force"]')?.getBoundingClientRect();
    const pop = document.querySelector<HTMLElement>("[data-feedback]")?.getBoundingClientRect();
    if (!flag || !pop) return Infinity;
    const fx = flag.left + flag.width / 2, fy = flag.top + flag.height / 2;
    return Math.hypot(Math.max(0, pop.left - fx, fx - pop.right), Math.max(0, pop.top - fy, fy - pop.bottom));
  })).toBeLessThanOrEqual(120);

  // Play my forces is quiet while findings block.
  const playBtn = page.getByRole("button", { name: "Play my forces" });
  await expect(playBtn).not.toHaveAttribute("data-primary", "true");

  // Fix every force for an all-correct check: Friction to 210° (36 × ArrowLeft from 30°), remove Applied, add Tension on A (30°) and Weight (270°) + Tension (90°) on B,
  // and each block's a: up the slope on A (30°), down on B (270°).
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /^Friction, / }).focus();
  for (let i = 0; i < 36; i++) await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: /^Applied force, / }).focus();
  await page.keyboard.press("Backspace");
  await addForce("A", "Tension", "Rope", "ArrowRight", 3);
  await addForce("B", "Weight", "Earth", "ArrowRight", 27);
  await addForce("B", "Tension", "Rope", "ArrowLeft", 9);
  await addAcceleration(page, "A", 3, "ArrowRight");
  await addAcceleration(page, "B", 27, "ArrowRight");
  await page.getByRole("button", { name: "Check" }).click();

  await expect(chip.locator('[data-count="correct"]')).toHaveText("8");
  await expect(chip.locator('[data-count="wrong"]')).toHaveCount(0);
  await expect(chip.locator('[data-count="missing"]')).toHaveCount(0);
  await expect(chip.locator('[data-count="optional"]')).toHaveCount(0);
  await expect(chip).toHaveAttribute("data-all-correct", "true");
  await expect(playBtn).toHaveAttribute("data-primary", "true");
  // Play takes the accent fill and Check steps back to the Panel fill, so one filled action says what comes next
  // (polled across the colour transitions).
  await expect.poll(() => page.evaluate(() => {
    const play = document.querySelector<HTMLElement>('button[title*="Play the motion"]');
    const check = document.querySelector<HTMLElement>('button[aria-label="Check"]');
    const probe = document.createElement("div");
    probe.style.background = "var(--accent)"; document.body.append(probe);
    const accent = getComputedStyle(probe).backgroundColor; probe.remove();
    return !!play && !!check && getComputedStyle(play).backgroundColor === accent && getComputedStyle(check).backgroundColor !== accent;
  })).toBe(true);

  // Starting a play returns Play my forces to its quiet look.
  await playBtn.click();
  await expect(playBtn).not.toHaveAttribute("data-primary", "true");
});
